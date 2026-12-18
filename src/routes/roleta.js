// /api/roleta — Roleta do dia (dono 17/12/2026), uma só para todas as lojas.
// Vendedor: link pessoal assinado (?k=, pelo WhatsApp) OU login do app. Painel do Douglas: admin.
const express = require('express');
const { authMiddleware, prisma } = require('../middleware');
const roleta = require('../services/roleta');

const router = express.Router();
const ADMIN = ['admin', 'superadmin'];

async function identify(req, res, next) {
  const g = req.query.g || req.get('x-roleta-group');
  // Login do vendedor vale mais que o link do grupo (o giro valendo precisa do login, dono 18/12/2026).
  // Login vencido + link do grupo → entra só para olhar.
  if (/^Bearer\s+\S/i.test(req.get('authorization') || '')) {
    const fail = (code) => ({ json: (body) => {
      if (g && roleta.isGroupKey(g)) { req.group = true; req.loginVencido = true; return next(); }
      return res.status(code).json(body);
    } });
    return authMiddleware(req, { status: fail, set: () => {} }, next);
  }
  if (g) {
    if (!roleta.isGroupKey(g)) return res.status(401).json({ error: 'Link da roleta inválido.' });
    req.group = true; return next();
  }
  const k = req.query.k || req.get('x-roleta-key');
  if (k) {
    const id = roleta.sellerFromLink(k);
    if (!id) return res.status(401).json({ error: 'Este link venceu. Entre pelo app TenisCash.' });
    req.userId = id; req.viaLink = true; return next();
  }
  return authMiddleware(req, res, next);
}
router.use(identify);

async function me(req) {
  if (req.group) return null;
  const u = await prisma.user.findUnique({ where: { id: req.userId }, select: { id: true, name: true, role: true, active: true } });
  return u && u.active ? u : null;
}
const isAdmin = (u) => u && ADMIN.includes(u.role);
const staff = (u) => u && (['seller', 'store', 'manager'].includes(u.role) || isAdmin(u));

// Dia de hoje: desafio, prêmio, placar de todas as lojas e quanto falta para passar o primeiro.
router.get('/hoje', async (req, res) => {
  try {
    const u = await me(req);
    if (!req.group && !staff(u)) return res.status(403).json({ error: 'A roleta é da equipe de vendas.' });
    const uid = u ? u.id : null;
    const cfg = await roleta.config(prisma);
    const today = roleta.ymdOf(Date.now());
    const day = await roleta.getDay(prisma, today);
    const amb = day && day.ambassadorId ? await prisma.user.findUnique({ where: { id: day.ambassadorId }, select: { name: true, store: { select: { name: true } } } }) : null;
    const board = day && day.spunAt ? await roleta.liveBoard(prisma, day) : [];
    const mine = uid ? board.find((r) => r.sellerId === uid) || null : null;
    const leader = board[0] || null;
    let falta = null;
    if (uid && day && day.spunAt && leader && leader.sellerId !== uid) {
      const myValue = mine ? mine.value : 0;
      const gap = Math.round((leader.value - myValue) * 100) / 100;
      // passar = superar (empate perde para quem vendeu antes)
      falta = day.sliceKey === 'valor' ? { valor: Math.round((gap + 0.01) * 100) / 100, texto: `Venda única acima de ${roleta.describe('valor', leader.value).replace(' numa venda', '')} para passar o 1º` }
        : { valor: gap + 1, texto: day.sliceKey === 'meias' ? `Mais ${gap + 1} meia(s) para passar o 1º` : `Uma venda com ${leader.value + 1} ${day.sliceKey === 'pares' ? 'pares' : 'peças'} para passar o 1º` };
    }
    let winner = null;
    if (day && day.closedAt && day.winnerSellerId) {
      const w = await prisma.user.findUnique({ where: { id: day.winnerSellerId }, select: { name: true } });
      const st = day.winnerStoreId ? await prisma.store.findUnique({ where: { id: day.winnerStoreId }, select: { name: true } }) : null;
      winner = { name: w && w.name, store: st && st.name, label: roleta.describe(day.sliceKey, day.winnerValue) };
    }
    res.json({
      ativo: !!cfg.ativo, today, cutoff: cfg.cutoff, autoSpinAt: cfg.autoSpinAt,
      fatias: (await roleta.slices(prisma)).map((s) => ({ key: s.key, challenge: s.challenge, prize: s.prize })),
      dia: day ? { status: day.status, sliceKey: day.sliceKey, challenge: day.challenge, prize: day.prize, spunAt: day.spunAt, spunBy: day.spunBy,
        cutoffAt: day.cutoffAt, closedAt: day.closedAt, embaixador: amb ? { name: amb.name, store: amb.store && amb.store.name } : null } : null,
      // Gira valendo uma vez por dia, só com o login do vendedor (dono 18/12/2026: "O giro precisa ficar identificado pelo login do vendedor").
      podeGirar: !req.group && staff(u) && !!cfg.ativo && (!day || day.status === 'sorteado') && Date.now() < new Date(`${today}T${cfg.cutoff || '22:00'}:00-03:00`).getTime(),
      precisaLogin: !!req.group && !!cfg.ativo && (!day || day.status === 'sorteado'),
      loginVencido: !!req.loginVencido,
      girouNome: day && day.spunAt ? await roleta.spinnerName(prisma, day) : null,
      souEmbaixador: !!(uid && day && day.ambassadorId === uid),
      eu: u ? { id: u.id, name: u.name, posicao: mine ? mine.position : null, label: mine ? mine.label : null } : null,
      falta, vencedor: winner,
      placar: board.map((r) => ({ position: r.position, name: r.name, store: r.store, value: r.value, label: r.label, voce: !!uid && r.sellerId === uid, at: r.at })),
    });
  } catch (err) { console.error('[roleta/hoje]', err); res.status(500).json({ error: 'Não foi possível carregar a roleta.' }); }
});

