// Roleta do dia (dono 17/12/2026). Uma rodada por dia para TODAS as lojas (Baratão incluído):
// - às 08:00 o sistema sorteia ao acaso um vendedor escalado (o embaixador) e manda o link da roleta;
// - o embaixador gira; o desafio sai ao acaso (pode repetir) e vai pelo WhatsApp para todos os vendedores;
// - valem as vendas do DIA TODO (00:00 até as 22h), qualquer que seja a hora do giro (dono 18/12/2026); o sistema calcula o vencedor sozinho e avisa todos.
// Sem giro automático (dono 17/12/2026: "Não coloque giro automático"): só o embaixador (ou o dono) gira.
// Só conta venda paga (status completed): cancelada, Pix não pago, troca e venda devolvida no dia ficam fora.
const crypto = require('crypto');
const { isSock } = require('./rankingCommission');

const TZ = 3 * 3600000; // America/Fortaleza (UTC-3)
const ymdOf = (ms) => new Date(ms - TZ).toISOString().slice(0, 10);
const at = (ymd, hhmm) => new Date(`${ymd}T${hhmm}:00-03:00`);
const fold = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const DEFAULT_SLICES = [
  { key: 'pares', position: 1, challenge: 'Mais tênis e chuteira em uma única venda', prize: 'Refrigerante 2 litros' },
  { key: 'valor', position: 2, challenge: 'Maior valor em uma única venda', prize: 'Energético 250 ml' },
  { key: 'pecas', position: 3, challenge: 'Mais peças em uma única venda', prize: 'Barra de chocolate 80 g' },
  { key: 'meias', position: 4, challenge: 'Mais meias vendidas no dia', prize: 'Salgadinho 68 g' },
];
const MAX_PRIZE_CENTS = 1000; // nenhum prêmio acima de R$ 10 (dono 17/12/2026)

