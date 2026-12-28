// /api/avaliacao — Avaliação do vendedor (seção 22).
// Admin vê todos e abre a comparação com a equipe e a reunião. O vendedor vê só os números dele.
'use strict';

const express = require('express');
const { authMiddleware, prisma } = require('../middleware');
const banco = require('../services/avaliacao/banco');

const ADMIN = ['admin', 'superadmin'];
const VENDEDOR = ['seller', 'manager'];

function criarRouter({ db = prisma, auth = authMiddleware, hoje = null } = {}) {
  const r = express.Router();
  r.use(express.json({ limit: '100kb' }));
  r.use(auth);
  r.use(async (req, res, next) => {
    try {
      const u = req.userId ? await db.user.findUnique({ where: { id: req.userId }, select: { id: true, name: true, email: true, role: true, active: true } }) : null;
      if (!u || u.active === false || ![...ADMIN, ...VENDEDOR].includes(u.role)) return res.status(403).json({ error: 'Acesso negado.' });
      req.eu = u; req.admin = ADMIN.includes(u.role); req.actor = u.name || u.email || u.id;
      res.set('Cache-Control', 'no-store'); next();
    } catch (e) { res.status(500).json({ error: e.message }); }
  });
  const ctx = () => (hoje ? { hoje: hoje() } : {});
  const wrap = (fn) => async (req, res) => {
    try { res.json(await fn(req)); } catch (e) {
      if (!e.status) console.error('[avaliacao]', e.message);
      res.status(e.status || 500).json({ error: e.status ? e.message : 'Erro na avaliação. Tente de novo.' });
    }
  };
  const soAdmin = (req, res, next) => (req.admin ? next() : res.status(403).json({ error: 'Acesso negado: só administrador.' }));
  // vendedor: sempre ele mesmo, mesmo que peça outro id (regra 4)
  const alvo = (req) => (req.admin ? String(req.query.vendedorId || req.params.vendedorId || '') : req.eu.id);

  r.get('/eu', wrap((req) => ({ id: req.eu.id, nome: req.eu.name, admin: req.admin })));
  r.get('/vendedores', soAdmin, wrap(async () => ({ vendedores: await banco.vendedores(db) })));
  r.get('/numeros', wrap((req) => {
    const id = alvo(req);
    if (!id) { const e = new Error('Escolha o vendedor.'); e.status = 400; throw e; }
    return banco.avaliacao(db, id, ctx());
  }));
  r.get('/equipe', soAdmin, wrap((req) => banco.equipe(db, alvo(req), ctx())));
  r.get('/mapa-categorias', soAdmin, wrap(() => banco.mapaCategorias(db, ctx())));
  r.get('/config', soAdmin, wrap(() => banco.config(db)));
  r.put('/config', soAdmin, wrap((req) => banco.salvarConfig(db, req.body || {}, req.actor)));
  r.get('/reuniao', soAdmin, wrap((req) => banco.reuniao(db, alvo(req), ctx())));
  r.post('/reuniao', soAdmin, wrap((req) => banco.salvarReuniao(db, alvo(req), req.body || {}, req.actor, ctx())));
  r.put('/reuniao/:id/nota', soAdmin, wrap((req) => banco.salvarNota(db, req.params.id, (req.body || {}).notaAdmin)));
  // o vendedor lê as metas e o histórico dele (sem a nota do Douglas)
  r.get('/minhas-metas', wrap(async (req) => {
    const x = await banco.reuniao(db, req.eu.id, ctx());
    const semNota = (h) => (h ? Object.assign({}, h, { notaAdmin: undefined }) : h);
    return { doMes: semNota(x.doMes), metaAnterior: semNota(x.metaAnterior), historico: x.historico.map(semNota) };
  }));

  // ofertas no digital (item 2): o botão "Oferecer produto" da carteira registra e devolve o link do WhatsApp
  r.get('/produtos-oferta', wrap(async (req) => banco.produtosParaOferta(db, await banco.vendedor(db, req.eu.id).catch(() => ({ lojas: [] })), req.query.q)));
  r.post('/oferta', wrap(async (req) => {
    const vend = await banco.vendedor(db, req.eu.id).catch(() => null);
    if (!vend) { const e = new Error('Só o vendedor oferece pela carteira dele.'); e.status = 403; throw e; }
    const base = (req.protocol + '://' + req.get('host')).replace(/^http:\/\/(?!localhost)/, 'https://');
    return banco.registrarOferta(db, vend, Object.assign({}, req.body || {}, { base }));
  }));
  return r;
}

module.exports = criarRouter();
module.exports.criarRouter = criarRouter;