router.post('/girar', async (req, res) => {
  try {
    if (req.group || req.viaLink) return res.status(401).json({ error: 'Para girar valendo, entre com o seu login de vendedor.', precisaLogin: true });
    const u = await me(req);
    if (!staff(u)) return res.status(403).json({ error: 'A roleta é da equipe de vendas.' });
    const cfg = await roleta.config(prisma);
    if (!cfg.ativo) return res.status(409).json({ error: 'A roleta está desligada.' });
    const today = roleta.ymdOf(Date.now());
    if (Date.now() >= new Date(`${today}T${cfg.cutoff || '22:00'}:00-03:00`).getTime()) return res.status(409).json({ error: 'O dia da roleta já fechou.' });
    let day = await roleta.getDay(prisma, today);
    if (!day) { await roleta.draw(prisma, today, { notify: false }); day = await roleta.getDay(prisma, today); }
    if (!day || day.status !== 'sorteado') return res.status(409).json({ error: 'A roleta de hoje já foi girada valendo. Gire por diversão.' });
    const by = day.ambassadorId === u.id ? 'embaixador' : (isAdmin(u) ? 'admin' : 'vendedor');
    const r = await roleta.spin(prisma, today, { by, byUserId: u.id, notify: false });
    if (!r.ok) return res.status(409).json({ error: 'A roleta de hoje já foi girada.' });
    roleta.postRankingIfChanged(prisma, today).catch((e) => console.error('[roleta] ranking após giro', e.message)); // desafio no grupo na hora
    res.json({ ok: true, sliceKey: r.day.sliceKey, challenge: r.day.challenge, prize: r.day.prize });
  } catch (err) { console.error('[roleta/girar]', err); res.status(500).json({ error: 'Não foi possível girar.' }); }
});

// Giro por diversão: sorteia uma fatia e não grava nada (dono 17/12/2026: "pode ser virada sem valer, apenas para diversão").
router.post('/girar-diversao', async (req, res) => {
  try {
    const u = await me(req);
    if (!req.group && !staff(u)) return res.status(403).json({ error: 'A roleta é da equipe de vendas.' });
    const list = await roleta.slices(prisma);
    if (!list.length) return res.status(409).json({ error: 'Nenhuma fatia ativa.' });
    const s = list[require('crypto').randomInt(list.length)];
    res.json({ ok: true, diversao: true, sliceKey: s.key, challenge: s.challenge, prize: s.prize });
  } catch (err) { res.status(500).json({ error: 'Não foi possível girar.' }); }
});

// ---------- painel do Douglas ----------
async function adminOnly(req, res, next) {
  if (req.viaLink || req.group) return res.status(403).json({ error: 'Acesso restrito ao administrador.' });
  const u = await me(req);
  if (!isAdmin(u)) return res.status(403).json({ error: 'Acesso restrito ao administrador.' });
  req.admin = u; next();
}

