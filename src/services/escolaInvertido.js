// Escola — questionário invertido do vendedor.
// Rodada cara a cara (duas marcas por item), um compromisso de 30 dias ligado a um número
// que o vendedor lança todo dia, e a comparação entre rodadas.
// O conteúdo do questionário (itens, textos) fica no BANCO, nunca neste arquivo.
const crypto = require('crypto');

const SLUG = 'invertido';
const envDays = Number(process.env.ESCOLA_DIAS_COMPROMISSO);
const DAYS = Number.isInteger(envDays) && envDays >= 7 && envDays <= 120 ? envDays : 30;
// JSONB não guarda a ordem das chaves: para comparar dois conteúdos, ordena antes.
const stable = (v) => (Array.isArray(v) ? v.map(stable) : v && typeof v === 'object' ? Object.keys(v).sort().reduce((o, k) => { o[k] = stable(v[k]); return o; }, {}) : v);
const TZ_MS = 3 * 3600000; // America/Fortaleza, UTC-3 fixo
const id = () => crypto.randomUUID();
const ymd = (d) => new Date(new Date(d).getTime() - TZ_MS).toISOString().slice(0, 10);
const dayStart = (day) => new Date(day + 'T03:00:00.000Z');
const addDays = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const diffDays = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);
const asDay = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v || '').slice(0, 10));
const fail = (msg) => Object.assign(new Error(msg), { expose: true });

