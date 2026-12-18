// /api/escala — escala publicada das lojas e troca de dia entre colaboradores (dono 18/12/2026). Página: /escala.
const express = require('express');
const { authMiddleware, adminMiddleware, prisma } = require('../middleware');
const svc = require('../services/escalaTroca');

const router = express.Router();
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.use(authMiddleware);

const isAdmin = (req) => ['admin', 'superadmin', 'manager'].includes(req.userRole);
const falha = (res, tag) => (err) => { console.error('[escala:' + tag + ']', err); res.status(500).json({ error: 'Não foi possível concluir. Tente de novo.' }); };

router.get('/', (req, res) => {
  svc.visao(prisma, { userId: req.userId, admin: isAdmin(req) }).then((r) => res.json(r)).catch(falha(res, 'get'));
});

router.get('/pendentes', (req, res) => {
  svc.contarPendentes(prisma, req.userId).then((n) => res.json({ pendentes: n })).catch(falha(res, 'pendentes'));
});

router.post('/trocas', async (req, res) => {
  try {
    const base = await svc.carregarBase(prisma);
    const eu = svc.pessoaDoUsuario(base, req.userId);
    if (!eu) return res.status(403).json({ error: 'Seu cadastro não está ligado a nenhuma escala. Fale com a empresa.' });
    const r = await svc.pedir(prisma, eu, req.userId, req.body || {});
    if (r.error) return res.status(400).json(r);
    res.json(r);
  } catch (err) { falha(res, 'pedir')(err); }
});

router.post('/trocas/:id/:acao(aceitar|recusar|cancelar)', async (req, res) => {
  try {
    const base = await svc.carregarBase(prisma);
    const eu = svc.pessoaDoUsuario(base, req.userId);
    const r = await svc.responder(prisma, { id: req.params.id, acao: req.params.acao, userId: req.userId, eu, admin: isAdmin(req) });
    if (r.error) return res.status(400).json(r);
    res.json(r);
  } catch (err) { falha(res, 'responder')(err); }
});

// Empresa envia a escala base (gerada semana a semana). Corpo: { lojas: [...], ligar?: { "loja/Nome": userId } }
router.put('/base', adminMiddleware, express.json({ limit: '2mb' }), async (req, res) => {
  try {
    const b = req.body || {};
    const r = await svc.salvarBase(prisma, { lojas: b.lojas }, req.userId, b.ligar);
    if (r.error) return res.status(400).json(r);
    res.json(r);
  } catch (err) { falha(res, 'base')(err); }
});

module.exports = router;