let schemaReady = null;
function ensureSchema(prisma) {
  if (!schemaReady) schemaReady = (async () => {
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "RouletteConfig" ("id" TEXT PRIMARY KEY, "ativo" BOOLEAN NOT NULL DEFAULT FALSE,
      "drawAt" TEXT NOT NULL DEFAULT '08:00', "autoSpinAt" TEXT NOT NULL DEFAULT '12:00', "cutoff" TEXT NOT NULL DEFAULT '22:00', "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "RouletteSlice" ("key" TEXT PRIMARY KEY, "position" INT NOT NULL, "challenge" TEXT NOT NULL,
      "prize" TEXT NOT NULL, "costCents" INT, "active" BOOLEAN NOT NULL DEFAULT TRUE, "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "RouletteDay" ("day" TEXT PRIMARY KEY, "ambassadorId" TEXT, "status" TEXT NOT NULL,
      "sliceKey" TEXT, "challenge" TEXT, "prize" TEXT, "costCents" INT, "spunAt" TIMESTAMPTZ, "spunBy" TEXT, "cutoffAt" TIMESTAMPTZ,
      "closedAt" TIMESTAMPTZ, "winnerSellerId" TEXT, "winnerStoreId" TEXT, "winnerSaleId" TEXT, "winnerValue" DOUBLE PRECISION,
      "winnerAt" TIMESTAMPTZ, "deliveredAt" TIMESTAMPTZ, "deliveredById" TEXT, "notes" JSONB, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    // Quem girou valendo (login do vendedor, dono 18/12/2026).
    await prisma.$executeRawUnsafe(`ALTER TABLE "RouletteDay" ADD COLUMN IF NOT EXISTS "spunById" TEXT`);
    await prisma.$executeRawUnsafe(`INSERT INTO "RouletteConfig" ("id") VALUES ('main') ON CONFLICT DO NOTHING`);
    for (const s of DEFAULT_SLICES) {
      await prisma.$executeRaw`INSERT INTO "RouletteSlice" ("key","position","challenge","prize") VALUES (${s.key}, ${s.position}, ${s.challenge}, ${s.prize}) ON CONFLICT DO NOTHING`;
    }
  })().catch((e) => { schemaReady = null; throw e; });
  return schemaReady;
}

async function config(prisma) { await ensureSchema(prisma); return (await prisma.$queryRaw`SELECT * FROM "RouletteConfig" WHERE "id" = 'main'`)[0]; }
async function slices(prisma, { all = false } = {}) {
  await ensureSchema(prisma);
  const rows = await prisma.$queryRaw`SELECT * FROM "RouletteSlice" ORDER BY "position"`;
  return all ? rows : rows.filter((r) => r.active);
}
async function getDay(prisma, ymd) { await ensureSchema(prisma); return (await prisma.$queryRaw`SELECT * FROM "RouletteDay" WHERE "day" = ${ymd}`)[0] || null; }

// ---------- contagem ----------
function isPair(item) {
  const c = fold(item.category || item.product?.category);
  if (c) return /^(tenis|chuteira|chuteiras)$/.test(c);
  return /^(tenis|chuteira)/.test(fold(item.productName));
}
const countable = (item) => fold(item.category) !== 'insumo';
const qty = (items, fn) => items.filter(fn).reduce((s, i) => s + Math.max(0, Number(i.quantity) || 0), 0);

// Placar de um desafio. sales: [{ id, sellerId, storeId, createdAt, totalAmount, items }], já filtradas.
// Devolve uma linha por vendedor com pontuação > 0, do melhor para o pior. Empate: quem vendeu primeiro.
function scoreboard(sales, sliceKey) {
  const best = new Map();
  const ordered = [...sales].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  if (sliceKey === 'meias') {
    for (const s of ordered) {
      const n = qty(s.items || [], isSock);
      if (!n) continue;
      const cur = best.get(s.sellerId) || { sellerId: s.sellerId, storeId: s.storeId, value: 0, at: null, saleId: null };
      cur.value += n; cur.at = new Date(s.createdAt); cur.saleId = s.id; cur.storeId = s.storeId; // "chegou primeiro ao total"
      best.set(s.sellerId, cur);
    }
  } else {
    for (const s of ordered) {
      const items = (s.items || []).filter(countable);
      const v = sliceKey === 'pares' ? qty(items, isPair) : sliceKey === 'pecas' ? qty(items, () => true) : Math.round(Number(s.totalAmount || 0) * 100) / 100;
      if (!(v > 0)) continue;
      const cur = best.get(s.sellerId);
      if (!cur || v > cur.value) best.set(s.sellerId, { sellerId: s.sellerId, storeId: s.storeId, value: v, at: new Date(s.createdAt), saleId: s.id });
    }
  }
  return [...best.values()].sort((a, b) => b.value - a.value || a.at - b.at);
}

// Vendas que valem na janela: pagas, sem troca, sem devolução no dia.
async function salesInWindow(prisma, from, to) {
  const sales = await prisma.sale.findMany({
    where: { createdAt: { gte: from, lt: to }, status: 'completed' },
    select: { id: true, sellerId: true, storeId: true, createdAt: true, totalAmount: true, note: true,
      items: { select: { productName: true, category: true, quantity: true, totalPrice: true, product: { select: { name: true, category: true } } } } },
  });
  const dayStart = at(ymdOf(from.getTime()), '00:00');
  const returns = await prisma.fiscalDocument.findMany({
    where: { docType: 'NFE', status: { in: ['authorized', 'processing'] }, createdAt: { gte: dayStart, lt: new Date(to.getTime() + 2 * 3600000) } },
    select: { response: true },
  }).catch(() => []);
  const returned = new Set(returns.map((d) => d.response && d.response.troca && d.response.troca.originalSaleId).filter(Boolean));
  return sales.filter((s) => !/^TROCA/i.test(s.note || '') && !returned.has(s.id));
}

function describe(sliceKey, value) {
  if (sliceKey === 'valor') return brl(value) + ' numa venda';
  if (sliceKey === 'pares') return `${value} ${value === 1 ? 'par' : 'pares'} de tênis/chuteira numa venda`;
  if (sliceKey === 'pecas') return `${value} ${value === 1 ? 'peça' : 'peças'} numa venda`;
  return `${value} ${value === 1 ? 'meia' : 'meias'} no dia`;
}

async function namesFor(prisma, rows) {
  const users = rows.length ? await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.sellerId))] } }, select: { id: true, name: true } }) : [];
  const stores = await prisma.store.findMany({ select: { id: true, name: true } });
  const u = new Map(users.map((x) => [x.id, x.name])), st = new Map(stores.map((x) => [x.id, x.name]));
  return rows.map((r, i) => ({ position: i + 1, sellerId: r.sellerId, name: u.get(r.sellerId) || '—', store: st.get(r.storeId) || null,
    value: r.value, at: r.at, saleId: r.saleId }));
}