let ready = null;
function ensureSchema(prisma) {
  if (!ready) {
    ready = (async () => {
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "EscolaQuestionario" (
        "id" TEXT PRIMARY KEY, "slug" TEXT NOT NULL, "version" INTEGER NOT NULL, "content" JSONB NOT NULL,
        "createdById" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT NOW(), UNIQUE ("slug", "version"))`);
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "EscolaRodada" (
        "id" TEXT PRIMARY KEY, "sellerId" TEXT NOT NULL, "questionarioId" TEXT NOT NULL, "numero" INTEGER NOT NULL,
        "status" TEXT NOT NULL DEFAULT 'MARCANDO', "answers" JSONB NOT NULL DEFAULT '{}', "extra" TEXT,
        "startedById" TEXT, "startedAt" TIMESTAMP(3) NOT NULL DEFAULT NOW(), "markedAt" TIMESTAMP(3),
        "itemN" INTEGER, "commitment" TEXT, "metricLabel" TEXT, "metricType" TEXT,
        "committedAt" TIMESTAMP(3), "startDay" DATE, "dueDay" DATE,
        "prevMonth" TEXT, "prevMonthSalesCents" INTEGER, "prev30SalesCents" INTEGER,
        "closedAt" TIMESTAMP(3), "closeDay" DATE, "closeSalesCents" INTEGER, "closedById" TEXT,
        UNIQUE ("sellerId", "numero"))`);
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "EscolaRegistro" (
        "id" TEXT PRIMARY KEY, "rodadaId" TEXT NOT NULL, "day" DATE NOT NULL, "value" INTEGER NOT NULL,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT NOW(), UNIQUE ("rodadaId", "day"))`);
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "EscolaRodada_seller_idx" ON "EscolaRodada" ("sellerId", "status")`);
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}

// ---------- questionário (conteúdo no banco) ----------
function cleanContent(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  const txt = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
  const obj = (x) => (x && typeof x === 'object' ? x : {});
  const sections = (Array.isArray(c.sections) ? c.sections : []).map(obj).map((s) => ({
    key: txt(s.key, 4), title: txt(s.title, 80),
    items: (Array.isArray(s.items) ? s.items : []).map(obj).map((i) => ({
      n: Number(i.n), text: txt(i.text, 240), metric: txt(i.metric, 120), metricType: i.metricType === 'sn' ? 'sn' : 'n',
    })),
  }));
  const ns = sections.flatMap((s) => s.items.map((i) => i.n));
  if (!ns.length) throw fail('Questionário sem itens.');
  if (ns.some((n) => !Number.isInteger(n) || n < 1) || new Set(ns).size !== ns.length) throw fail('Questionário com número de item repetido ou inválido.');
  if (sections.some((s) => !s.title || s.items.some((i) => !i.text))) throw fail('Questionário com bloco ou item sem texto.');
  return { title: txt(c.title, 120), lead: txt(c.lead, 120), intro: txt(c.intro, 600), scale: (Array.isArray(c.scale) ? c.scale : []).slice(0, 3).map((x) => txt(x, 20)),
    openQuestion: txt(c.openQuestion, 240), rules: (Array.isArray(c.rules) ? c.rules : []).slice(0, 8).map((x) => txt(x, 240)), sections };
}
const itemsOf = (content) => (content.sections || []).flatMap((s) => s.items.map((i) => ({ ...i, section: s.title })));

async function activeQuestionario(prisma) {
  await ensureSchema(prisma);
  const r = await prisma.$queryRawUnsafe(`SELECT * FROM "EscolaQuestionario" WHERE "slug" = $1 ORDER BY "version" DESC LIMIT 1`, SLUG);
  return r[0] || null;
}
async function getQuestionario(prisma, qid) {
  const r = await prisma.$queryRawUnsafe(`SELECT * FROM "EscolaQuestionario" WHERE "id" = $1`, qid);
  return r[0] || null;
}
async function saveQuestionario(prisma, raw, userId) {
  await ensureSchema(prisma);
  const content = cleanContent(raw);
  const cur = await activeQuestionario(prisma);
  if (cur && JSON.stringify(stable(cur.content)) === JSON.stringify(stable(content))) return { id: cur.id, version: cur.version, unchanged: true };
  const row = { id: id(), version: (cur ? cur.version : 0) + 1 };
  await prisma.$executeRawUnsafe(`INSERT INTO "EscolaQuestionario" ("id","slug","version","content","createdById") VALUES ($1,$2,$3,$4::jsonb,$5)`,
    row.id, SLUG, row.version, JSON.stringify(content), userId || null);
  return row;
}

// ---------- vendas do vendedor ----------
async function salesCents(prisma, sellerId, from, to) {
  const r = await prisma.sale.aggregate({ _sum: { totalAmount: true }, where: { sellerId, status: { not: 'canceled' }, createdAt: { gte: from, lt: to } } });
  return Math.round(Number(r._sum.totalAmount || 0) * 100);
}
function monthBefore(day) {
  const [y, m] = day.split('-').map(Number);
  const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
  const key = `${py}-${String(pm).padStart(2, '0')}`;
  return { key, from: dayStart(`${key}-01`), to: dayStart(`${y}-${String(m).padStart(2, '0')}-01`) };
}

// ---------- rodadas ----------
async function rounds(prisma, sellerId) {
  await ensureSchema(prisma);
  return prisma.$queryRawUnsafe(`SELECT * FROM "EscolaRodada" WHERE "sellerId" = $1 ORDER BY "numero" ASC`, sellerId);
}
async function getRound(prisma, rid) {
  await ensureSchema(prisma);
  const r = await prisma.$queryRawUnsafe(`SELECT * FROM "EscolaRodada" WHERE "id" = $1`, String(rid || ''));
  return r[0] || null;
}
const logsOf = (prisma, rid) => prisma.$queryRawUnsafe(`SELECT "day","value" FROM "EscolaRegistro" WHERE "rodadaId" = $1 ORDER BY "day" ASC`, rid);

async function startRound(prisma, { sellerId, startedById, force = false, now = new Date() }) {
  const all = await rounds(prisma, sellerId);
  const open = all.find((r) => r.status === 'MARCANDO' || r.status === 'ESCOLHENDO');
  if (open) return open;
  const active = all.find((r) => r.status === 'ATIVA');
  if (active && !force && ymd(now) < asDay(active.dueDay)) throw fail('Um compromisso por vez. O questionário é refeito a partir de ' + asDay(active.dueDay).split('-').reverse().join('/') + '.');
  const q = await activeQuestionario(prisma);
  if (!q) throw fail('Questionário ainda não cadastrado.');
  const row = { id: id(), numero: all.length ? all[all.length - 1].numero + 1 : 1 };
  try {
    await prisma.$executeRawUnsafe(`INSERT INTO "EscolaRodada" ("id","sellerId","questionarioId","numero","startedById","startedAt") VALUES ($1,$2,$3,$4,$5,$6)`,
      row.id, sellerId, q.id, row.numero, startedById || null, now);
  } catch (e) { // dois toques ao mesmo tempo: fica a rodada que entrou primeiro
    const again = (await rounds(prisma, sellerId)).find((r) => r.status === 'MARCANDO' || r.status === 'ESCOLHENDO');
    if (again) return again;
    throw e;
  }
  return getRound(prisma, row.id);
}

function cleanMarks(content, marks) {
  const valid = new Set(itemsOf(content).map((i) => i.n));
  const out = {};
  for (const [k, m] of Object.entries(marks && typeof marks === 'object' ? marks : {})) {
    const n = Number(k);
    if (!valid.has(n)) throw fail('Item que não existe no questionário.');
    const one = {};
    for (const who of ['v', 'd']) {
      if (!m || m[who] === undefined) continue;
      if (m[who] === null) { one[who] = null; continue; }
      if (![0, 1, 2].includes(m[who])) throw fail('Marca inválida: use nunca, às vezes ou sempre.');
      one[who] = m[who];
    }
    out[n] = one;
  }
  return out;
}
async function saveMarks(prisma, rid, { marks, extra }) {
  const r = await getRound(prisma, rid);
  if (!r) throw fail('Rodada não encontrada.');
  if (r.status !== 'MARCANDO') throw fail('Rodada já marcada: as marcas não mudam mais.');
  const q = await getQuestionario(prisma, r.questionarioId);
  const add = cleanMarks(q.content, marks);
  // Junta marca a marca dentro do banco: dois toques seguidos não se atropelam.
  for (const [n, one] of Object.entries(add)) {
    for (const who of Object.keys(one)) {
      await prisma.$executeRawUnsafe(
        `UPDATE "EscolaRodada" SET "answers" = "answers" || jsonb_build_object($2::text, COALESCE("answers"->$2::text, '{}'::jsonb) || jsonb_build_object($3::text, $4::jsonb)) WHERE "id" = $1 AND "status" = 'MARCANDO'`,
        r.id, String(n), who, JSON.stringify(one[who]));
    }
  }
  if (extra !== undefined) await prisma.$executeRawUnsafe(`UPDATE "EscolaRodada" SET "extra" = $2 WHERE "id" = $1 AND "status" = 'MARCANDO'`, r.id, String(extra || '').trim().slice(0, 2000) || null);
  return getRound(prisma, r.id);
}
function missing(content, answers) {
  const a = answers || {};
  return itemsOf(content).filter((i) => !a[i.n] || ![0, 1, 2].includes(a[i.n].v) || ![0, 1, 2].includes(a[i.n].d)).map((i) => i.n);
}
async function finishMarks(prisma, rid, { now = new Date() } = {}) {
  const r = await getRound(prisma, rid);
  if (!r) throw fail('Rodada não encontrada.');
  if (r.status !== 'MARCANDO') return r;
  const q = await getQuestionario(prisma, r.questionarioId);
  const miss = missing(q.content, r.answers);
  if (miss.length) throw fail('Faltam as duas marcas em ' + miss.length + (miss.length === 1 ? ' item: ' : ' itens: ') + miss.slice(0, 8).join(', ') + (miss.length > 8 ? '…' : '') + '.');
  await prisma.$executeRawUnsafe(`UPDATE "EscolaRodada" SET "status" = 'ESCOLHENDO', "markedAt" = $2 WHERE "id" = $1 AND "status" = 'MARCANDO'`, r.id, now);
  return getRound(prisma, r.id);
}
async function reopenMarks(prisma, rid) {
  await prisma.$executeRawUnsafe(`UPDATE "EscolaRodada" SET "status" = 'MARCANDO', "markedAt" = NULL WHERE "id" = $1 AND "status" = 'ESCOLHENDO'`, String(rid || ''));
  return getRound(prisma, rid);
}

async function commit(prisma, rid, { itemN, commitment, metricLabel, metricType, closedById, now = new Date() }) {
  const r = await getRound(prisma, rid);
  if (!r) throw fail('Rodada não encontrada.');
  if (r.status !== 'ESCOLHENDO') throw fail(r.status === 'MARCANDO' ? 'Termine de marcar antes de escolher o item.' : 'Compromisso já registrado nesta rodada.');
  const q = await getQuestionario(prisma, r.questionarioId);
  const item = itemsOf(q.content).find((i) => i.n === Number(itemN));
  if (!item) throw fail('Escolha um item da lista.');
  const text = String(commitment || '').trim();
  if (text.length < 10) throw fail('Escreva o compromisso com as suas palavras.');
  const label = String(metricLabel || item.metric || '').trim().slice(0, 120);
  if (!label) throw fail('Informe o número que vai acompanhar o compromisso.');
  const type = metricType === 'sn' || (metricType == null && item.metricType === 'sn') ? 'sn' : 'n';
  const today = ymd(now);
  const pm = monthBefore(today);
  const prevMonthSales = await salesCents(prisma, r.sellerId, pm.from, pm.to);
  const prev30 = await salesCents(prisma, r.sellerId, dayStart(addDays(today, -DAYS)), dayStart(today));
  const previous = (await rounds(prisma, r.sellerId)).find((x) => x.status === 'ATIVA');
  const closeSales = previous ? await salesCents(prisma, r.sellerId, dayStart(asDay(previous.startDay)), dayStart(today)) : null;
  await prisma.$transaction(async (tx) => {
    // Um compromisso por vez: o anterior fecha no mesmo instante em que este entra.
    if (previous) await tx.$executeRawUnsafe(`UPDATE "EscolaRodada" SET "status" = 'FECHADA', "closedAt" = $2, "closeDay" = $3::date, "closeSalesCents" = $4, "closedById" = $5 WHERE "id" = $1 AND "status" = 'ATIVA'`,
      previous.id, now, today, closeSales, closedById || null);
    const n = await tx.$executeRawUnsafe(`UPDATE "EscolaRodada" SET "status" = 'ATIVA', "itemN" = $2, "commitment" = $3, "metricLabel" = $4, "metricType" = $5,
      "committedAt" = $6, "startDay" = $7::date, "dueDay" = $8::date, "prevMonth" = $9, "prevMonthSalesCents" = $10, "prev30SalesCents" = $11
      WHERE "id" = $1 AND "status" = 'ESCOLHENDO' AND NOT EXISTS (SELECT 1 FROM "EscolaRodada" o WHERE o."sellerId" = $12 AND o."status" = 'ATIVA')`,
      r.id, item.n, text.slice(0, 600), label, type, now, today, addDays(today, DAYS), pm.key, prevMonthSales, prev30, r.sellerId);
    if (!n) throw fail('Compromisso já registrado nesta rodada.');
  });
  return getRound(prisma, r.id);
}

async function closeRound(prisma, rid, { closedById, now = new Date() } = {}) {
  const r = await getRound(prisma, rid);
  if (!r || r.status !== 'ATIVA') throw fail('Compromisso não está aberto.');
  const today = ymd(now);
  const sales = await salesCents(prisma, r.sellerId, dayStart(asDay(r.startDay)), dayStart(today));
  await prisma.$executeRawUnsafe(`UPDATE "EscolaRodada" SET "status" = 'FECHADA', "closedAt" = $2, "closeDay" = $3::date, "closeSalesCents" = $4, "closedById" = $5 WHERE "id" = $1 AND "status" = 'ATIVA'`,
    r.id, now, today, sales, closedById || null);
  return getRound(prisma, r.id);
}
// Apaga a rodada inteira com os lançamentos. A rota só deixa usar na conta de quem está logado (rodada de teste).
async function eraseRound(prisma, rid) {
  await prisma.$executeRawUnsafe(`DELETE FROM "EscolaRegistro" WHERE "rodadaId" = $1`, String(rid || ''));
  return prisma.$executeRawUnsafe(`DELETE FROM "EscolaRodada" WHERE "id" = $1`, String(rid || ''));
}
async function discardRound(prisma, rid) {
  const n = await prisma.$executeRawUnsafe(`DELETE FROM "EscolaRodada" WHERE "id" = $1 AND "status" IN ('MARCANDO','ESCOLHENDO')`, String(rid || ''));
  if (!n) throw fail('Só dá para descartar rodada que ainda não virou compromisso.');
  return true;
}

async function logDay(prisma, rid, { value, day, now = new Date() }) {
  const r = await getRound(prisma, rid);
  if (!r || r.status !== 'ATIVA') throw fail('Compromisso não está aberto.');
  const today = ymd(now);
  const d = day ? String(day).slice(0, 10) : today;
  const real = /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d + 'T12:00:00Z')) && new Date(d + 'T12:00:00Z').toISOString().slice(0, 10) === d;
  if (!real || d < asDay(r.startDay) || d > today) throw fail('Dia fora do período do compromisso.');
  const v = value;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > (r.metricType === 'sn' ? 1 : 9999)) throw fail('Número inválido.');
  await prisma.$executeRawUnsafe(`INSERT INTO "EscolaRegistro" ("id","rodadaId","day","value") VALUES ($1,$2,$3::date,$4)
    ON CONFLICT ("rodadaId","day") DO UPDATE SET "value" = EXCLUDED."value"`, id(), r.id, d, v);
  return { day: d, value: v };
}

