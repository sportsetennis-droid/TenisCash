// Escola — questionário invertido do vendedor. /api/escola
const express = require('express');
const { authMiddleware, prisma } = require('../middleware');
const escola = require('../services/escolaInvertido');

const router = express.Router();
router.use(authMiddleware);
router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

// Quem conduz e vê o painel: só o dono (admin). Gerente não entra: a resposta sincera não pode virar avaliação.
const isOwner = (req) => ['admin', 'superadmin'].includes(req.userRole);
const isSeller = (req) => ['seller', 'manager'].includes(req.userRole);
const SELLER_ROLES = ['seller', 'manager', 'admin', 'superadmin'];

function fail(res, err, where) {
  if (err && err.expose) return res.status(400).json({ error: err.message });
  console.error('[escola' + (where ? '/' + where : '') + ']', err);
  res.status(500).json({ error: 'Não foi possível concluir. Tente de novo.' });
}
// De quem é a tela: o vendedor logado, ou o vendedor que o dono escolheu.
async function sellerOf(req, res) {
  const asked = String(req.query.seller || (req.body && req.body.sellerId) || '').trim();
  if (!isOwner(req) && !isSeller(req)) { res.status(403).json({ error: 'A Escola é da conta do vendedor.' }); return null; }
  if (!isOwner(req) && asked && asked !== req.userId) { res.status(403).json({ error: 'Esta conta só abre a própria Escola. Para abrir a de outro vendedor, entre com a conta do dono.' }); return null; }
  const sid = isOwner(req) ? asked : req.userId;
  if (!sid) return { pick: true };
  const u = await prisma.user.findUnique({ where: { id: sid }, select: { id: true, name: true, role: true } });
  if (!u || !SELLER_ROLES.includes(u.role)) { res.status(404).json({ error: 'Vendedor não encontrado.' }); return null; }
  return u;
}
async function roundOf(req, res) {
  const r = await escola.getRound(prisma, req.params.id);
  if (!r || (!isOwner(req) && r.sellerId !== req.userId)) { res.status(404).json({ error: 'Rodada não encontrada.' }); return null; }
  return r;
}

router.get('/me', async (req, res) => {
  try {
    const u = await sellerOf(req, res); if (!u) return;
    const me = { id: req.userId, owner: isOwner(req) };
    if (u.pick) {
      const sellers = await prisma.user.findMany({ where: { role: 'seller', active: true }, select: { id: true, name: true, store: { select: { name: true } } }, orderBy: { name: 'asc' } });
      return res.json({ me, pick: sellers.map((s) => ({ id: s.id, name: s.name, store: s.store ? s.store.name : null })) });
    }
    res.json({ me, seller: { id: u.id, name: u.name }, ...(await escola.state(prisma, u.id)) });
  } catch (err) { fail(res, err, 'me'); }
});
router.post('/rodada', async (req, res) => {
  try {
    const u = await sellerOf(req, res); if (!u) return;
    if (u.pick) return res.status(400).json({ error: 'Escolha o vendedor.' });
    const r = await escola.startRound(prisma, { sellerId: u.id, startedById: req.userId, force: isOwner(req) && req.body.force === true });
    res.json({ ok: true, id: r.id });
  } catch (err) { fail(res, err, 'rodada'); }
});
router.patch('/rodada/:id/marcas', async (req, res) => {
  try { const r = await roundOf(req, res); if (!r) return; await escola.saveMarks(prisma, r.id, { marks: req.body.marks, extra: req.body.extra }); res.json({ ok: true }); }
  catch (err) { fail(res, err, 'marcas'); }
});
router.post('/rodada/:id/concluir', async (req, res) => {
  try { const r = await roundOf(req, res); if (!r) return; await escola.finishMarks(prisma, r.id); res.json({ ok: true }); }
  catch (err) { fail(res, err, 'concluir'); }
});
router.post('/rodada/:id/voltar', async (req, res) => {
  try { const r = await roundOf(req, res); if (!r) return; await escola.reopenMarks(prisma, r.id); res.json({ ok: true }); }
  catch (err) { fail(res, err, 'voltar'); }
});
router.post('/rodada/:id/compromisso', async (req, res) => {
  try {
    const r = await roundOf(req, res); if (!r) return;
    await escola.commit(prisma, r.id, { itemN: req.body.itemN, commitment: req.body.commitment, metricLabel: req.body.metricLabel, metricType: req.body.metricType, closedById: req.userId });
    res.json({ ok: true });
  } catch (err) { fail(res, err, 'compromisso'); }
});
router.post('/rodada/:id/registro', async (req, res) => {
  try { const r = await roundOf(req, res); if (!r) return; res.json({ ok: true, ...(await escola.logDay(prisma, r.id, { value: req.body.value, day: req.body.day })) }); }
  catch (err) { fail(res, err, 'registro'); }
});

// Rodada aberta por engano: quem é dono dela (ou o dono) descarta enquanto não virou compromisso.
router.delete('/rodada/:id', async (req, res) => {
  try { const r = await roundOf(req, res); if (!r) return; await escola.discardRound(prisma, r.id); res.json({ ok: true }); }
  catch (err) { fail(res, err, 'descartar'); }
});

const admin = express.Router();
admin.use((req, res, next) => (isOwner(req) ? next() : res.status(403).json({ error: 'Acesso restrito ao dono.' })));
admin.get('/painel', async (_req, res) => {
  try { res.json(await escola.panel(prisma)); } catch (err) { fail(res, err, 'painel'); }
});
admin.get('/questionario', async (_req, res) => {
  try { const q = await escola.activeQuestionario(prisma); res.json(q ? { version: q.version, content: q.content } : { version: null, content: null }); }
  catch (err) { fail(res, err, 'questionario'); }
});
admin.put('/questionario', async (req, res) => {
  try { res.json({ ok: true, ...(await escola.saveQuestionario(prisma, req.body.content, req.userId)) }); } catch (err) { fail(res, err, 'questionario'); }
});
admin.post('/rodada/:id/fechar', async (req, res) => {
  try { await escola.closeRound(prisma, req.params.id, { closedById: req.userId }); res.json({ ok: true }); } catch (err) { fail(res, err, 'fechar'); }
});
admin.delete('/rodada/:id', async (req, res) => {
  try {
    const r = await escola.getRound(prisma, req.params.id);
    if (!r) return res.status(404).json({ error: 'Rodada não encontrada.' });
    // Rodada na própria conta de quem está logado é teste: pode apagar inteira. A de vendedor, só antes de virar compromisso.
    if (r.sellerId === req.userId) await escola.eraseRound(prisma, r.id); else await escola.discardRound(prisma, r.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err, 'apagar'); }
});
router.use('/admin', admin);

module.exports = router;
