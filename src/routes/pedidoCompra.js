'use strict';
// /api/pedido-compra — escolher no catálogo do fornecedor e ver o total na hora. Tela: /pedido-compra.html
const express = require('express');
const { authMiddleware, adminMiddleware, prisma } = require('../middleware');
const { isAdminRole } = require('../services/designAccess');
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

// Dono 10/12/2026: "abra esse link pedidos para cada vendedor em apenas sua loja".
// Admin vê tudo. Vendedor (seller) e conta da loja (store) entram só com a(s) loja(s) dele:
// catálogo, estoque e venda só da loja dele, e pedido só dele, só para a loja dele.
async function escopo(req, _res, next) {
  try {
    if (isAdminRole(req.userRole)) { req.pcEscopo = null; return next(); }
    if (!['seller', 'store'].includes(req.userRole)) return _res.status(403).json({ error: 'Acesso só para a equipe das lojas.' });
    const u = req.authUser || {};
    const ids = [...new Set([u.storeId, ...(u.storeIds || [])].filter(Boolean))];
    const st = ids.length ? await prisma.store.findMany({ where: { id: { in: ids }, active: true, code: { startsWith: 'LOJA' } }, select: { code: true } }) : [];
    if (!st.length) return _res.status(403).json({ error: 'Sua conta não está ligada a nenhuma loja. Fale com o gerente.' });
    req.pcEscopo = { userId: req.userId, lojas: st.map((x) => x.code).sort() };
    return next();
  } catch (e) { console.error('[pedido-compra] escopo', e.message); return _res.status(503).json({ error: 'Não foi possível validar o acesso. Tente de novo.' }); }
}
router.use(authMiddleware, escopo);
router.get('/catalogos', h(() => s.lista(prisma).then((catalogos) => ({ catalogos }))));
router.post('/catalogos', adminMiddleware, h((req) => s.importar(prisma, req.body || {}, req.userId)));
router.get('/catalogos/:id', h((req) => s.catalogo(prisma, req.params.id, req.pcEscopo)));
router.get('/catalogos/:id/pedidos', h((req) => s.pedidos(prisma, req.params.id, req.pcEscopo).then((pedidos) => ({ pedidos }))));
router.post('/catalogos/:id/pedidos', h((req) => s.criar(prisma, req.params.id, req.body || {}, req.userId, req.pcEscopo)));
router.put('/pedidos/:id', h((req) => s.salvar(prisma, req.params.id, req.body || {}, req.pcEscopo)));
router.delete('/pedidos/:id', adminMiddleware, h((req) => s.arquivar(prisma, req.params.id)));
module.exports = router;
