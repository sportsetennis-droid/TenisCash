// Meta do dia no grupo de WhatsApp da equipe + story da loja (dono 18/12/2026).
//
// 1) Bateu a meta do dia → parabéns no grupo, com o nome, e story no Instagram da loja onde vendeu hoje.
// 2) Faltam 2 horas para fechar → incentivo no grupo para quem ainda não bateu.
// 3) Falta 1 hora → agradecimento e força para quem está longe da meta.
//
// Regra de exposição (pesquisa 18/12: o TRT6 condenou empresa por expor no grupo de WhatsApp quem não
// vendeu): no grupo só aparece pelo NOME quem bateu a meta. Quem ainda não bateu nunca é citado nem tem
// número mostrado; as mensagens 2 e 3 falam com "quem ainda está buscando", sem nome.
//
// Meta do dia = sellerPulse.dayGoalFor (meta do mês ÷ dias de trabalho do mês, dono 17/12).
// Fim do expediente = escala do dia; sem escala, a hora em que a pessoa costuma bater a saída;
// sem nada, META_DIA_FECHA (padrão 22:00). Longe da meta = abaixo de META_DIA_LONGE_PCT (padrão 50%).
// Desliga tudo com META_DIA_GRUPO=off; só o story com META_DIA_STORY=off.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const pulse = require('./sellerPulse');
const lojas = require('../config/lojasContato');

const TZ_OFFSET_MS = 3 * 3600 * 1000;
const LONGE_PCT = Number(process.env.META_DIA_LONGE_PCT || 50);
const FECHA_PADRAO = String(process.env.META_DIA_FECHA || '22:00');

