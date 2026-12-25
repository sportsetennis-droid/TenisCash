// /api/gestao — área Gestão (seção 15). Só administrador (login de admin que já existe).
// Primeiro mecanismo: Avaliação de ponto.
'use strict';

const express = require('express');
const multer = require('multer');
const { authMiddleware, prisma } = require('../middleware');
const mecanismos = require('../services/gestao/mecanismos');
const ponto = require('../services/gestao/avaliacaoPonto');
const mediaStore = require('../services/mediaStore');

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