// ---------- medir ----------
// Número ligado: média do começo contra média do fim do período (até 7 lançamentos de cada ponta).
function trend(logs, type) {
  const vals = logs.map((l) => Number(l.value));
  const n = vals.length;
  if (n < 2) return { days: n, first: null, last: null, direction: null };
  const k = Math.min(7, Math.floor(n / 2));
  const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const scale = type === 'sn' ? 100 : 1;
  const first = Math.round(avg(vals.slice(0, k)) * scale * 10) / 10, last = Math.round(avg(vals.slice(-k)) * scale * 10) / 10;
  return { days: n, first, last, direction: last > first ? 'subiu' : last < first ? 'caiu' : 'igual' };
}
function salesCompare(r, liveSalesCents, today) {
  if (!r.startDay) return null;
  const end = r.closeDay ? asDay(r.closeDay) : today;
  const days = Math.max(0, diffDays(asDay(r.startDay), end));
  const during = r.closeDay ? r.closeSalesCents : liveSalesCents;
  const win = r.dueDay ? diffDays(asDay(r.startDay), asDay(r.dueDay)) || DAYS : DAYS; // janela gravada na rodada
  const beforePerDay = r.prev30SalesCents == null ? null : Math.round(r.prev30SalesCents / win);
  const duringPerDay = days > 0 && during != null ? Math.round(during / days) : null;
  return { prevMonth: r.prevMonth, prevMonthSalesCents: r.prevMonthSalesCents, prev30SalesCents: r.prev30SalesCents, days, duringSalesCents: during,
    beforePerDayCents: beforePerDay, duringPerDayCents: duringPerDay,
    direction: beforePerDay == null || duringPerDay == null ? null : duringPerDay > beforePerDay ? 'subiu' : duringPerDay < beforePerDay ? 'caiu' : 'igual' };
}
async function measured(prisma, r, { now = new Date() } = {}) {
  if (!r || !r.startDay) return null;
  const today = ymd(now);
  const logs = (await logsOf(prisma, r.id)).map((l) => ({ day: asDay(l.day), value: l.value }));
  // Compromisso aberto: a média por dia só conta dia fechado (hoje ainda está no meio). O total mostrado inclui hoje.
  const live = r.status === 'ATIVA' ? await salesCents(prisma, r.sellerId, dayStart(asDay(r.startDay)), dayStart(today)) : null;
  const sales = salesCompare(r, live, today);
  if (sales && r.status === 'ATIVA') sales.totalSalesCents = await salesCents(prisma, r.sellerId, dayStart(asDay(r.startDay)), new Date(now.getTime() + 1));
  const q = r.itemN ? await getQuestionario(prisma, r.questionarioId) : null;
  const item = q ? itemsOf(q.content).find((i) => i.n === r.itemN) : null;
  return { logs, number: trend(logs, r.metricType), sales, itemText: item ? item.text : null };
}
const publicRound = (r) => r && ({ id: r.id, numero: r.numero, status: r.status, answers: r.answers || {}, extra: r.extra || '', startedAt: r.startedAt, markedAt: r.markedAt,
  itemN: r.itemN, commitment: r.commitment, metricLabel: r.metricLabel, metricType: r.metricType, committedAt: r.committedAt,
  startDay: r.startDay ? asDay(r.startDay) : null, dueDay: r.dueDay ? asDay(r.dueDay) : null, closeDay: r.closeDay ? asDay(r.closeDay) : null });