// A roleta vale o dia todo, desde 00:00, independente da hora do giro (dono 18/12/2026:
// "Ela sempre vai ser válida para o dia. Independente da hora que rodar").
// Sem .day (simulação do painel) usa o início informado em spunAt.
function windowStart(day) { return day && day.day ? at(day.day, '00:00') : new Date(day.spunAt); }
async function liveBoard(prisma, day) {
  if (!day || !day.spunAt) return [];
  const to = new Date(Math.min(new Date(day.cutoffAt).getTime(), Date.now() + 1000));
  const rows = scoreboard(await salesInWindow(prisma, windowStart(day), to), day.sliceKey);
  return (await namesFor(prisma, rows)).map((r) => ({ ...r, label: describe(day.sliceKey, r.value) }));
}

// ---------- vendedores ----------
async function sellers(prisma) {
  return prisma.user.findMany({ where: { role: 'seller', active: true }, select: { id: true, name: true, phone: true, store: { select: { name: true } } } });
}
async function scheduledToday(prisma, list, ymd) {
  const pulse = require('./sellerPulse');
  const out = [];
  for (const s of list) {
    const [d] = await pulse.shiftsBetween(prisma, s.id, ymd, ymd).catch(() => []);
    if (d && d.start) out.push(s);
  }
  return out;
}

// ---------- WhatsApp ----------
// Nenhum WhatsApp (dono 17/12/2026: "Não vai pro WhatsApp de ninguém"): ele posta o link no grupo e o resultado fica na página.
function whatsappOn() { return String(process.env.ROLETA_WHATSAPP || '0') === '1'; }
function baseUrl() { return String(process.env.ROLETA_BASE_URL || 'https://teniscash.com.br').replace(/\/+$/, ''); }
function linkFor(sellerId, days = 2) {
  const k = require('./payroll/crypto').signLink('rol-' + sellerId, Date.now() + days * 86400000);
  return `${baseUrl()}/roleta.html?k=${encodeURIComponent(k)}`;
}
// Link fixo do grupo de WhatsApp: abre a roleta sem login (ver, girar valendo 1x/dia, girar por diversão).
function groupLink() {
  const g = require('./payroll/crypto').signLink('rol-grupo', 4102444800000);
  return `${baseUrl()}/roleta.html?g=${encodeURIComponent(g)}`;
}
function isGroupKey(g) { return require('./payroll/crypto').verifyLink(g) === 'rol-grupo'; }
function sellerFromLink(k) {
  const id = require('./payroll/crypto').verifyLink(k);
  return id && id.startsWith('rol-') ? id.slice(4) : null;
}
async function send(list, build) {
  if (!whatsappOn()) return { sent: 0, skipped: list.length, off: true };
  const { validPhone } = require('./sellerPulse');
  const wa = require('../whatsapp');
  let sent = 0, failed = 0;
  for (const s of list) {
    const phone = validPhone(s.phone);
    if (!phone) { failed++; continue; }
    const r = await wa.sendCustomMessage(phone, build(s)).catch((e) => ({ ok: false, error: e.message }));
    if (r && r.ok) sent++; else failed++;
  }
  return { sent, failed };
}
const first = (name) => { const w = String(name || '').trim().split(/\s+/)[0] || ''; return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase(); };

