'use strict';
// /api/narrativa — narrativa da Sports & Tennis (dono 26/12/2026), regra em docs/narrativa-da-marca.md.
// GET  /frases          → frases prontas da marca (público: é texto de vitrine)
// PUT  /frases/:chave   → edita uma frase (só dono/admin; passa pela trava das palavras proibidas)
// POST /conferir        → confere um texto e devolve as palavras proibidas com a troca (só dono/admin)
const express = require('express');
const { prisma, authMiddleware } = require('../middleware');
const n = require('../services/narrativa');

const router = express.Router();
const h = (fn) => async (req, res) => {
  try { res.set('Cache-Control', 'no-store'); res.json(await fn(req)); }
  catch (e) {
    if (!e.status) console.error('[narrativa]', e.message);
    res.status(e.status || 500).json({ error: e.status ? e.message : 'Não foi possível concluir. Tente de novo.', achados: e.achados });
  }
};
const soDono = [authMiddleware, (req, res, next) => (['admin', 'superadmin'].includes(req.userRole) ? next() : res.status(403).json({ error: 'Acesso só para o dono.' }))];

router.get('/frases', h(async () => ({ frases: await n.listarFrases(prisma) })));
router.put('/frases/:chave', soDono, h(async (req) => {
  const f = await n.salvarFrase(prisma, req.params.chave, (req.body || {}).texto, req.userId);
  return { ok: true, chave: f.chave, texto: f.texto };
}));
router.post('/conferir', soDono, h(async (req) => {
  const b = req.body || {};
  const achados = n.conferirTexto(b.texto, { narrativa: !!b.narrativa });
  return { ok: achados.length === 0, achados, mensagem: achados.length ? n.mensagemDeErro(achados) : null };
}));

module.exports = router;
