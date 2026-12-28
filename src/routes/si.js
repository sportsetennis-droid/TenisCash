// Super Inteligência Sports & Tennis — treino diário, prova, reserva, resultado digital e físico, evolução.
// Tela: /super-inteligencia.html. Nenhuma rota apaga (o banco também não deixa).
'use strict';
const express = require('express');
const { authMiddleware, prisma } = require('../middleware');
const B = require('../services/si/banco');
const C = require('../services/si/ciclo');
const M = require('../services/si/metricas');
const relogio = require('../services/si/cron');

const ADMIN = ['admin', 'superadmin'];
const LOJA = ['seller', 'manager', ...ADMIN];

const router = express.Router();
router.use(express.json({ limit: '100kb' }));
router.use(authMiddleware);
router.use(async (req, res, next) => {
  try {
    const u = await prisma.user.findUnique({ where: { id: req.userId }, select: { id: true, name: true, role: true, active: true, storeId: true, storeIds: true } });
    if (!u || u.active === false || !LOJA.includes(u.role)) return res.status(403).json({ error: 'Acesso negado.' });
    req.quem = { id: u.id, nome: u.name, admin: ADMIN.includes(u.role), lojas: [...new Set([u.storeId, ...(u.storeIds || [])].filter(Boolean))] };
    res.set('Cache-Control', 'no-store');
    next();
  } catch (e) { res.status(500).json({ error: e.message }); }
});
const soAdmin = (req, res, next) => (req.quem.admin ? next() : res.status(403).json({ error: 'Só administrador.' }));
const wrap = (fn) => async (req, res) => {
  try { res.json(await fn(req)); } catch (e) {
    if (!e.status) console.error('[si]', e.message);
    res.status(e.status || 500).json({ error: e.status ? e.message : 'Erro na Super Inteligência. Tente de novo.' });
  }
};

router.get('/eu', wrap(async (req) => ({ nome: req.quem.nome, admin: req.quem.admin, contas: (await B.lojasDasContas(prisma)).map((c) => ({ conta: c.conta, nome: c.nome, loja: c.loja })) })));
router.post('/comentario-loja', wrap((req) => C.comentarioLoja(prisma, req.body || {}, req.quem)));

router.get('/hoje', soAdmin, wrap((req) => C.verProva(prisma, req.query.dia || B.hoje())));
router.post('/prova/:id/pecas', soAdmin, wrap((req) => C.ligarPeca(prisma, req.params.id, req.body || {})));
router.get('/reserva', soAdmin, wrap(() => C.reserva(prisma)));
router.get('/resultados', soAdmin, wrap((req) => C.resultados(prisma, { dias: Number(req.query.dias) || 30 })));
router.get('/evolucao', soAdmin, wrap((req) => C.evolucao(prisma, req.query.limite)));
router.get('/comentarios', soAdmin, wrap(() => C.comentarios(prisma)));
router.get('/licoes', soAdmin, wrap(() => C.licoes(prisma, 60)));
router.get('/config', soAdmin, wrap(() => B.config(prisma)));
router.post('/config', soAdmin, wrap((req) => B.salvarConfig(prisma, req.body || {}, req.quem.id)));
router.get('/estado', soAdmin, wrap(async () => ({ relogio: relogio.estado, contas: await B.lojasDasContas(prisma) })));
router.post('/coletar', soAdmin, wrap(() => M.coletar(prisma)));
router.post('/fechar-dia', soAdmin, wrap((req) => C.fecharDia(prisma, (req.body || {}).dia || undefined)));

module.exports = router;