// Tela do vendedor: o que está aberto agora, o compromisso do dia e a rodada anterior para comparar.
async function state(prisma, sellerId, { now = new Date() } = {}) {
  const all = await rounds(prisma, sellerId);
  const open = all.find((r) => r.status === 'MARCANDO' || r.status === 'ESCOLHENDO') || null;
  const active = all.find((r) => r.status === 'ATIVA') || null;
  const closed = all.filter((r) => r.status === 'FECHADA');
  const q = open ? await getQuestionario(prisma, open.questionarioId) : await activeQuestionario(prisma);
  const today = ymd(now);
  // Comparação: a rodada que está sendo feita agora (ou o compromisso aberto) contra a rodada anterior a ela.
  const cur = open || active;
  const before = cur ? all.filter((r) => r.numero < cur.numero && r.status !== 'MARCANDO').pop() || null : closed[closed.length - 1] || null;
  return {
    today, days: DAYS,
    questionario: q ? { id: q.id, version: q.version, ...q.content } : null,
    open: publicRound(open),
    active: active ? { ...publicRound(active), ...(await measured(prisma, active, { now })),
      daysLeft: Math.max(0, diffDays(today, asDay(active.dueDay))), canRedo: !open && today >= asDay(active.dueDay) } : null,
    before: before ? { ...publicRound(before), ...(await measured(prisma, before, { now })) } : null,
    canStart: !open && !active,
    history: all.filter((r) => r.status !== 'MARCANDO').map((r) => ({ numero: r.numero, status: r.status, itemN: r.itemN, startDay: r.startDay ? asDay(r.startDay) : null })),
  };
}

