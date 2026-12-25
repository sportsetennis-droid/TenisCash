// /api/premissa — Premissa da empresa bilionária (seção 13). Só o dono (superadmin).
// Mede; não muda vendas. Entradas manuais guardam quem alterou e quando.
const express = require('express');
const { authMiddleware, prisma } = require('../middleware');
const premissa = require('../services/premissa');

const router = express.Router();
router.use(authMiddleware);
router.use(async (req, res, next) => {
  try {
    const u = req.userId ? await prisma.user.findUnique({ where: { id: req.userId }, select: { name: true, role: true, active: true } }) : null;
    if (!u || !u.active || u.role !== 'superadmin') return res.status(403).json({ error: 'Painel só do dono.' });
    req.actor = u.name || 'dono';
    res.set('Cache-Control', 'no-store');
    next();
  } catch (e) { res.status(500).json({ error: e.message }); }
});

const wrap = (fn) => async (req, res) => {
  try { res.json(await fn(req)); } catch (e) { console.error('[premissa]', e.message); res.status(/inválid|obrigatóri|formato/.test(e.message) ? 400 : 500).json({ error: e.message }); }
};

router.get('/', wrap(() => premissa.panel(prisma)));
router.get('/sem-dono', wrap(() => premissa.semDono(prisma)));
router.get('/relatorio', wrap(() => premissa.relatorio(prisma)));
router.post('/recalcular', wrap(() => premissa.recompute(prisma)));
router.put('/parametros', wrap(async (req) => {
  const params = await premissa.saveParams(prisma, req.actor, req.body || {});
  premissa.recompute(prisma).catch((e) => console.error('[premissa] recálculo após parâmetros:', e.message));
  return { ok: true, params, recalculando: true };
}));
router.put('/lancamento', wrap((req) => premissa.saveLancamento(prisma, req.actor, req.body || {})));
router.put('/abertura/:storeId', wrap((req) => premissa.saveAbertura(prisma, req.actor, req.params.storeId, req.body || {})));
router.post('/visita/:storeId', wrap((req) => premissa.toggleVisita(prisma, req.actor, req.params.storeId, (req.body || {}).day)));

module.exports = router;
