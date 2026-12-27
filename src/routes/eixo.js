// /api/eixo — Eixo do Esporte (seção 18).
// Classificação, critério, configuração e etiqueta: só administrador.
// Nível de movimento, iniciantes e sinal de desistência: vendedor (e admin).
'use strict';

const express = require('express');
const { authMiddleware, prisma } = require('../middleware');
const banco = require('../services/eixo/banco');
const R = require('../services/eixo/regras');

const ADMIN = ['admin', 'superadmin'];
const LOJA = ['seller', 'manager', 'admin', 'superadmin'];

function criarRouter({ db = prisma, auth = authMiddleware } = {}) {
  const router = express.Router();
  router.use(auth);
  router.use(async (req, res, next) => {
    try {
      const u = req.userId ? await db.user.findUnique({ where: { id: req.userId }, select: { id: true, name: true, email: true, role: true, active: true, storeId: true, storeIds: true } }) : null;
      if (!u || u.active === false || !LOJA.includes(u.role)) return res.status(403).json({ error: 'Acesso negado.' });
      req.eu = u; req.actor = u.name || u.email || u.id;
      res.set('Cache-Control', 'no-store');
      next();
    } catch (e) { res.status(500).json({ error: e.message }); }
  });
  const soAdmin = (req, res, next) => (ADMIN.includes(req.eu.role) ? next() : res.status(403).json({ error: 'Acesso negado: só administrador.' }));
  const wrap = (fn) => async (req, res) => {
    try { res.json(await fn(req)); } catch (e) {
      if (!e.status) console.error('[eixo]', e.message);
      res.status(e.status || 500).json({ error: e.status ? e.message : 'Erro no Eixo do Esporte. Tente de novo.' });
    }
  };

  // textos fixos para as telas
  router.get('/textos', wrap(() => ({ eixos: R.EIXOS, fases: R.FASES, nome: R.NOME, curto: R.CURTO, pergunta: R.PERGUNTA, respostas: R.RESPOSTAS, respostasSinal: R.RESPOSTAS_SINAL })));

  // ---------------- admin
  router.get('/admin/filtros', soAdmin, wrap(async () => Object.assign(await banco.filtros(db), { contador: await banco.contador(db) })));
  router.get('/admin/produtos', soAdmin, wrap((req) => banco.listarProdutos(db, req.query || {})));
  router.put('/admin/produtos/lote', soAdmin, wrap((req) => banco.salvarLote(db, req.body || {}, req.actor)));
  router.put('/admin/produtos/:id', soAdmin, wrap((req) => banco.salvarProduto(db, req.params.id, req.body || {}, req.actor)));
  router.get('/admin/esportes', soAdmin, wrap(async () => ({ esportes: await banco.esportes(db, { todos: true }) })));
  router.post('/admin/esportes', soAdmin, wrap((req) => banco.salvarEsporte(db, null, req.body || {}, req.actor)));
  router.put('/admin/esportes/:id', soAdmin, wrap((req) => banco.salvarEsporte(db, req.params.id, req.body || {}, req.actor)));
  router.put('/admin/criterio', soAdmin, wrap((req) => banco.salvarCriterio(db, (req.body || {}).esporte, (req.body || {}).texto, req.actor)));
  router.get('/admin/produtos/:id/fotos', soAdmin, wrap((req) => banco.fotosProduto(db, req.params.id)));
  router.get('/admin/config', soAdmin, wrap(() => banco.config(db)));
  router.put('/admin/config', soAdmin, wrap((req) => banco.salvarConfig(db, req.body || {}, req.actor)));
  router.get('/admin/etiquetas', soAdmin, wrap((req) => banco.etiquetas(db, req.query.ids)));

  // ---------------- loja
  router.get('/esportes', wrap(async () => ({ esportes: (await banco.esportes(db)).map((e) => ({ id: e.id, nome: e.nome })) })));
  router.get('/produtos-venda', wrap((req) => banco.produtosVenda(db, req.query.ids)));
  router.get('/nivel', wrap(async (req) => {
    let id = req.query.userId ? String(req.query.userId) : null;
    if (!id && req.query.phone) { const u = await banco.clientePorTelefone(db, req.query.phone); id = u ? u.id : null; }
    if (!id) return { calculado: null, porEsporte: {}, aviso: null };
    return banco.nivel(db, id);
  }));
  router.get('/meus', wrap((req) => {
    const eu = req.eu;
    const lojas = [...new Set([eu.storeId, ...(eu.storeIds || [])].filter(Boolean))];
    if (req.query.lojaId && ADMIN.includes(eu.role)) lojas.splice(0, lojas.length, String(req.query.lojaId));
    return banco.meus(db, { userId: eu.id, lojas });
  }));
  router.post('/sinais/:id/resposta', wrap((req) => banco.responderSinal(db, req.params.id, (req.body || {}).resposta, req.actor)));
  router.post('/contatos/:id/feito', wrap((req) => banco.contatoFeito(db, req.params.id, req.actor)));

  return router;
}

module.exports = criarRouter();
module.exports.criarRouter = criarRouter;
