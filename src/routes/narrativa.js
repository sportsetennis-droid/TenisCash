'use strict';
// /api/narrativa — narrativas das marcas (dono 26/12/2026). Cada marca usa só a sua.
//   Sports & Tennis  (marca=esportes-e-tenis, padrão): docs/narrativa-da-marca.md
//   Meta Fardamentos (marca=meta-fardamentos):          docs/narrativa-meta-fardamentos.md
// GET  /frases?marca=          → frases prontas da marca + detalhes (aprovada, selo "proposta") — público
// PUT  /frases/:chave?marca=   → edita uma frase (só dono/admin). Meta Fardamentos passa pela trava do item 3.6
// POST /conferir               → { marca, texto } trocas (Meta Fardamentos) ou alertas do código paraibano (Sports & Tennis, item 3.3)
// Código paraibano (itens 2.8, 5 e 6) — admin e vendedor logados leem; só o admin edita:
// GET  /lugares · POST /lugares (admin) · GET /expressoes · POST /expressoes (admin)
// GET  /posts?de&ate · POST /posts (admin) · POST /posts/:id/aprovar {regras:[9,10,11,12]} (admin)
// GET  /comparacao (28 dias) · GET /indicador?de&ate (Seção 20: taxa de compartilhamento CODIGO_DAQUI)
const express = require('express');
const { prisma, authMiddleware } = require('../middleware');
const n = require('../services/narrativa');
const cd = require('../services/codigoDaqui');

const router = express.Router();
const h = (fn) => async (req, res) => {
  try { res.set('Cache-Control', 'no-store'); res.json(await fn(req)); }
  catch (e) {
    if (!e.status) console.error('[narrativa]', e.message);
    res.status(e.status || 500).json({ error: e.status ? e.message : 'Não foi possível concluir. Tente de novo.', ...(e.achados ? { achados: e.achados } : {}) });
  }
};
const soDono = [authMiddleware, (req, res, next) => (['admin', 'superadmin'].includes(req.userRole) ? next() : res.status(403).json({ error: 'Acesso só para o dono.' }))];
const equipe = [authMiddleware, (req, res, next) => (['admin', 'superadmin', 'manager', 'seller'].includes(req.userRole) ? next() : res.status(403).json({ error: 'Acesso só para a equipe.' }))];
const cadastro = async () => ({ lugares: await cd.lugares(prisma, { soAtivos: true }), expressoes: await cd.expressoes(prisma, { soAtivos: true }) });
const marcaDe = (req) => n.marcaValida((req.query && req.query.marca) || (req.body && req.body.marca));

router.get('/frases', h(async (req) => {
  const marca = marcaDe(req);
  return { marca, frases: await n.listarFrases(prisma, marca), detalhes: await n.detalharFrases(prisma, marca) };
}));
router.put('/frases/:chave', soDono, h(async (req) => {
  const f = await n.salvarFrase(prisma, req.params.chave, (req.body || {}).texto, req.userId, marcaDe(req));
  return { ok: true, marca: f.marca, chave: f.chave, texto: f.texto };
}));
router.post('/conferir', h(async (req) => {
  const marca = marcaDe(req);
  const texto = String((req.body || {}).texto || '').slice(0, 20000);
  if (marca !== n.META) return { marca, ok: true, achados: [], alertas: cd.alertas(texto, await cadastro()) }; // Sports & Tennis: sem lista de palavras (dono 26/12); alertas não bloqueiam
  return { marca, ...n.conferirMeta(texto) };
}));

router.get('/lugares', equipe, h(async () => ({ lugares: await cd.lugares(prisma), cidades: cd.CIDADES })));
router.post('/lugares', soDono, h(async (req) => ({ ok: true, lugar: await cd.salvarLugar(prisma, req.body || {}, req.userId) })));
router.get('/expressoes', equipe, h(async () => ({ expressoes: await cd.expressoes(prisma) })));
router.post('/expressoes', soDono, h(async (req) => ({ ok: true, expressao: await cd.salvarExpressao(prisma, req.body || {}, req.userId) })));
router.get('/posts', equipe, h(async (req) => cd.listarPosts(prisma, req.query || {})));
router.post('/posts', soDono, h(async (req) => ({ ok: true, post: await cd.salvarPost(prisma, req.body || {}, req.userId, await cadastro()) })));
router.post('/posts/:id/aprovar', soDono, h(async (req) => ({ ok: true, post: await cd.aprovarPost(prisma, req.params.id, (req.body || {}).regras, req.userId) })));
router.get('/comparacao', equipe, h(async (req) => cd.comparacao(prisma, req.query || {})));
router.get('/indicador', equipe, h(async (req) => cd.indicador(prisma, req.query || {})));

module.exports = router;
