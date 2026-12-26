'use strict';
// /api/narrativa — narrativas das marcas (dono 26/12/2026). Cada marca usa só a sua.
//   Sports & Tennis  (marca=esportes-e-tenis, padrão): docs/narrativa-da-marca.md
//   Meta Fardamentos (marca=meta-fardamentos):          docs/narrativa-meta-fardamentos.md
// GET  /frases?marca=          → frases prontas da marca + detalhes (aprovada, selo "proposta") — público
// PUT  /frases/:chave?marca=   → edita uma frase (só dono/admin). Meta Fardamentos passa pela trava do item 3.6
// POST /conferir               → { marca, texto } devolve as trocas sugeridas (Meta Fardamentos) — público
const express = require('express');
const { prisma, authMiddleware } = require('../middleware');
const n = require('../services/narrativa');

const router = express.Router();
const h = (fn) => async (req, res) => {
  try { res.set('Cache-Control', 'no-store'); res.json(await fn(req)); }
  catch (e) {
    if (!e.status) console.error('[narrativa]', e.message);
    res.status(e.status || 500).json({ error: e.status ? e.message : 'Não foi possível concluir. Tente de novo.', ...(e.achados ? { achados: e.achados } : {}) });
  }
};
const soDono = [authMiddleware, (req, res, next) => (['admin', 'superadmin'].includes(req.userRole) ? next() : res.status(403).json({ error: 'Acesso só para o dono.' }))];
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
  if (marca !== n.META) return { marca, ok: true, achados: [] }; // Sports & Tennis: sem lista (dono 26/12)
  return { marca, ...n.conferirMeta(texto) };
}));

module.exports = router;