// ---------- ciclo do dia ----------
async function draw(prisma, ymd, { notify = true } = {}) {
  const all = await sellers(prisma);
  const scheduled = await scheduledToday(prisma, all, ymd);
  const pool = scheduled.length ? scheduled : all;
  const cfg = await config(prisma);
  const cutoffAt = at(ymd, cfg.cutoff || '22:00');
  if (!pool.length) {
    await prisma.$executeRaw`INSERT INTO "RouletteDay" ("day","status","cutoffAt") VALUES (${ymd}, 'sem-vendedor', ${cutoffAt}) ON CONFLICT DO NOTHING`;
    return { ymd, ambassador: null };
  }
  const amb = pool[crypto.randomInt(pool.length)];
  const n = await prisma.$executeRaw`INSERT INTO "RouletteDay" ("day","ambassadorId","status","cutoffAt","notes")
    VALUES (${ymd}, ${amb.id}, 'sorteado', ${cutoffAt}, ${JSON.stringify({ escalados: scheduled.length, base: scheduled.length ? 'escala' : 'todos' })}::jsonb) ON CONFLICT DO NOTHING`;
  if (!n) return { ymd, ambassador: null, existed: true };
  let msg = null;
  if (notify) msg = await send([amb], () => `🎡 *Roleta do dia*\n\n${first(amb.name)}, você foi sorteado(a) embaixador(a) de hoje! Gire a roleta e descubra o desafio de todas as lojas:\n${linkFor(amb.id)}\n\nVale das vendas do dia todo até as ${cfg.cutoff || '22:00'}.`);
  return { ymd, ambassador: { id: amb.id, name: amb.name }, msg };
}

async function spin(prisma, ymd, { by = 'embaixador', byUserId = null, notify = true } = {}) {
  const list = await slices(prisma);
  if (!list.length) throw new Error('Nenhuma fatia ativa na roleta.');
  const s = list[crypto.randomInt(list.length)];
  const rows = await prisma.$queryRaw`UPDATE "RouletteDay" SET "status" = 'girado', "sliceKey" = ${s.key}, "challenge" = ${s.challenge}, "prize" = ${s.prize},
    "costCents" = ${s.costCents == null ? null : Number(s.costCents)}, "spunAt" = NOW(), "spunBy" = ${by}, "spunById" = ${byUserId}
    WHERE "day" = ${ymd} AND "spunAt" IS NULL AND "status" = 'sorteado' RETURNING *`;
  if (!rows.length) return { ok: false, day: await getDay(prisma, ymd) };
  const day = rows[0];
  await syncAgenda(prisma, ymd);
  const cfg = await config(prisma);
  let msg = null;
  if (notify) {
    const amb = day.ambassadorId ? await prisma.user.findUnique({ where: { id: day.ambassadorId }, select: { name: true } }) : null;
    msg = await send(await sellers(prisma), (v) => `🎡 *Roleta do dia — todas as lojas*\n\n${by === 'automatico' ? 'O sistema girou a roleta' : `${first(amb && amb.name)} girou a roleta`} e saiu:\n\n🎯 *${day.challenge}*\n🎁 Prêmio: *${day.prize}*\n\nValem as vendas do dia todo, até as ${cfg.cutoff || '22:00'}. Um vencedor só, entre todas as lojas.\nPlacar ao vivo: ${linkFor(v.id)}`);
  }
  return { ok: true, day, msg };
}

async function close(prisma, ymd, { notify = true } = {}) {
  const day = await getDay(prisma, ymd);
  if (!day || !day.spunAt || day.closedAt) return { ok: false, day };
  const board = scoreboard(await salesInWindow(prisma, windowStart(day), new Date(day.cutoffAt)), day.sliceKey);
  const w = board[0] || null;
  const rows = await prisma.$queryRaw`UPDATE "RouletteDay" SET "status" = 'fechado', "closedAt" = NOW(), "winnerSellerId" = ${w ? w.sellerId : null},
    "winnerStoreId" = ${w ? w.storeId : null}, "winnerSaleId" = ${w ? w.saleId : null}, "winnerValue" = ${w ? w.value : null}, "winnerAt" = ${w ? w.at : null}
    WHERE "day" = ${ymd} AND "closedAt" IS NULL RETURNING *`;
  if (!rows.length) return { ok: false, day: await getDay(prisma, ymd) };
  await syncAgenda(prisma, ymd);
  const text = await resultText(prisma, rows[0]);
  const grupo = await postResultToGroup(prisma, ymd).catch((e) => ({ ok: false, error: e.message }));
  let msg = null;
  if (notify) msg = await send(await sellers(prisma), () => text);
  return { ok: true, day: rows[0], winner: w, msg, grupo };
}

