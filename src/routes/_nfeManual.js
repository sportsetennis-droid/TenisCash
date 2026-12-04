// TEMPORÁRIO (remover após uso): NF-e 55 avulsa de uma venda de loja para CNPJ
// (pedido do dono 2026-12-04: venda Bessa 10/11 R$ 161,28 → ND HUB). Guard ?g= igual
// ao /api/_fiscaldiag. Reusa os handlers oficiais do router fiscal (mesma trava,
// mesma numeração, mesmo agente da loja) — não reimplementa emissão.
const { prisma } = require('../middleware');
const fiscalRoutes = require('./fiscal');

function routeHandler(method, path) {
  const layer = fiscalRoutes.stack.find((l) => l.route && l.route.path === path && l.route.methods[method]);
  if (!layer) throw new Error('rota fiscal não encontrada: ' + method + ' ' + path);
  return layer.route.stack[layer.route.stack.length - 1].handle;
}

async function find(req, res) {
  const date = String(req.query.date || '2026-11-10');
  const code = String(req.query.store || 'LOJA02');
  const store = await prisma.store.findUnique({ where: { code } });
  if (!store) return res.status(404).json({ error: 'loja não achada' });
  const start = new Date(date + 'T00:00:00-03:00');
  const end = new Date(start.getTime() + 86400000);
  const sales = await prisma.sale.findMany({
    where: { storeId: store.id, createdAt: { gte: start, lt: end } },
    include: { items: { include: { product: { select: { id: true, sku: true, name: true, ncm: true, brand: true } }, productSize: { select: { size: true, barcode: true } } } } },
    orderBy: { createdAt: 'asc' },
  });
  const docs = await prisma.fiscalDocument.findMany({
    where: { saleId: { in: sales.map((s) => s.id) } },
    select: { id: true, saleId: true, docType: true, number: true, serie: true, status: true, accessKey: true, totalValue: true, paymentMethod: true, recipientCnpjCpf: true, createdAt: true },
  });
  res.json({
    store: { code: store.code, name: store.name, fiscalIssuerId: store.fiscalIssuerId },
    sales: sales.map((s) => ({
      id: s.id,
      hora: new Date(s.createdAt).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza' }),
      total: s.totalAmount, discount: s.discount, tcUsed: s.tcUsed, paymentMethod: s.paymentMethod, status: s.status, note: s.note,
      items: s.items.map((i) => ({ name: i.product?.name || i.productName, sku: i.product?.sku, ncm: i.product?.ncm, size: i.productSize?.size || i.size, ean: i.productSize?.barcode, qty: i.quantity, unitPrice: i.unitPrice, totalPrice: i.totalPrice })),
      fiscal: docs.filter((d) => d.saleId === s.id),
    })),
  });
}

async function emit(req, res) {
  const b = req.body || {};
  if (!b.saleId || !b.customer || !b.customer.cpfCnpj) return res.status(400).json({ error: 'saleId e customer obrigatórios' });
  const sale = await prisma.sale.findUnique({ where: { id: b.saleId }, include: { items: { include: { product: true, productSize: true } } } });
  if (!sale) return res.status(404).json({ error: 'venda não achada' });
  const store = await prisma.store.findUnique({ where: { id: sale.storeId } });
  if (!store?.fiscalIssuerId) return res.status(400).json({ error: 'loja sem emissor' });
  const items = sale.items.map((si) => ({
    sku: si.product?.sku || si.productId,
    name: si.product?.name || si.productName,
    ncm: (si.product?.ncm && /^\d{8}$/.test(si.product.ncm)) ? si.product.ncm : '64041100',
    cfop: '5102',
    unidade: si.product?.unidade || 'UN',
    qty: si.quantity,
    unitPrice: si.unitPrice,
    ean: si.productSize?.barcode && /^\d{8,14}$/.test(si.productSize.barcode) ? si.productSize.barcode : null,
  }));
  const sum = items.reduce((a, i) => a + i.qty * i.unitPrice, 0);
  const plan = { issuerId: store.fiscalIssuerId, saleId: sale.id, items, customer: b.customer, payment: { tPag: b.tPag || '17', valor: sale.totalAmount, modFrete: 9 }, sum, total: sale.totalAmount };
  if (b.dryRun) return res.json({ dryRun: true, plan });
  if (Math.abs(sum - sale.totalAmount) > 0.01) return res.status(409).json({ error: 'soma dos itens difere do total da venda', plan });
  const fakeReq = { body: { issuerId: plan.issuerId, saleId: plan.saleId, items, customer: b.customer, payment: plan.payment, natOp: 'VENDA DE MERCADORIA' }, userRole: 'admin', userId: sale.sellerId, query: {}, params: {}, headers: {} };
  return routeHandler('post', '/emit-nfe55')(fakeReq, res);
}

async function danfe(req, res) {
  const fakeReq = { params: { id: String(req.query.id || '') }, userRole: 'admin', query: {}, headers: {} };
  return routeHandler('get', '/documents/:id/danfe')(fakeReq, res);
}

module.exports = { find, emit, danfe };
