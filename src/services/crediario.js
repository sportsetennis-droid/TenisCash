// Cartão Digital Sports & Tennis: crediário interno da loja (não é cartão de crédito).
// O dono escolhe quem tem cartão e o limite; todo vendedor ativo já nasce com um.
// Sem juros e sem multa: a parcela é o valor da compra dividido. Valores em centavos.

const DEFAULT_LIMIT_CENTS = Number(process.env.CREDIARIO_LIMITE_PADRAO_CENTS || 50000); // R$ 500 (dono 15/12/2026)
const MAX_INSTALLMENTS = Number(process.env.CREDIARIO_MAX_PARCELAS || 4); // até 4x (dono 21/12/2026)
const TZ_MS = 3 * 3600000;
const uid = () => require('crypto').randomUUID();
const ymd = (d) => new Date(new Date(d).getTime() - TZ_MS).toISOString().slice(0, 10);
const today = () => ymd(new Date());

let ready = null;
function ensureSchema(prisma) {
  if (!ready) {
    ready = (async () => {
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "CrediarioCard" (
        "id" TEXT PRIMARY KEY, "seq" SERIAL, "userId" TEXT NOT NULL UNIQUE, "limitCents" INTEGER NOT NULL DEFAULT 0,
        "status" TEXT NOT NULL DEFAULT 'ACTIVE', "origin" TEXT NOT NULL DEFAULT 'dono', "note" TEXT,
        "createdById" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT NOW(), "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT NOW())`);
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "CrediarioPurchase" (
        "id" TEXT PRIMARY KEY, "cardId" TEXT NOT NULL, "description" TEXT NOT NULL, "storeId" TEXT, "saleId" TEXT,
        "purchaseDate" TEXT NOT NULL, "totalCents" INTEGER NOT NULL, "installments" INTEGER NOT NULL,
        "createdById" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT NOW(), "canceledAt" TIMESTAMP(3), "canceledById" TEXT)`);
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "CrediarioPurchase_card_idx" ON "CrediarioPurchase" ("cardId")`);
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "CrediarioInstallment" (
        "id" TEXT PRIMARY KEY, "purchaseId" TEXT NOT NULL, "number" INTEGER NOT NULL, "dueDate" TEXT NOT NULL,
        "amountCents" INTEGER NOT NULL, "paidCents" INTEGER NOT NULL DEFAULT 0, "paidAt" TIMESTAMP(3), "paidById" TEXT)`);
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "CrediarioInstallment_purchase_idx" ON "CrediarioInstallment" ("purchaseId")`);
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}

// Soma um mês mantendo o dia; se o mês não tem o dia (31 → fevereiro), usa o último dia do mês.
function addMonths(dateYmd, n) {
  const [y, m, d] = dateYmd.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}
const validYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && new Date(s + 'T12:00:00Z').toISOString().slice(0, 10) === s;

// Divide o total em parcelas iguais; os centavos que sobram vão na primeira.
function schedule(totalCents, installments, firstDueDate) {
  const n = Math.floor(Number(installments));
  const total = Math.round(Number(totalCents));
  if (!(total > 0)) throw new Error('Valor da compra inválido.');
  if (!(n >= 1 && n <= MAX_INSTALLMENTS)) throw new Error(`Parcelas: de 1 a ${MAX_INSTALLMENTS}.`);
  if (!validYmd(firstDueDate)) throw new Error('Data do primeiro vencimento inválida.');
  if (total < n * 100) throw new Error('Cada parcela precisa ter pelo menos R$ 1,00.');
  const base = Math.floor(total / n), rest = total - base * n;
  return Array.from({ length: n }, (_, i) => ({ number: i + 1, dueDate: addMonths(firstDueDate, i), amountCents: base + (i === 0 ? rest : 0) }));
}

const cardNumber = (seq) => 'ST ' + String(seq).padStart(6, '0');

function summarize(card, installments, now = today()) {
  const open = installments.filter((i) => i.amountCents > i.paidCents);
  const usedCents = open.reduce((s, i) => s + i.amountCents - i.paidCents, 0);
  const overdue = open.filter((i) => i.dueDate < now);
  const next = open.slice().sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0] || null;
  return {
    limitCents: card.limitCents, usedCents, availableCents: Math.max(0, card.limitCents - usedCents),
    overdueCents: overdue.reduce((s, i) => s + i.amountCents - i.paidCents, 0), overdueCount: overdue.length,
    nextDue: next ? { dueDate: next.dueDate, amountCents: next.amountCents - next.paidCents } : null,
  };
}

async function openInstallments(prisma, cardIds) {
  if (!cardIds.length) return [];
  return prisma.$queryRawUnsafe(`SELECT i.*, p."cardId" FROM "CrediarioInstallment" i JOIN "CrediarioPurchase" p ON p.id = i."purchaseId"
    WHERE p."canceledAt" IS NULL AND p."cardId" = ANY($1::text[])`, cardIds);
}

// Todo vendedor ativo tem cartão (dono 15/12/2026). Não mexe em cartão que já existe.
async function syncSellers(prisma) {
  await ensureSchema(prisma);
  const sellers = await prisma.user.findMany({ where: { role: 'seller', active: true }, select: { id: true } });
  let created = 0;
  for (const s of sellers) {
    created += await prisma.$executeRawUnsafe(`INSERT INTO "CrediarioCard" ("id","userId","limitCents","origin")
      SELECT $1::text, $2::text, $3::int, 'vendedor' WHERE NOT EXISTS (SELECT 1 FROM "CrediarioCard" WHERE "userId" = $2::text)`, uid(), s.id, DEFAULT_LIMIT_CENTS);
  }
  return created;
}

async function listCards(prisma) {
  await syncSellers(prisma);
  const cards = await prisma.$queryRawUnsafe(`SELECT * FROM "CrediarioCard" ORDER BY "seq" ASC`);
  const users = await prisma.user.findMany({ where: { id: { in: cards.map((c) => c.userId) } }, select: { id: true, name: true, phone: true, role: true, active: true } });
  const byUser = new Map(users.map((u) => [u.id, u]));
  const inst = await openInstallments(prisma, cards.map((c) => c.id));
  return cards.map((c) => ({ id: c.id, number: cardNumber(c.seq), status: c.status, origin: c.origin, note: c.note,
    user: byUser.get(c.userId) || { id: c.userId, name: '(removido)' }, ...summarize(c, inst.filter((i) => i.cardId === c.id)) }))
    .sort((a, b) => String(a.user.name).localeCompare(String(b.user.name), 'pt-BR'));
}

async function getCard(prisma, where) {
  await ensureSchema(prisma);
  const [card] = where.userId
    ? await prisma.$queryRawUnsafe(`SELECT * FROM "CrediarioCard" WHERE "userId" = $1`, where.userId)
    : await prisma.$queryRawUnsafe(`SELECT * FROM "CrediarioCard" WHERE "id" = $1`, where.id);
  return card || null;
}

async function cardDetail(prisma, card) {
  const user = await prisma.user.findUnique({ where: { id: card.userId }, select: { id: true, name: true, phone: true } });
  const purchases = await prisma.$queryRawUnsafe(`SELECT * FROM "CrediarioPurchase" WHERE "cardId" = $1 ORDER BY "purchaseDate" DESC, "createdAt" DESC`, card.id);
  const inst = purchases.length ? await prisma.$queryRawUnsafe(`SELECT * FROM "CrediarioInstallment" WHERE "purchaseId" = ANY($1::text[]) ORDER BY "number" ASC`, purchases.map((p) => p.id)) : [];
  const live = new Set(purchases.filter((p) => !p.canceledAt).map((p) => p.id));
  return {
    card: { id: card.id, number: cardNumber(card.seq), status: card.status, holder: user ? user.name : '', phone: user ? user.phone : null, since: ymd(card.createdAt) },
    summary: summarize(card, inst.filter((i) => live.has(i.purchaseId))),
    purchases: purchases.map((p) => ({ id: p.id, description: p.description, purchaseDate: p.purchaseDate, totalCents: p.totalCents, installments: p.installments, canceled: !!p.canceledAt,
      parcels: inst.filter((i) => i.purchaseId === p.id).map((i) => ({ id: i.id, number: i.number, dueDate: i.dueDate, amountCents: i.amountCents, paidCents: i.paidCents,
        status: i.paidCents >= i.amountCents ? 'PAGA' : (p.canceledAt ? 'CANCELADA' : (i.dueDate < today() ? 'VENCIDA' : 'ABERTA')) })) })),
  };
}

async function createCard(prisma, { userId, limitCents, note, createdById }) {
  await ensureSchema(prisma);
  const user = await prisma.user.findUnique({ where: { id: String(userId || '') }, select: { id: true } });
  if (!user) throw new Error('Pessoa não encontrada.');
  if (await getCard(prisma, { userId: user.id })) throw new Error('Essa pessoa já tem cartão.');
  const limit = limitCents == null ? DEFAULT_LIMIT_CENTS : Math.round(Number(limitCents));
  if (!(limit >= 0)) throw new Error('Limite inválido.');
  await prisma.$executeRawUnsafe(`INSERT INTO "CrediarioCard" ("id","userId","limitCents","note","createdById") VALUES ($1,$2,$3,$4,$5)`, uid(), user.id, limit, note || null, createdById || null);
  return getCard(prisma, { userId: user.id });
}

async function updateCard(prisma, id, { limitCents, status }) {
  const card = await getCard(prisma, { id });
  if (!card) throw new Error('Cartão não encontrado.');
  const limit = limitCents == null ? card.limitCents : Math.round(Number(limitCents));
  if (!(limit >= 0)) throw new Error('Limite inválido.');
  const st = status == null ? card.status : String(status);
  if (!['ACTIVE', 'BLOCKED'].includes(st)) throw new Error('Situação inválida.');
  await prisma.$executeRawUnsafe(`UPDATE "CrediarioCard" SET "limitCents" = $2, "status" = $3, "updatedAt" = NOW() WHERE "id" = $1`, id, limit, st);
  return getCard(prisma, { id });
}

// Lança uma compra no cartão. `force` é para o dono lançar compra antiga acima do limite.
async function addPurchase(prisma, cardId, { description, totalCents, installments, purchaseDate, firstDueDate, storeId, createdById, force }) {
  const card = await getCard(prisma, { id: cardId });
  if (!card) throw new Error('Cartão não encontrado.');
  if (card.status !== 'ACTIVE' && !force) throw new Error('Cartão bloqueado.');
  const desc = String(description || '').trim().slice(0, 200);
  if (!desc) throw new Error('Informe o que foi comprado.');
  const date = validYmd(purchaseDate) ? purchaseDate : today();
  const first = validYmd(firstDueDate) ? firstDueDate : addMonths(date, 1);
  const parcels = schedule(totalCents, installments || 1, first);
  const total = parcels.reduce((s, p) => s + p.amountCents, 0);
  if (first < date) throw new Error('O primeiro vencimento não pode ser antes da compra.');
  const id = uid();
  await prisma.$transaction(async (tx) => {
    const [locked] = await tx.$queryRawUnsafe(`SELECT * FROM "CrediarioCard" WHERE "id" = $1 FOR UPDATE`, card.id);
    const { availableCents } = summarize(locked, await openInstallments(tx, [card.id]));
    if (total > availableCents && !force) throw new Error(`Compra acima do limite disponível (R$ ${(availableCents / 100).toFixed(2).replace('.', ',')}).`);
    await tx.$executeRawUnsafe(`INSERT INTO "CrediarioPurchase" ("id","cardId","description","storeId","purchaseDate","totalCents","installments","createdById") VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      id, card.id, desc, storeId || null, date, total, parcels.length, createdById || null);
    for (const p of parcels) await tx.$executeRawUnsafe(`INSERT INTO "CrediarioInstallment" ("id","purchaseId","number","dueDate","amountCents") VALUES ($1,$2,$3,$4,$5)`, uid(), id, p.number, p.dueDate, p.amountCents);
  });
  return id;
}

async function cancelPurchase(prisma, purchaseId, userId) {
  await ensureSchema(prisma);
  const n = await prisma.$executeRawUnsafe(`UPDATE "CrediarioPurchase" p SET "canceledAt" = NOW(), "canceledById" = $2 WHERE p."id" = $1 AND p."canceledAt" IS NULL
    AND NOT EXISTS (SELECT 1 FROM "CrediarioInstallment" i WHERE i."purchaseId" = p."id" AND i."paidCents" > 0)`, purchaseId, userId || null);
  if (n) return;
  const [p] = await prisma.$queryRawUnsafe(`SELECT "canceledAt" FROM "CrediarioPurchase" WHERE "id" = $1`, purchaseId);
  if (!p) throw new Error('Compra não encontrada.');
  if (p.canceledAt) throw new Error('Compra já cancelada.');
  throw new Error('Compra com pagamento registrado: estorne o pagamento antes de cancelar.');
}

// Baixa de parcela: total (sem valor) ou parcial. `undo` estorna a baixa.
async function payInstallment(prisma, installmentId, { amountCents, userId, undo }) {
  await ensureSchema(prisma);
  const [i] = await prisma.$queryRawUnsafe(`SELECT i.*, p."canceledAt" FROM "CrediarioInstallment" i JOIN "CrediarioPurchase" p ON p.id = i."purchaseId" WHERE i."id" = $1`, installmentId);
  if (!i) throw new Error('Parcela não encontrada.');
  if (i.canceledAt) throw new Error('Compra cancelada.');
  if (undo) { await prisma.$executeRawUnsafe(`UPDATE "CrediarioInstallment" SET "paidCents" = 0, "paidAt" = NULL, "paidById" = NULL WHERE "id" = $1`, i.id); return; }
  const open = i.amountCents - i.paidCents;
  if (open <= 0) throw new Error('Parcela já paga.');
  const value = amountCents == null ? open : Math.round(Number(amountCents));
  if (!(value > 0 && value <= open)) throw new Error('Valor do pagamento inválido.');
  const n = await prisma.$executeRawUnsafe(`UPDATE "CrediarioInstallment" SET "paidCents" = "paidCents" + $2, "paidAt" = NOW(), "paidById" = $3 WHERE "id" = $1 AND "paidCents" + $2 <= "amountCents"`, i.id, value, userId || null);
  if (!n) throw new Error('Essa parcela já recebeu outro pagamento. Atualize a tela.');
}

module.exports = { DEFAULT_LIMIT_CENTS, MAX_INSTALLMENTS, ensureSchema, schedule, addMonths, summarize, cardNumber, syncSellers,
  listCards, getCard, cardDetail, createCard, updateCard, addPurchase, cancelPurchase, payInstallment };