// Texto do resultado (o mesmo do grupo e do privado). Leva a data: pode sair no dia seguinte se o servidor caiu às 22h.
async function resultText(prisma, day) {
  const dm = `${day.day.slice(8, 10)}/${day.day.slice(5, 7)}`;
  const named = day.winnerSellerId ? (await namesFor(prisma, [{ sellerId: day.winnerSellerId, storeId: day.winnerStoreId, value: day.winnerValue }]))[0] : null;
  return named
    ? `🏆 *Roleta do dia ${dm} — resultado*\n\n🎯 ${day.challenge}\nVencedor(a): *${named.name}*${named.store ? ` (${named.store})` : ''} com ${describe(day.sliceKey, day.winnerValue)}.\n🎁 Prêmio: *${day.prize}*\n\nParabéns! Amanhã tem roleta de novo.`
    : `🎡 *Roleta do dia ${dm} — resultado*\n\n🎯 ${day.challenge}\nNinguém pontuou, então o prêmio (${day.prize}) não sai. Amanhã tem roleta de novo.`;
}

// Resultado no grupo de WhatsApp da equipe (dono 18/12/2026: "Tem q mandar no grupo").
// Mesmo caminho da agenda das 07:00 (Evolution). Sai 1 vez quando o dia fecha; o painel reenvia.
// Grupo: EVOLUTION_GRUPO_ROLETA, senão o mesmo da agenda. ROLETA_GRUPO=off desliga.
function groupJid() { return String(process.env.EVOLUTION_GRUPO_ROLETA || require('./agendaDaily').groupJid()).trim(); }
async function postResultToGroup(prisma, ymd) {
  if (String(process.env.ROLETA_GRUPO || '').toLowerCase() === 'off') return { ok: false, skipped: 'ROLETA_GRUPO=off' };
  const day = await getDay(prisma, ymd);
  if (!day || !day.closedAt) return { ok: false, error: 'O dia ainda não fechou.' };
  const { sendEvolutionRaw } = require('../whatsapp');
  const r = await sendEvolutionRaw(groupJid(), await resultText(prisma, day)).catch((e) => ({ ok: false, error: e.message }));
  const mark = { grupo: { ok: !!(r && r.ok), error: r && r.ok ? null : String((r && r.error) || 'erro'), at: new Date().toISOString() } };
  await prisma.$executeRaw`UPDATE "RouletteDay" SET "notes" = COALESCE("notes", '{}'::jsonb) || ${JSON.stringify(mark)}::jsonb WHERE "day" = ${ymd}`;
  if (!mark.grupo.ok) console.error('[roleta] grupo', ymd, mark.grupo.error);
  return mark.grupo;
}

