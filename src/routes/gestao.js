// /api/gestao — área Gestão (seção 15). Só administrador (login de admin que já existe).
// Primeiro mecanismo: Avaliação de ponto.
'use strict';

const express = require('express');
const multer = require('multer');
const { authMiddleware, prisma } = require('../middleware');
const mecanismos = require('../services/gestao/mecanismos');
const ponto = require('../services/gestao/avaliacaoPonto');
const mediaStore = require('../services/mediaStore');
const { LISTA, POR_SLUG } = require('../services/gestao/m');
const engine = require('../services/gestao/base/engine');
const tabelas = require('../services/gestao/base/tabelas');
const dados = require('../services/gestao/base/dados');
const pulsoSvc = require('../services/gestao/base/pulso');

const ADMIN_ROLES = ['admin', 'superadmin'];
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024, files: 1 } });

// fábrica para os testes poderem trocar banco e autenticação
function criarRouter({ db = prisma, auth = authMiddleware, media = mediaStore } = {}) {
  const router = express.Router();
  router.use(auth);
  router.use(async (req, res, next) => {
    try {
      const u = req.userId ? await db.user.findUnique({ where: { id: req.userId }, select: { name: true, email: true, role: true, active: true } }) : null;
      if (!u || u.active === false || !ADMIN_ROLES.includes(u.role)) return res.status(403).json({ error: 'Acesso negado: só administrador.' });
      req.actor = u.name || u.email || 'admin';
      res.set('Cache-Control', 'no-store');
      next();
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  const wrap = (fn) => async (req, res) => {
    try { res.json(await fn(req)); } catch (e) {
      if (!e.status) console.error('[gestao]', e.message);
      res.status(e.status || 500).json({ error: e.status ? e.message : 'Erro na Gestão. Tente de novo.' });
    }
  };

  router.get('/mecanismos', wrap(() => ({ mecanismos })));

  const P = '/avaliacao-de-ponto';
  router.get(P + '/lojas', wrap(() => ponto.lojas(db).then((lojas) => ({ lojas }))));
  router.get(P + '/:lojaId', wrap((req) => ponto.painel(db, req.params.lojaId)));
  router.put(P + '/:lojaId/area', wrap((req) => ponto.salvarArea(db, req.params.lojaId, req.body || {}, req.actor).then(() => ({ ok: true }))));
  router.put(P + '/:lojaId/visibilidade', wrap((req) => ponto.salvarVisibilidade(db, req.params.lojaId, req.body || {}, req.actor).then(() => ({ ok: true }))));
  router.put(P + '/:lojaId/classe-shopping', wrap((req) => ponto.salvarClasseShopping(db, req.params.lojaId, req.body || {}, req.actor).then(() => ({ ok: true }))));
  router.put(P + '/:lojaId/conferencia', wrap((req) => ponto.salvarConferencia(db, req.params.lojaId, req.body || {}, req.actor).then(() => ({ ok: true }))));
  router.put(P + '/:lojaId/ocupacao', wrap((req) => ponto.salvarOcupacao(db, req.params.lojaId, req.body || {}, req.actor)));
  router.post(P + '/:lojaId/lista/:lista', wrap((req) => ponto.adicionar(db, req.params.lojaId, req.params.lista, req.body || {}, req.actor)));
  router.delete(P + '/:lojaId/lista/:lista/:id', wrap((req) => ponto.remover(db, req.params.lojaId, req.params.lista, req.params.id)));

  // foto da fachada: vai para o armazenamento de mídia do TenisCash; o banco guarda só o endereço
  router.post(P + '/:lojaId/foto', (req, res, next) => upload.single('foto')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Foto grande demais (máx. 12 MB).' : 'Arquivo inválido.' });
    next();
  }), wrap(async (req) => {
    if (!req.file) { const e = new Error('envie a foto'); e.status = 400; throw e; }
    const { url } = await media.put(req.file.buffer, {});
    await ponto.adicionarFoto(db, req.params.lojaId, String(req.body.ponto || ''), url, req.actor);
    return { ok: true, url };
  }));
  router.delete(P + '/:lojaId/foto', wrap((req) => ponto.removerFoto(db, req.params.lojaId, req.query.url, req.actor).then(() => ({ ok: true }))));

  // ---------------- seção 16: mecanismos 2 a 16 (mesma estrutura para todos)
  router.get('/lojas', wrap(() => ponto.lojas(db).then((lojas) => ({ lojas }))));
  const mod = (req) => {
    const m = POR_SLUG.get(req.params.slug);
    if (!m) { const e = new Error('mecanismo não encontrado'); e.status = 404; throw e; }
    return m;
  };
  const lojaOk = (req) => dados.loja(db, req.params.lojaId);
  router.get('/m/:slug/:lojaId', wrap((req) => engine.painel(db, mod(req), req.params.lojaId, req.query || {})));
  // centro de comando: a saúde dos 15 mecanismos de uma loja de uma vez (cache de 60 s; ?novo=1 refaz)
  router.get('/pulso/:lojaId', wrap(async (req) => {
    await lojaOk(req);
    return pulsoSvc.pulso(db, LISTA, req.params.lojaId, req.query || {}, { semCache: req.query.novo === '1' });
  }));
  router.post('/m/:slug/:lojaId/t/:tabela', wrap(async (req) => {
    const t = engine.tabelaDo(mod(req), req.params.tabela); await lojaOk(req);
    pulsoSvc.limparCache(); // tabela da rede vale para todas as lojas
    return tabelas.criar(db, t, req.params.lojaId, req.body || {}, req.actor);
  }));
  router.put('/m/:slug/:lojaId/t/:tabela/:id', wrap(async (req) => {
    const t = engine.tabelaDo(mod(req), req.params.tabela); await lojaOk(req);
    pulsoSvc.limparCache(); // tabela da rede vale para todas as lojas
    return tabelas.atualizar(db, t, req.params.lojaId, req.params.id, req.body || {}, req.actor);
  }));
  router.delete('/m/:slug/:lojaId/t/:tabela/:id', wrap(async (req) => {
    const t = engine.tabelaDo(mod(req), req.params.tabela); await lojaOk(req);
    pulsoSvc.limparCache(); // tabela da rede vale para todas as lojas
    return tabelas.remover(db, t, req.params.lojaId, req.params.id);
  }));
  // foto: vai para o armazenamento de mídia do TenisCash; o registro guarda só o endereço
  router.post('/m/:slug/:lojaId/foto', (req, res, next) => upload.single('foto')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Foto grande demais (máx. 12 MB).' : 'Arquivo inválido.' });
    next();
  }), wrap(async (req) => {
    mod(req); await lojaOk(req);
    if (!req.file) { const e = new Error('envie a foto'); e.status = 400; throw e; }
    const { url } = await media.put(req.file.buffer, {});
    return { ok: true, url };
  }));
  // contas extras de um mecanismo (ex.: simulador de desconto do mecanismo 9)
  for (const m of LISTA) if (m.rotas) m.rotas(router, { db, wrap, prefixo: '/m/' + m.slug });

  return router;
}

// /gestão chega como /gest%C3%A3o: 301 para /gestao (mantém o resto do caminho e a query)
function redirecionarAcento(req, res, next) {
  const m = /^\/gest(?:%C3%A3|%c3%a3|ã)o(\/.*)?$/.exec(req.path);
  if (!m) return next();
  const q = req.originalUrl.indexOf('?');
  return res.redirect(301, '/gestao' + (m[1] || '') + (q >= 0 ? req.originalUrl.slice(q) : ''));
}

module.exports = criarRouter();
module.exports.criarRouter = criarRouter;
module.exports.redirecionarAcento = redirecionarAcento;