// Painel do dono: por vendedor e, somando todos, os itens que mais aparecem.
async function panel(prisma, { now = new Date() } = {}) {
  await ensureSchema(prisma);
  const all = await prisma.$queryRawUnsafe(`SELECT * FROM "EscolaRodada" ORDER BY "sellerId", "numero" ASC`);
  // Rodada na conta do dono é teste: não entra no painel.
  const sellers = await prisma.user.findMany({ where: { OR: [{ role: 'seller', active: true }, { id: { in: [...new Set(all.map((r) => r.sellerId))] }, role: { in: ['seller', 'manager'] } }] },
    select: { id: true, name: true, role: true, active: true, store: { select: { name: true } } }, orderBy: { name: 'asc' } });
  const q = await activeQuestionario(prisma);
  const qCache = new Map();
  const itemsFor = async (qid) => { if (!qCache.has(qid)) { const x = await getQuestionario(prisma, qid); qCache.set(qid, x ? itemsOf(x.content) : []); } return qCache.get(qid); };
  const today = ymd(now);
  const rows = [];
  const tally = new Map(); // item -> soma das marcas na última rodada marcada de cada vendedor
  for (const u of sellers) {
    const mine = all.filter((r) => r.sellerId === u.id);
    const open = mine.find((r) => r.status === 'MARCANDO' || r.status === 'ESCOLHENDO');
    const active = mine.find((r) => r.status === 'ATIVA');
    const lastClosed = mine.filter((r) => r.status === 'FECHADA').pop();
    const shown = active || lastClosed || null;
    const marked = mine.filter((r) => r.status !== 'MARCANDO').pop();
    if (marked) {
      for (const it of await itemsFor(marked.questionarioId)) {
        const a = (marked.answers || {})[it.n]; if (!a) continue;
        const t = tally.get(it.n) || { n: it.n, text: it.text, section: it.section, seller: 0, owner: 0, people: 0, chosen: 0, differ: 0 };
        t.seller += a.v || 0; t.owner += a.d || 0; t.people += 1; if (a.v !== a.d) t.differ += 1;
        tally.set(it.n, t);
      }
    }
    for (const r of mine) if (r.itemN && tally.has(r.itemN) && r === (active || lastClosed)) tally.get(r.itemN).chosen += 1;
    const item = shown ? (await itemsFor(shown.questionarioId)).find((i) => i.n === shown.itemN) : null;
    rows.push({
      seller: { id: u.id, name: u.name, store: u.store ? u.store.name : null, active: u.active },
      rounds: mine.filter((r) => r.status !== 'MARCANDO').length,
      stage: open ? (open.status === 'MARCANDO' ? 'marcando' : 'escolhendo o item') : active ? (today >= asDay(active.dueDay) ? 'hora de refazer' : 'compromisso aberto') : lastClosed ? 'fechado, sem novo' : 'não fez',
      round: shown ? { ...publicRound(shown), answers: undefined, itemText: item ? item.text : null, daysLeft: shown.status === 'ATIVA' ? Math.max(0, diffDays(today, asDay(shown.dueDay))) : null,
        ...(await measured(prisma, shown, { now })), logs: undefined } : null,
    });
  }
  const items = [...tally.values()].map((t) => ({ ...t, total: t.seller + t.owner, max: t.people * 4 })).sort((a, b) => b.total - a.total || b.chosen - a.chosen || a.n - b.n);
  return { today, days: DAYS, hasQuestionario: !!q, version: q ? q.version : null, sellers: rows, items };
}

module.exports = { DAYS, ensureSchema, cleanContent, itemsOf, activeQuestionario, saveQuestionario, startRound, saveMarks, missing, finishMarks, reopenMarks,
  commit, closeRound, discardRound, eraseRound, cleanMarks, logDay, trend, salesCompare, state, panel, getRound, ymd, addDays };