// ---------- agenda (dono 18/12/2026: "coloque a roleta conectada com a agenda") ----------
// Cada dia girado vira 1 atividade da equipe toda (AgendaActivity, id fixo "roleta-AAAA-MM-DD"):
// desafio, prêmio, quem girou; ao fechar, o vencedor; prêmio entregue = feito. Zerou → sai da agenda.
// Aparece no calendário de cada vendedor (feed .ics) e na agenda do dia.
const SPUN_BY = { embaixador: 'o embaixador', admin: 'o Douglas', grupo: 'pelo link do grupo', vendedor: 'um vendedor', automatico: 'o sistema' };
const hm = (d) => new Date(new Date(d).getTime() - TZ).toISOString().slice(11, 16);
async function syncAgenda(prisma, ymd) {
  const id = `roleta-${ymd}`;
  try {
    const day = await getDay(prisma, ymd);
    if (!day || !day.spunAt) { await prisma.agendaActivity.deleteMany({ where: { id } }); return null; }
    const amb = day.ambassadorId ? await prisma.user.findUnique({ where: { id: day.ambassadorId }, select: { name: true } }) : null;
    const spinner = await spinnerName(prisma, day);
    const quem = spinner || (day.spunBy === 'embaixador' && amb ? `${amb.name} (embaixador)` : (SPUN_BY[day.spunBy] || day.spunBy || '—'));
    const lines = [`Desafio: ${day.challenge}`, `Prêmio: ${day.prize}`, `Girou: ${quem} às ${hm(day.spunAt)}`, `Valem as vendas até ${hm(day.cutoffAt)}`];
    let title = `🎡 Roleta: ${day.challenge}`;
    if (day.closedAt) {
      if (day.winnerSellerId) {
        const w = await prisma.user.findUnique({ where: { id: day.winnerSellerId }, select: { name: true } });
        const st = day.winnerStoreId ? await prisma.store.findUnique({ where: { id: day.winnerStoreId }, select: { name: true } }) : null;
        const label = describe(day.sliceKey, day.winnerValue);
        title = `🏆 Roleta: ${(w && w.name) || 'vencedor'} venceu (${day.prize})`;
        lines.push(`Vencedor: ${(w && w.name) || '—'}${st ? ` · ${st.name}` : ''} · ${label}`);
        lines.push(day.deliveredAt ? `Prêmio entregue em ${new Date(new Date(day.deliveredAt).getTime() - TZ).toISOString().slice(0, 16).replace('T', ' ')}` : 'Prêmio ainda não entregue');
      } else {
        title = `🎡 Roleta: ninguém pontuou (${day.challenge})`;
        lines.push('Ninguém pontuou. O prêmio não saiu.');
      }
    }
    const data = { title: title.slice(0, 200), type: 'meta', date: new Date(`${ymd}T12:00:00Z`), endDate: null, allDay: true, sellerId: null, storeId: null,
      note: lines.join('\n'), done: !!(day.closedAt && (!day.winnerSellerId || day.deliveredAt)) };
    await prisma.agendaActivity.upsert({ where: { id }, create: { id, ...data }, update: data });
    return id;
  } catch (e) { console.error('[roleta] agenda', ymd, e.message); return null; }
}
async function spinnerName(prisma, day) {
  if (!day || !day.spunById) return null;
  const u = await prisma.user.findUnique({ where: { id: day.spunById }, select: { name: true, store: { select: { name: true } } } }).catch(() => null);
  return u ? `${u.name}${u.store && u.store.name ? ` (${u.store.name})` : ''}` : null;
}
let agendaBackfilled = false;
async function backfillAgenda(prisma) {
  if (agendaBackfilled) return;
  agendaBackfilled = true;
  const rows = await prisma.$queryRaw`SELECT "day" FROM "RouletteDay" WHERE "spunAt" IS NOT NULL ORDER BY "day" DESC LIMIT 62`;
  for (const r of rows) await syncAgenda(prisma, r.day);
}

