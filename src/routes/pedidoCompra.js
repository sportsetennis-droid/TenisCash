'use strict';
// /api/pedido-compra — escolher no catálogo do fornecedor e ver o total na hora. Tela: /pedido-compra.html
const express = require('express');
const { authMiddleware, adminMiddleware, prisma } = require('../middleware');
const s = require('../services/pedidoCompra');

const router = express.Router();
const h = (fn) => async (req, res) => {
  try { res.set('Cache-Control', 'no-store'); res.json(await fn(req)); }
  catch (e) {
    if (!e.status) console.error('[pedido-compra]', e.message);
    res.status(e.status || 500).json({ error: e.status ? e.message : 'Não foi possível concluir. Tente de novo.' });
  }
};

// Só a foto do produto (sem preço): <img> não manda o login. O id é aleatório.
router.get('/foto/:id', async (req, res) => {
  try {
    if (!/^[a-f0-9]{24}$/.test(req.params.id)) return res.status(404).end();
    const f = await prisma.supplierCatalogImage.findUnique({ where: { id: req.params.id }, select: { data: true } });
    if (!f) return res.status(404).end();
    res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable' });
    return res.end(Buffer.from(f.data));
  } catch (_) { return res.status(500).end(); }
});

router.use(authMiddleware, adminMiddleware);
router.get('/catalogos', h(() => s.lista(prisma).then((catalogos) => ({ catalogos }))));
router.post('/catalogos', h((req) => s.importar(prisma, req.body || {}, req.userId)));
router.get('/catalogos/:id', h((req) => s.catalogo(prisma, req.params.id)));
router.get('/catalogos/:id/pedidos', h((req) => s.pedidos(prisma, req.params.id).then((pedidos) => ({ pedidos }))));
router.post('/catalogos/:id/pedidos', h((req) => s.criar(prisma, req.params.id, req.body || {}, req.userId)));
router.put('/pedidos/:id', h((req) => s.salvar(prisma, req.params.id, req.body || {})));
router.delete('/pedidos/:id', h((req) => s.arquivar(prisma, req.params.id)));
module.exports = router;