router.get('/admin', adminOnly, async (req, res) => {
  try {
    const month = /^\d{4}-\d{2}$/.test(String(req.query.month || '')) ? String(req.query.month) : roleta.ymdOf(Date.now()).slice(0, 7);
    const cfg = await roleta.config(prisma);
    const fatias = await roleta.slices(prisma, { all: true });
    const days = await prisma.$queryRaw`SELECT * FROM "RouletteDay" WHERE "day" LIKE ${month + '-%'} ORDER BY "day" DESC`;
    const ids = [...new Set(days.flatMap((d) => [d.ambassadorId, d.winnerSellerId, d.deliveredById, d.spunById]).filter(Boolean))];
    const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
    const stores = await prisma.store.findMany({ select: { id: true, name: true } });
    const un = new Map(users.map((x) => [x.id, x.name])), sn = new Map(stores.map((x) => [x.id, x.name]));
    const dias = days.map((d) => ({ day: d.day, status: d.status, embaixador: un.get(d.ambassadorId) || null, giradoPor: d.spunBy, girou: un.get(d.spunById) || null, spunAt: d.spunAt,
      desafio: d.challenge, premio: d.prize, custo: d.costCents == null ? null : d.costCents / 100,
      vencedor: d.winnerSellerId ? { name: un.get(d.winnerSellerId), store: sn.get(d.winnerStoreId) || null, label: roleta.describe(d.sliceKey, d.winnerValue) } : null,
      entregue: d.deliveredAt ? { at: d.deliveredAt, por: un.get(d.deliveredById) || null } : null,
      grupo: (d.notes && d.notes.grupo) || null, fechado: !!d.closedAt,
      ranking: d.notes && (d.notes.rank || d.notes.rankErr) ? { enviados: (d.notes.rank && d.notes.rank.n) || (d.notes.rank ? 1 : 0), ultimo: d.notes.rank ? d.notes.rank.at : null, erro: d.notes.rankErr || null } : null }));
    const comVencedor = dias.filter((d) => d.vencedor);
    const custoMes = Math.round(comVencedor.reduce((s, d) => s + (d.custo || 0), 0) * 100) / 100;
    const semCusto = comVencedor.filter((d) => d.custo == null).length;
    const comparativo = await roleta.comparison(prisma).catch((e) => { console.error('[roleta/comparativo]', e.message); return null; });
    res.json({ month, linkGrupo: roleta.groupLink(), config: cfg, fatias: fatias.map((f) => ({ ...f, custo: f.costCents == null ? null : f.costCents / 100 })), dias, custoMes, premiosSemCusto: semCusto, comparativo });
  } catch (err) { console.error('[roleta/admin]', err); res.status(500).json({ error: 'Não foi possível carregar o painel da roleta.' }); }
});