// ---------- ranking ao vivo no grupo (dono 18/12/2026: "conforme esse ranking mudar vc muda e joga no grupo") ----------
// Depois do giro: manda o desafio + ranking no grupo. Mudou o ranking (top 5) → manda de novo, com o aviso das 22h.
// Para não lotar o grupo: no máximo 1 a cada 10 min, menos quando o 1º lugar muda (vai na hora).
const RANK_TOP = 5, RANK_GAP_MS = 10 * 60000;
const rankSig = (board) => board.slice(0, RANK_TOP).map((r) => `${r.sellerId}:${r.value}`).join('|');
const leaderOf = (sig) => String(sig || '').split('|')[0].split(':')[0];
// Desempate explicado no grupo (dono 18/12/2026: "vc tem q explicar o desempate").
function tieRule(sliceKey) {
  return sliceKey === 'meias'
    ? '⚖️ Desempate: com o mesmo total de meias, fica na frente quem chegou primeiro a esse total.'
    : `⚖️ Desempate: com ${sliceKey === 'valor' ? 'o mesmo valor' : 'o mesmo número'}, fica na frente quem fez a venda primeiro (vale a hora da venda). Valem as vendas do dia todo, desde 00:00.`;
}
function rankingText(day, board, nowMs, spinner) {
  const dm = `${day.day.slice(8, 10)}/${day.day.slice(5, 7)}`;
  const medal = ['🥇', '🥈', '🥉'];
  const rows = board.slice(0, RANK_TOP).map((r, i) => `${medal[i] || `${i + 1}º`} ${r.name}${r.store ? ` (${r.store})` : ''} — ${r.label} às ${hm(r.at)}`);
  return `🎡 *Roleta do dia ${dm} — ranking das ${hm(nowMs)}*\n\n🎯 *${day.challenge}*\n🎁 Prêmio: *${day.prize}*\n`
    + (spinner ? `🙋 Girou: *${spinner}* às ${hm(day.spunAt)}\n` : '') + '\n'
    + (rows.length ? rows.join('\n') : 'Ainda ninguém pontuou. A primeira venda que valer entra no ranking.')
    + `\n\n${tieRule(day.sliceKey)}`
    + `\n⏰ O resultado sai às ${hm(day.cutoffAt)}.`; // ranking escrito na mensagem, sem link (dono 18/12)
}
async function postRankingIfChanged(prisma, ymd, { nowMs = Date.now(), force = false } = {}) {
  if (String(process.env.ROLETA_GRUPO || '').toLowerCase() === 'off') return { skipped: 'ROLETA_GRUPO=off' };
  const day = await getDay(prisma, ymd);
  if (!day || !day.spunAt || day.closedAt || nowMs >= new Date(day.cutoffAt).getTime()) return { skipped: 'fora do horário' };
  const board = await liveBoard(prisma, day);
  const sig = rankSig(board);
  const last = (day.notes && day.notes.rank) || null;
  if (!force && last && last.sig === sig) return { skipped: 'igual' };
  if (!force && last && leaderOf(last.sig) === leaderOf(sig) && nowMs - new Date(last.at).getTime() < RANK_GAP_MS) return { skipped: 'espera' };
  const { sendEvolutionRaw } = require('../whatsapp');
  const r = await sendEvolutionRaw(groupJid(), rankingText(day, board, nowMs, await spinnerName(prisma, day))).catch((e) => ({ ok: false, error: e.message }));
  if (!r || !r.ok) {
    const error = String((r && r.error) || 'erro');
    console.error('[roleta] ranking grupo', ymd, error);
    await prisma.$executeRaw`UPDATE "RouletteDay" SET "notes" = COALESCE("notes", '{}'::jsonb) || ${JSON.stringify({ rankErr: { error, at: new Date(nowMs).toISOString() } })}::jsonb WHERE "day" = ${ymd}`;
    return { ok: false, error };
  }
  const mark = { rank: { sig, at: new Date(nowMs).toISOString(), n: ((last && last.n) || 0) + 1 }, rankErr: null };
  await prisma.$executeRaw`UPDATE "RouletteDay" SET "notes" = COALESCE("notes", '{}'::jsonb) || ${JSON.stringify(mark)}::jsonb WHERE "day" = ${ymd}`;
  return { ok: true, sig };
}

