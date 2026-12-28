// Seção 19 — Roteiro de vídeo do produto. Admin escolhe o produto e o sistema pesquisa, escreve e confere.
// Vendedor (e gerente) vê só os aprovados, de todas as lojas, e marca "Gravado".
'use strict';

const express = require('express');
const { authMiddleware, prisma } = require('../middleware');
const banco = require('../services/roteiro/banco');

const ADMIN = ['admin', 'superadmin'];
const LOJA = ['seller', 'manager', 'admin', 'superadmin'];

function criarRouter({ db = prisma, auth = authMiddleware, cliente = null } = {}) {
  const router = express.Router();
  router.use(express.json({ limit: '200kb' }));
  router.use(auth);
  router.use(async (req, res, next) => {
    try {
      const u = req.userId ? await db.user.findUnique({ where: { id: req.userId }, select: { id: true, name: true, email: true, role: true, active: true } }) : null;
      if (!u || u.active === false || !LOJA.includes(u.role)) return res.status(403).json({ error: 'Acesso negado.' });
      req.eu = u; req.actor = u.name || u.email || u.id; req.admin = ADMIN.includes(u.role);
      res.set('Cache-Control', 'no-store');
      next();
    } catch (e) { res.status(500).json({ error: e.message }); }
  });
  const soAdmin = (req, res, next) => (req.admin ? next() : res.status(403).json({ error: 'Acesso negado: só administrador.' }));
  const wrap = (fn) => async (req, res) => {
    try { res.json(await fn(req)); } catch (e) {
      if (e.code === 'SEM_CHAVE') return res.status(503).json({ error: 'Falta configurar a chave da IA', code: 'SEM_CHAVE' });
      if (e.code === 'SEM_CREDITO') return res.status(503).json({ error: e.message, code: 'SEM_CREDITO' });
      if (!e.status) console.error('[roteiro]', e.message);
      // 502/504 viram a página de erro do Cloudflare no navegador: falha da IA sai como 422 com a mensagem
      const st = [502, 504].includes(e.status) ? 422 : (e.status || 500);
      res.status(st).json({ error: e.status ? e.message : 'Erro no roteiro. Tente de novo.' });
    }
  };

  router.get('/eu', wrap((req) => ({ nome: req.actor, admin: req.admin })));
  router.get('/lista', wrap((req) => banco.listar(db, { admin: req.admin, status: req.query.status || null, produtoId: req.query.produtoId || null })));
  router.get('/item/:id', wrap((req) => banco.detalhe(db, req.params.id, { admin: req.admin })));
  router.post('/item/:id/gravado', wrap((req) => banco.gravado(db, req.params.id, req.actor, req.admin)));

  // admin
  router.get('/admin/config', soAdmin, wrap(async () => ({ config: await banco.config(db), marcos: await banco.marcos(db), dominios: await banco.dominios(db), lojas: await banco.lojas(db) })));
  router.put('/admin/config', soAdmin, wrap((req) => banco.salvarConfig(db, req.body || {}, req.actor)));
  router.put('/admin/marco', soAdmin, wrap((req) => banco.salvarMarco(db, req.body || {}, req.actor)));
  router.put('/admin/dominio', soAdmin, wrap((req) => banco.salvarDominio(db, req.body || {})));
  router.get('/admin/produtos', soAdmin, wrap((req) => banco.buscarProdutos(db, req.query.q)));
  router.put('/admin/produtos/:id/sensacoes', soAdmin, wrap((req) => banco.salvarSensacoes(db, req.params.id, (req.body || {}).sensacoes, req.actor)));
  router.post('/admin/pesquisar', soAdmin, wrap((req) => {
    const b = req.body || {};
    return banco.prepararPesquisa(db, b.produtoId, { pesquisarDeNovo: b.pesquisarDeNovo === true, cliente });
  }));
  router.post('/admin/gerar', soAdmin, wrap((req) => {
    const b = req.body || {};
    return banco.gerar(db, b.produtoId, { pesquisarDeNovo: b.pesquisarDeNovo === true, semPesquisa: b.semPesquisa === true, roteiroId: b.roteiroId || null, quem: req.actor, cliente });
  }));
  router.put('/admin/item/:id', soAdmin, wrap((req) => banco.editar(db, req.params.id, req.body || {}, req.actor)));
  router.post('/admin/item/:id/aprovar', soAdmin, wrap((req) => banco.aprovar(db, req.params.id, req.actor)));
  router.delete('/admin/item/:id', soAdmin, wrap((req) => banco.excluirRascunho(db, req.params.id)));
  router.post('/admin/item/:id/post', soAdmin, wrap((req) => banco.registrarPost(db, req.params.id, req.body || {})));
  router.post('/admin/normal', soAdmin, wrap((req) => banco.registrarNormal(db, { ...(req.body || {}), quem: req.actor })));
  router.get('/admin/resultados', soAdmin, wrap(() => banco.resultados(db)));
  return router;
}

module.exports = criarRouter();
module.exports.criarRouter = criarRouter;