function on() { return String(process.env.META_DIA_GRUPO || '').toLowerCase() !== 'off'; }
function storyOn() { return String(process.env.META_DIA_STORY || '').toLowerCase() !== 'off'; }
function localYmd(ms) { return new Date(ms - TZ_OFFSET_MS).toISOString().slice(0, 10); }
function nowMinutes(ms) { const t = new Date(ms - TZ_OFFSET_MS); return t.getUTCHours() * 60 + t.getUTCMinutes(); }
function minutes(hhmm) { const [h, m] = String(hhmm || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; }
function hhmm(min) { return String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0'); }
function horaFala(min) { const h = Math.floor(min / 60), m = min % 60; return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`; }
function firstName(name) {
  const w = String(name || '').trim().split(/\s+/)[0] || '';
  return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
}
function dayStart(ymd) { return new Date(ymd + 'T03:00:00.000Z'); }

let ready = null;
function ensureSchema(prisma) {
  if (!ready) {
    ready = prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "MetaDiaEnvio" (
      "day" TEXT NOT NULL, "kind" TEXT NOT NULL, "key" TEXT NOT NULL,
      "ok" BOOLEAN, "error" TEXT, "message" TEXT, "info" JSONB,
      "sentAt" TIMESTAMP(3) NOT NULL DEFAULT NOW(),
      PRIMARY KEY ("day","kind","key"))`)
      .then(() => prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "MetaDiaConfig" ("id" TEXT PRIMARY KEY, "ativo" BOOLEAN NOT NULL DEFAULT false, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT NOW())`))
      .catch((e) => { ready = null; throw e; });
  }
  return ready;
}

// ---------------- frases (rodízio por dia; nenhuma copia a fala do dono) ----------------
const PARABENS = [
  'Atendimento de primeira virou resultado. Parabéns! 🧡',
  'Meta batida com a loja ainda aberta. Daqui pra frente, cada venda é a mais. 🧡',
  'Ofereceu, ofereceu de novo, e chegou. Parabéns pela entrega! 🧡',
  'Exemplo pro time hoje. Parabéns! 🧡',
  'Meta do dia feita. O resto do dia é bônus. 🔥',
  'Cliente bem atendido, meta no bolso. Que dia! 🧡',
  'É assim que se faz. Parabéns pelo dia! 🏆',
];
const DUAS_HORAS = [
  'Duas horas ainda rendem muita venda. Quem está perto, é agora: o próximo cliente pode ser o que fecha a meta. 💪',
  'Reta final! Oferece de novo, mostra mais uma opção, convida pra experimentar. Muita meta se bate no último atendimento. 🔥',
  'Ainda dá tempo. Quem mais oferece, mais vende: cada pessoa que passar na porta, convida pra entrar. 🧡',
  'Duas horas. Cada cliente que entrar merece o melhor atendimento do dia, e pode ser o que faltava. Bora! 💪',
  'Agora é foco total. Um par a mais, uma meia junto, um convite pra experimentar. Somando, a meta chega. 🔥',
];
const UMA_HORA = [
  'A quem ainda não chegou na meta hoje: obrigado pela garra em cada atendimento. Meta se constrói dia após dia, e quem não larga o último cliente alcança. Força! 🧡',
  'Obrigado a cada um que está dando o melhor hoje, mesmo num dia mais difícil. Quem continua oferecendo, o resultado aparece. Segue firme! 🧡',
  'Obrigado pela dedicação de hoje. Dia difícil também ensina, e amanhã a meta recomeça do zero. Até o último cliente, com a mesma vontade do primeiro. 💪',
  'Valeu por não baixar a cabeça. O cliente que entrar agora merece o mesmo atendimento do primeiro, e é assim que se chega lá. Força! 🧡',
  'Obrigado pelo esforço de hoje. Ninguém bate meta todo dia, mas quem insiste bate mais. Bora até o fim! 💪',
];
function pick(list, ymd, salt = '') {
  let h = 0; const k = ymd + ':' + salt;
  for (let i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) >>> 0;
  return list[h % list.length];
}

// ---------------- quem está trabalhando hoje e quanto vendeu ----------------
async function lojaDoDia(prisma, sellerId, salesByStore, userStoreId, ymd) {
  let best = null;
  for (const [sid, v] of Object.entries(salesByStore || {})) if (!best || v > best[1]) best = [sid, v];
  let storeId = best ? best[0] : null;
  if (!storeId) {
    const c = await prisma.clockIn.findFirst({ where: { userId: sellerId, type: 'entry', timestamp: { gte: dayStart(ymd) } }, orderBy: { timestamp: 'desc' }, select: { storeId: true } });
    storeId = c ? c.storeId : userStoreId;
  }
  if (!storeId) return null;
  return prisma.store.findUnique({ where: { id: storeId }, select: { id: true, code: true, name: true } });
}

// Hora em que a pessoa costuma bater a saída neste dia da semana (últimas 4 semanas, mínimo 2 dias).
async function typicalEnd(prisma, sellerId, ymd, nowMs) {
  const since = new Date(nowMs - 28 * 86400000);
  const rows = await prisma.clockIn.findMany({ where: { userId: sellerId, type: 'exit', timestamp: { gte: since, lt: dayStart(ymd) } }, select: { timestamp: true } });
  const wd = new Date(ymd + 'T12:00:00Z').getUTCDay();
  const lastByDay = new Map();
  for (const r of rows) {
    const t = new Date(r.timestamp.getTime() - TZ_OFFSET_MS), d = t.toISOString().slice(0, 10);
    if (new Date(d + 'T12:00:00Z').getUTCDay() !== wd) continue;
    const m = t.getUTCHours() * 60 + t.getUTCMinutes();
    if (!lastByDay.has(d) || m > lastByDay.get(d)) lastByDay.set(d, m);
  }
  const mins = [...lastByDay.values()].sort((a, b) => a - b);
  if (mins.length < 2) return null;
  return Math.round(mins[Math.floor(mins.length / 2)] / 15) * 15;
}

async function painel(prisma, { nowMs = Date.now() } = {}) {
  const ymd = localYmd(nowMs);
  const start = dayStart(ymd);
  const since = new Date(nowMs - 21 * 86400000);
  const [sellers, titles, salesToday, clockToday, recentClock, recentSale] = await Promise.all([
    prisma.user.findMany({ where: { role: 'seller', active: true }, select: { id: true, name: true, storeId: true } }),
    require('./jobTitle').all(prisma).catch(() => ({})),
    prisma.sale.findMany({ where: { createdAt: { gte: start }, status: { not: 'canceled' } }, select: { sellerId: true, storeId: true, totalAmount: true } }),
    prisma.clockIn.findMany({ where: { timestamp: { gte: start } }, select: { userId: true, type: true } }),
    prisma.clockIn.findMany({ where: { timestamp: { gte: since } }, distinct: ['userId'], select: { userId: true } }),
    prisma.sale.findMany({ where: { createdAt: { gte: since } }, distinct: ['sellerId'], select: { sellerId: true } }),
  ]);
  const working = new Set([...recentClock.map((r) => r.userId), ...recentSale.map((r) => r.sellerId)]);
  const agg = new Map();
  for (const s of salesToday) {
    const a = agg.get(s.sellerId) || { total: 0, count: 0, byStore: {} };
    a.total += Number(s.totalAmount) || 0; a.count++;
    if (s.storeId) a.byStore[s.storeId] = (a.byStore[s.storeId] || 0) + (Number(s.totalAmount) || 0);
    agg.set(s.sellerId, a);
  }
  const clocked = new Set(clockToday.filter((c) => c.type === 'entry').map((c) => c.userId));
  const out = [];
  for (const sl of sellers) {
    if (!working.has(sl.id) || (titles[sl.id] && titles[sl.id] !== 'VENDEDOR')) continue;
    const a = agg.get(sl.id) || { total: 0, count: 0, byStore: {} };
    const [shift] = await pulse.shiftsBetween(prisma, sl.id, ymd, ymd).catch(() => [null]);
    if (shift && shift.off && !a.count) continue; // de folga/férias e sem venda
    const hasShift = !!(shift && shift.start);
    if (!hasShift && !clocked.has(sl.id) && !a.count) continue; // não está trabalhando hoje
    let end = hasShift ? minutes(shift.end) : null, endSource = end != null ? 'escala' : null;
    if (end == null) { end = await typicalEnd(prisma, sl.id, ymd, nowMs).catch(() => null); if (end != null) endSource = 'saida-habitual'; }
    if (end == null) { end = minutes(FECHA_PADRAO); endSource = 'padrao'; }
    const goal = await pulse.dayGoalFor(prisma, sl.id, ymd.slice(0, 7));
    const store = await lojaDoDia(prisma, sl.id, a.byStore, sl.storeId, ymd);
    out.push({
      sellerId: sl.id, name: sl.name, first: firstName(sl.name), store,
      total: Math.round(a.total * 100) / 100, count: a.count, goal: goal.amount,
      pct: goal.amount > 0 ? Math.round((a.total / goal.amount) * 100) : 0,
      hit: goal.amount > 0 && a.total >= goal.amount, end, endText: hhmm(end), endSource,
    });
  }
  return { day: ymd, now: hhmm(nowMinutes(nowMs)), sellers: out };
}

// ---------------- story da loja ----------------
let satoriFn = null;
async function getSatori() { if (!satoriFn) { const m = await import('satori'); satoriFn = m.default || m; } return satoriFn; }
let FONTS = null;
function fonts() {
  if (FONTS) return FONTS;
  const f = (file) => fs.readFileSync(path.join(__dirname, '../assets/fonts', file));
  FONTS = [
    { name: 'Barlow', data: f('BarlowCondensed-SemiBold.ttf'), weight: 600, style: 'normal' },
    { name: 'Barlow', data: f('BarlowCondensed-Bold.ttf'), weight: 700, style: 'normal' },
    { name: 'Barlow', data: f('BarlowCondensed-BlackItalic.ttf'), weight: 900, style: 'italic' },
  ];
  return FONTS;
}
// Fotos reais de cada loja (quadros dos vídeos que a própria loja postou, sem rosto): uma pasta por loja.
// Dono 19/12: "não quero que seja a mesma, eu quero que mude" — cada story usa a foto da loja que está há
// mais tempo sem sair (nunca a última usada).
const STORY_DIR = path.join(__dirname, '../assets/meta-story');
function photosFor(code) {
  const d = path.join(STORY_DIR, code);
  return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => /\.jpe?g$/i.test(f)).sort() : [];
}
function bgFor(code, foto) {
  const list = photosFor(code);
  const f = foto && list.includes(foto) ? foto : list[0];
  if (!f) { // loja ainda sem pasta: a foto única antiga
    const one = path.join(STORY_DIR, `${code}.jpg`);
    return fs.existsSync(one) ? 'data:image/jpeg;base64,' + fs.readFileSync(one).toString('base64') : null;
  }
  return 'data:image/jpeg;base64,' + fs.readFileSync(path.join(STORY_DIR, code, f)).toString('base64');
}
async function nextPhoto(prisma, code) {
  const list = photosFor(code);
  if (!list.length) return null;
  const rows = await prisma.$queryRaw`SELECT "info"->'story'->>'foto' AS foto, MAX("sentAt") AS at FROM "MetaDiaEnvio"
    WHERE "kind" = 'parabens' AND "info"->>'store' = ${code} AND "info"->'story'->>'foto' IS NOT NULL GROUP BY 1`.catch(() => []);
  const last = new Map(rows.map((r) => [r.foto, new Date(r.at).getTime()]));
  return list.slice().sort((a, b) => (last.get(a) || 0) - (last.get(b) || 0))[0]; // nunca usada (0) primeiro; depois a mais antiga
}
const h = (type, style, children) => ({ type, props: { style, children } });

// Selo "META DO DIA BATIDA" (dono 18/12: "vc informa meta do dia batida"). Linguagem de lançamento (o vendedor é o nosso lançamento do dia): foto real da loja dele inteira,
// nome grande embaixo, "atendendo até as 22h". Sem valor de venda (número interno).
// A parte de cima fica livre: é onde aparece a fachada/letreiro da loja.
async function renderStory({ first, storeCode, storeTitle, count, endMin, foto }) {
  const bg = bgFor(storeCode, foto);
  if (!bg) throw new Error('sem foto da loja ' + storeCode);
  const size = first.length <= 6 ? 230 : first.length <= 9 ? 180 : 140;
  const tree = h('div', { width: 1080, height: 1920, display: 'flex', position: 'relative', fontFamily: 'Barlow' }, [
    { type: 'img', props: { src: bg, width: 1080, height: 1920, style: { position: 'absolute', top: 0, left: 0, width: 1080, height: 1920 } } },
    h('div', { position: 'absolute', left: 0, top: 860, width: 1080, height: 1060, display: 'flex', backgroundImage: 'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.72) 38%, rgba(0,0,0,0.9) 100%)' }, []),
    h('div', { position: 'absolute', left: 80, right: 80, bottom: 300, display: 'flex', flexDirection: 'column' }, [
      h('div', { display: 'flex', alignSelf: 'flex-start', background: '#E5571E', color: '#fff', fontSize: 44, fontWeight: 700, letterSpacing: 3, padding: '10px 24px' }, 'META DO DIA BATIDA'),
      h('div', { display: 'flex', color: '#fff', fontSize: size, fontWeight: 900, fontStyle: 'italic', lineHeight: 1, marginTop: 24, textTransform: 'uppercase' }, first),
      ...(count >= 3 ? [h('div', { display: 'flex', color: '#fff', fontSize: 64, fontWeight: 700, marginTop: 18 }, `${count} clientes atendidos hoje.`)] : []),
      h('div', { display: 'flex', color: '#F2F2F2', fontSize: 50, fontWeight: 600, marginTop: 26, lineHeight: 1.2 }, `Atendendo na ${storeTitle} até as ${horaFala(endMin)}.`),
    ]),
  ]);
  const satori = await getSatori();
  const svg = await satori(tree, { width: 1080, height: 1920, fonts: fonts() });
  const { Resvg } = require('@resvg/resvg-js');
  const png = new Resvg(svg, { fitTo: { mode: 'original' }, font: { loadSystemFonts: false } }).render().asPng();
  return require('sharp')(png).jpeg({ quality: 88 }).toBuffer();
}

// Imagens servidas em público só o tempo da Meta baixar (6h).
const images = new Map();
function keep(buf) {
  const now = Date.now();
  for (const [k, v] of images) if (now - v.at > 6 * 3600 * 1000) images.delete(k);
  const id = crypto.randomBytes(12).toString('hex');
  images.set(id, { buf, at: now });
  return id;
}
function image(id) { const it = images.get(String(id).replace(/\.jpe?g$/i, '')); return it ? it.buf : null; }
function baseUrl() { return String(process.env.META_DIA_BASE_URL || process.env.ROLETA_BASE_URL || 'https://teniscash.com.br').replace(/\/+$/, ''); }

async function postStory(prisma, s) {
  const loja = s.store && lojas.LOJAS.find((l) => l.code === s.store.code);
  if (!loja || !loja.instagram) return { skipped: 'loja sem Instagram' };
  const foto = await nextPhoto(prisma, loja.code);
  const buf = await renderStory({ first: s.first, storeCode: loja.code, storeTitle: loja.titulo, count: s.count, endMin: s.end, foto });
  const url = `${baseUrl()}/api/meta-dia/img/${keep(buf)}.jpg`;
  const acc = await require('../routes/igPublish').resolveAccount(loja.instagram);
  const ig = require('./instagramPublisher');
  const r = await ig.publishStory({ imageUrl: url, igUserId: acc.id });
  try {
    await require('./criacao').anotarPost(prisma, null, { conta: acc.username || loja.instagram, formato: 'story', mediaId: r && r.mediaId, link: null, legenda: null, colaboradoras: [] }, { id: null });
  } catch (e) { console.error('[metaDia] registro do story:', e.message); }
  return { ok: true, account: loja.instagram, mediaId: r && r.mediaId, foto };
}

// ---------------- envio ----------------
function groupJid() { return String(process.env.EVOLUTION_GRUPO_METAS || require('./agendaDaily').groupJid()).trim(); }
async function sendGroup(text) {
  const { sendEvolutionRaw } = require('../whatsapp');
  return sendEvolutionRaw(groupJid(), text).catch((e) => ({ ok: false, error: e.message }));
}
async function claim(prisma, day, kind, key) {
  return prisma.$executeRaw`INSERT INTO "MetaDiaEnvio" ("day","kind","key") VALUES (${day}, ${kind}, ${key}) ON CONFLICT DO NOTHING`;
}
async function mark(prisma, day, kind, key, r, message, info) {
  await prisma.$executeRaw`UPDATE "MetaDiaEnvio" SET "ok" = ${!!(r && r.ok)}, "error" = ${r && r.ok ? null : String((r && (r.error || r.skipped)) || 'falhou')},
    "message" = ${message || null}, "info" = ${info ? JSON.stringify(info) : null}::jsonb, "sentAt" = NOW()
    WHERE "day" = ${day} AND "kind" = ${kind} AND "key" = ${key}`;
}

function textoParabens(s, ymd, story) {
  const loja = s.store ? (lojas.LOJAS.find((l) => l.code === s.store.code) || {}).titulo || s.store.name : null;
  return `🏆 *${s.first} bateu a meta do dia!*${loja ? `\n📍 ${loja}` : ''}\n\n${pick(PARABENS, ymd, s.sellerId)}`
    + (story ? `\n\n📲 Já está no story da @${story}.` : '');
}
function lojasTexto(list) {
  const names = [...new Set(list.map((s) => s.store && ((lojas.LOJAS.find((l) => l.code === s.store.code) || {}).nome || s.store.name)).filter(Boolean))];
  return names.length ? ` (${names.join(', ')})` : '';
}
function textoDuasHoras(batch, hitters, ymd, end) {
  const L = [`⏰ *Faltam 2 horas para fechar${lojasTexto(batch)}.*`];
  if (hitters.length) L.push(`\n🏆 Já bateram a meta hoje: ${hitters.map((s) => '*' + s.first + '*').join(', ')}.`);
  L.push('\n' + pick(DUAS_HORAS, ymd, 'd' + end));
  return L.join('\n');
}
function textoUmaHora(batch, ymd, end) {
  return `🧡 *Última hora${lojasTexto(batch)}.*\n\n${pick(UMA_HORA, ymd, 'u' + end)}`;
}

// Liga/desliga pelo painel (começa desligado até conferir os números reais).
async function ativo(prisma) {
  await ensureSchema(prisma);
  const [r] = await prisma.$queryRaw`SELECT "ativo" FROM "MetaDiaConfig" WHERE "id" = 'main'`;
  return !!(r && r.ativo);
}
async function setAtivo(prisma, v) {
  await ensureSchema(prisma);
  await prisma.$executeRaw`INSERT INTO "MetaDiaConfig" ("id","ativo","updatedAt") VALUES ('main', ${!!v}, NOW())
    ON CONFLICT ("id") DO UPDATE SET "ativo" = EXCLUDED."ativo", "updatedAt" = NOW()`;
  return !!v;
}

// Passo a cada 5 min. Idempotente: cada envio é reservado na tabela antes de sair.
async function tick(prisma, { nowMs = Date.now(), send = sendGroup, story = postStory } = {}) {
  if (!on()) return { skipped: 'META_DIA_GRUPO=off' };
  if (!(await ativo(prisma))) return { skipped: 'desligado no painel' };
  const { day, sellers } = await painel(prisma, { nowMs });
  const nowMin = nowMinutes(nowMs);
  const out = { day, parabens: 0, duasHoras: 0, umaHora: 0, stories: 0, erros: 0 };

  // 1) parabéns + story. O story diz "atendendo até as Xh": só sai se o expediente ainda não acabou.
  for (const s of sellers.filter((x) => x.hit)) {
    if (!(await claim(prisma, day, 'parabens', s.sellerId))) continue;
    let st = null;
    if (storyOn() && nowMin < s.end) {
      st = await story(prisma, s).catch((e) => ({ ok: false, error: e.message }));
      if (st && st.ok) out.stories++; else if (st && st.error) console.error('[metaDia] story', s.first, st.error);
    }
    const msg = textoParabens(s, day, st && st.ok ? st.account : null);
    const r = await send(msg);
    await mark(prisma, day, 'parabens', s.sellerId, r, msg, { total: s.total, goal: s.goal, store: s.store && s.store.code, story: st });
    if (r && r.ok) out.parabens++; else out.erros++;
  }

  // 2) e 3) agrupado por hora de fechamento: quem fecha no mesmo horário recebe uma mensagem só.
  // Janela de 10 min: passou dela (servidor fora, ligado no meio do dia), não manda "faltam 2 horas" atrasado.
  const byEnd = new Map();
  for (const s of sellers) { const l = byEnd.get(s.end) || []; l.push(s); byEnd.set(s.end, l); }
  for (const [end, batch] of byEnd) {
    const pending = batch.filter((s) => !s.hit);
    if (!pending.length) continue;
    if (nowMin >= end - 120 && nowMin < end - 110 && (await claim(prisma, day, 'duas-horas', String(end)))) {
      const hitters = sellers.filter((s) => s.hit && batch.some((b) => b.store && s.store && b.store.id === s.store.id));
      const msg = textoDuasHoras(batch, hitters, day, end);
      const r = await send(msg);
      await mark(prisma, day, 'duas-horas', String(end), r, msg, { pendentes: pending.length });
      if (r && r.ok) out.duasHoras++; else out.erros++;
    }
    const longe = pending.filter((s) => s.pct < LONGE_PCT);
    if (longe.length && nowMin >= end - 60 && nowMin < end - 50 && (await claim(prisma, day, 'uma-hora', String(end)))) {
      const msg = textoUmaHora(batch, day, end);
      const r = await send(msg);
      await mark(prisma, day, 'uma-hora', String(end), r, msg, { longe: longe.length });
      if (r && r.ok) out.umaHora++; else out.erros++;
    }
  }
  return out;
}

async function envios(prisma, day) {
  await ensureSchema(prisma);
  return prisma.$queryRaw`SELECT "kind","key","ok","error","message","info","sentAt" FROM "MetaDiaEnvio" WHERE "day" = ${day} ORDER BY "sentAt"`;
}

module.exports = { nextPhoto, photosFor, ativo, setAtivo, ensureSchema, painel, tick, renderStory, image, envios, textoParabens, textoDuasHoras, textoUmaHora, PARABENS, DUAS_HORAS, UMA_HORA, postStory };