// Passo do relógio (a cada 2 min, fuso de Fortaleza). Idempotente: sobrevive a reinício.
async function tick(prisma, nowMs = Date.now()) {
  const cfg = await config(prisma);
  if (!cfg || !cfg.ativo) return { off: true };
  const ymd = ymdOf(nowMs);
  const out = {};
  // Fecha o dia de ontem que ficou aberto (servidor fora do ar às 22h).
  const yesterday = ymdOf(nowMs - 86400000);
  const yd = await getDay(prisma, yesterday);
  if (yd && yd.spunAt && !yd.closedAt) out.ontem = await close(prisma, yesterday);
  let day = await getDay(prisma, ymd);
  const now = new Date(nowMs);
  const cutoff = at(ymd, cfg.cutoff || '22:00');
  if (!day && now >= at(ymd, cfg.drawAt || '08:00') && now < cutoff) { out.draw = await draw(prisma, ymd); day = await getDay(prisma, ymd); }
  day = await getDay(prisma, ymd);
  if (day && day.spunAt && !day.closedAt && now >= new Date(day.cutoffAt)) out.close = await close(prisma, ymd);
  else if (day && day.spunAt && !day.closedAt) {
    const rk = await postRankingIfChanged(prisma, ymd, { nowMs }).catch((e) => ({ ok: false, error: e.message }));
    if (rk && rk.ok !== undefined) out.ranking = rk;
  }
  await backfillAgenda(prisma).catch((e) => console.error('[roleta] agenda backfill', e.message));
  return out;
}

// ---------- painel do Douglas ----------
function metrics(sales) {
  const n = sales.length;
  const pieces = sales.reduce((s, x) => s + qty((x.items || []).filter(countable), () => true), 0);
  const socks = sales.reduce((s, x) => s + qty(x.items || [], isSock), 0);
  const pairs = sales.reduce((s, x) => s + qty((x.items || []).filter(countable), isPair), 0);
  const value = sales.reduce((s, x) => s + Number(x.totalAmount || 0), 0);
  return { vendas: n, valor: Math.round(value * 100) / 100, pecasPorVenda: n ? Math.round(pieces / n * 100) / 100 : 0,
    meiasPorVenda: n ? Math.round(socks / n * 100) / 100 : 0, paresPorVenda: n ? Math.round(pairs / n * 100) / 100 : 0 };
}

async function comparison(prisma) {
  const days = await prisma.$queryRaw`SELECT "day" FROM "RouletteDay" WHERE "spunAt" IS NOT NULL ORDER BY "day"`;
  if (!days.length) return null;
  const rDays = days.map((d) => d.day);
  const firstDay = rDays[0];
  const baseFrom = at(ymdOf(at(firstDay, '12:00').getTime() - 30 * 86400000), '00:00'), baseTo = at(firstDay, '00:00');
  const sel = { storeId: true, totalAmount: true, createdAt: true, items: { select: { productName: true, category: true, quantity: true, product: { select: { name: true, category: true } } } } };
  const [base, after, stores] = await Promise.all([
    prisma.sale.findMany({ where: { createdAt: { gte: baseFrom, lt: baseTo }, status: 'completed' }, select: sel }),
    prisma.sale.findMany({ where: { createdAt: { gte: at(firstDay, '00:00'), lt: new Date(at(rDays[rDays.length - 1], '00:00').getTime() + 86400000) }, status: 'completed' }, select: sel }),
    prisma.store.findMany({ select: { id: true, name: true, code: true }, orderBy: { code: 'asc' } }),
  ]);
  const rSet = new Set(rDays);
  const afterR = after.filter((s) => rSet.has(ymdOf(new Date(s.createdAt).getTime())));
  const lojas = stores.map((st) => {
    const b = base.filter((s) => s.storeId === st.id), a = afterR.filter((s) => s.storeId === st.id);
    if (!b.length && !a.length) return null;
    const mb = metrics(b), ma = metrics(a);
    return { loja: st.name, antes: { ...mb, valorPorDia: Math.round(mb.valor / 30 * 100) / 100 }, roleta: { ...ma, valorPorDia: Math.round(ma.valor / rDays.length * 100) / 100 } };
  }).filter(Boolean);
  return { diasComRoleta: rDays.length, base: { de: ymdOf(baseFrom.getTime()), ate: ymdOf(baseTo.getTime() - 1), dias: 30 }, lojas };
}

module.exports = { spinnerName, postRankingIfChanged, rankingText, postResultToGroup, resultText, syncAgenda, ensureSchema, config, slices, getDay, scoreboard, salesInWindow, liveBoard, describe, draw, spin, close, tick,
  comparison, linkFor, sellerFromLink, groupLink, isGroupKey, isPair, ymdOf, MAX_PRIZE_CENTS, DEFAULT_SLICES };