router.put('/admin/config', adminOnly, async (req, res) => {
  try {
    const hhmm = (v, d) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || '')) ? String(v) : d);
    const cur = await roleta.config(prisma);
    const ativo = typeof req.body.ativo === 'boolean' ? req.body.ativo : cur.ativo;
    const cutoff = hhmm(req.body.cutoff, cur.cutoff), drawAt = hhmm(req.body.drawAt, cur.drawAt), autoSpinAt = hhmm(req.body.autoSpinAt, cur.autoSpinAt);
    await prisma.$executeRaw`UPDATE "RouletteConfig" SET "ativo" = ${ativo}, "cutoff" = ${cutoff}, "drawAt" = ${drawAt}, "autoSpinAt" = ${autoSpinAt}, "updatedAt" = NOW() WHERE "id" = 'main'`;
    res.json({ ok: true, config: await roleta.config(prisma) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/admin/fatias/:key', adminOnly, async (req, res) => {
  try {
    const [cur] = await prisma.$queryRaw`SELECT * FROM "RouletteSlice" WHERE "key" = ${req.params.key}`;
    if (!cur) return res.status(404).json({ error: 'Fatia não encontrada.' });
    const challenge = String(req.body.challenge || cur.challenge).trim().slice(0, 120);
    const prize = String(req.body.prize || cur.prize).trim().slice(0, 80);
    let costCents = cur.costCents;
    if (req.body.custo !== undefined) {
      if (req.body.custo === null || req.body.custo === '') costCents = null;
      else {
        const v = Math.round(Number(String(req.body.custo).replace(',', '.')) * 100);
        if (!Number.isFinite(v) || v < 0) return res.status(400).json({ error: 'Custo inválido.' });
        if (v > roleta.MAX_PRIZE_CENTS) return res.status(400).json({ error: 'O prêmio não pode custar mais de R$ 10,00.' });
        costCents = v;
      }
    }
    const active = typeof req.body.active === 'boolean' ? req.body.active : cur.active;
    await prisma.$executeRaw`UPDATE "RouletteSlice" SET "challenge" = ${challenge}, "prize" = ${prize}, "costCents" = ${costCents}, "active" = ${active}, "updatedAt" = NOW() WHERE "key" = ${req.params.key}`;
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/admin/dias/:day/entregue', adminOnly, async (req, res) => {
  try {
    const undo = req.body && req.body.desfazer === true;
    const n = undo
      ? await prisma.$executeRaw`UPDATE "RouletteDay" SET "deliveredAt" = NULL, "deliveredById" = NULL WHERE "day" = ${req.params.day}`
      : await prisma.$executeRaw`UPDATE "RouletteDay" SET "deliveredAt" = NOW(), "deliveredById" = ${req.admin.id} WHERE "day" = ${req.params.day} AND "winnerSellerId" IS NOT NULL`;
    if (!n) return res.status(409).json({ error: 'Dia sem vencedor.' });
    await roleta.syncAgenda(prisma, req.params.day);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Mandar o ranking de agora no grupo (botão do painel).
router.post('/admin/ranking/agora', adminOnly, async (req, res) => {
  try {
    const r = await roleta.postRankingIfChanged(prisma, roleta.ymdOf(Date.now()), { force: true });
    if (!r.ok) return res.status(409).json({ error: r.error || r.skipped || 'Não foi possível mandar.' });
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Mandar (de novo) o resultado no grupo de WhatsApp.
router.post('/admin/dias/:day/grupo', adminOnly, async (req, res) => {
  try {
    const r = await roleta.postResultToGroup(prisma, req.params.day);
    if (!r.ok) return res.status(409).json({ error: r.error || r.skipped || 'Não foi possível mandar.' });
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Restaurar um giro que foi zerado (dono 18/12/2026: o giro do Pedro foi zerado por engano).
// body { sliceKey, spunAt }: volta o dia para "girado" com esse desafio e essa hora; o ranking conta desde então.
router.post('/admin/dias/:day/restaurar-giro', adminOnly, async (req, res) => {
  try {
    const ymd = String(req.params.day);
    const b = req.body || {};
    const s = (await roleta.slices(prisma, { all: true })).find((f) => f.key === b.sliceKey);
    if (!s) return res.status(400).json({ error: 'Fatia inválida.' });
    const at = new Date(b.spunAt);
    if (isNaN(at) || roleta.ymdOf(at.getTime()) !== ymd || at.getTime() > Date.now()) return res.status(400).json({ error: 'Hora do giro inválida.' });
    const rows = await prisma.$queryRaw`UPDATE "RouletteDay" SET "status" = 'girado', "sliceKey" = ${s.key}, "challenge" = ${s.challenge}, "prize" = ${s.prize},
      "costCents" = ${s.costCents == null ? null : Number(s.costCents)}, "spunAt" = ${at}, "spunBy" = ${String(b.spunBy || 'grupo')}, "spunById" = ${b.spunById ? String(b.spunById) : null},
      "notes" = COALESCE("notes", '{}'::jsonb) - 'rank' - 'rankErr' - 'grupo'
      WHERE "day" = ${ymd} AND "closedAt" IS NULL AND "ambassadorId" IS NOT NULL AND ${at} < "cutoffAt" RETURNING "day"`;
    if (!rows.length) return res.status(409).json({ error: 'Dia sem roleta ou já fechado.' });
    await roleta.syncAgenda(prisma, ymd);
    const rk = await roleta.postRankingIfChanged(prisma, ymd, { force: true }).catch((e) => ({ ok: false, error: e.message }));
    res.json({ ok: true, ranking: rk });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Zerar o giro de um dia (teste do dono): volta para "esperando o giro" com o mesmo embaixador.
router.post('/admin/dias/:day/zerar', adminOnly, async (req, res) => {
  try {
    const n = await prisma.$executeRaw`UPDATE "RouletteDay" SET "status" = 'sorteado', "sliceKey" = NULL, "challenge" = NULL, "prize" = NULL, "costCents" = NULL,
      "spunAt" = NULL, "spunBy" = NULL, "closedAt" = NULL, "winnerSellerId" = NULL, "winnerStoreId" = NULL, "winnerSaleId" = NULL, "winnerValue" = NULL,
      "winnerAt" = NULL, "deliveredAt" = NULL, "deliveredById" = NULL, "spunById" = NULL, "notes" = COALESCE("notes", '{}'::jsonb) - 'grupo' - 'rank' - 'rankErr'
      WHERE "day" = ${req.params.day} AND "ambassadorId" IS NOT NULL`;
    if (!n) return res.status(404).json({ error: 'Dia sem roleta.' });
    await roleta.syncAgenda(prisma, req.params.day); // zerou → sai da agenda
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Placar de teste: calcula qualquer desafio sobre as vendas de um dia, sem gravar nem mandar nada.
router.get('/admin/simular', adminOnly, async (req, res) => {
  try {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.day || '')) ? String(req.query.day) : roleta.ymdOf(Date.now());
    const key = String(req.query.desafio || 'valor');
    const from = new Date(`${day}T${req.query.de || '00:00'}:00-03:00`), to = new Date(`${day}T${req.query.ate || '22:00'}:00-03:00`);
    const board = await roleta.liveBoard(prisma, { spunAt: from, cutoffAt: to, sliceKey: key });
    res.json({ day, desafio: key, placar: board.slice(0, 15) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
