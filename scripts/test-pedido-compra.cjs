'use strict';
// Pedido de compra pelo catálogo: rotas reais + Postgres descartável (DATABASE_URL local).
const assert = require('node:assert/strict');
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(process.env.DATABASE_URL || '')) { console.error('Use só com banco local de teste.'); process.exit(1); }
process.env.JWT_SECRET = process.env.JWT_SECRET || 'ci-somente-teste';
const express = require('express');
const jwt = require('jsonwebtoken');
const { prisma, JWT_SECRET } = require('../src/middleware');
const { STATEMENTS } = require('../src/services/ensureApexSchema');
const s = require('../src/services/pedidoCompra');
const calc = require('../public/pedido-calc');

const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]).toString('base64');
const item = (codigo, extra) => ({ codigo, nome: `PRODUTO ${codigo}`, pdv: 200, grade: '37-39', cores: [{ codigo: '1681', sigla: 'BC-VM-AZ', img: JPG }, { codigo: '9000', sigla: 'PT-HP', img: JPG }], ...extra });

(async () => {
  // regras puras
  assert.deepEqual(s.tamanhos('26-28', 'Calçados'), ['26', '27', '28']);
  assert.deepEqual(s.tamanhos('39-44', 'Meias e meiões'), ['39-44']);
  assert.deepEqual(s.tamanhos('08-10-12', 'Confecções'), ['8', '10', '12']);
  assert.deepEqual(s.tamanhos('XG-XGG', 'Confecções'), ['XG', 'XGG']);
  assert.deepEqual(s.tamanhos(null, 'Bolas'), ['Único']);
  assert.equal(s.corPorExtenso('BC-VM-AZ', 'PENALTY'), 'Branco/Vermelho/Azul');
  assert.equal(s.corPorExtenso('AM FL-PT', 'PENALTY'), 'Amarelo Fluorescente/Preto');
  assert.equal(s.corPorExtenso('PT-HP', 'PENALTY'), null, 'sigla sem prova não vira nome');

  // as tabelas criadas no boot (duas vezes) precisam funcionar como as do schema
  const meus = STATEMENTS.filter((q) => /"Supplier(Catalog|OrderDraft)/.test(q));
  assert.ok(meus.length >= 7);
  for (const t of ['SupplierCatalogImage', 'SupplierCatalogItem', 'SupplierCatalog', 'SupplierOrderDraft']) await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS "${t}"`);
  for (let n = 0; n < 2; n += 1) for (const q of meus) await prisma.$executeRawUnsafe(q);

  const u = (role) => prisma.user.create({ data: { name: `T ${role}`, phone: `pc-${role}-${Date.now()}`, pin: 'x', role } });
  const [adm, cli] = [await u('admin'), await u('client')];
  const app = express();
  app.use(express.json({ limit: '16mb' }));
  app.use('/api/pedido-compra', require('../src/routes/pedidoCompra'));
  const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}/api/pedido-compra`;
  const req = async (who, m, p, b) => {
    const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', ...(who ? { Authorization: `Bearer ${jwt.sign({ userId: who.id }, JWT_SECRET)}` } : {}) }, body: b ? JSON.stringify(b) : undefined });
    return { st: r.status, j: await r.json().catch(() => null) };
  };
  let docs = []; let prod; let store; let sale;
  try {
    assert.equal((await req(null, 'GET', '/catalogos')).st, 401);
    assert.equal((await req(cli, 'GET', '/catalogos')).st, 403);
    assert.equal((await req(cli, 'POST', '/catalogos', {})).st, 403);

    const pacote = { marca: 'Penalty', cnpjRaiz: '61088894', categoria: 'Calçados', itens: [item('124223'), item('124999', { pdv: 100 }), item('675558', { pdv: null, pvl: 11.99, grade: 'ÚNICO' })] };
    for (const ruim of [{ ...pacote, itens: [item('124223'), item('124223')] }, { ...pacote, itens: [item('124223', { pdv: null })] }, { ...pacote, itens: [item('124223', { cores: [] })] }, { ...pacote, itens: [item('124223', { cores: [{ codigo: '1', sigla: 'PT', img: Buffer.from('<svg>').toString('base64') }] })] }]) {
      assert.equal((await req(adm, 'POST', '/catalogos', ruim)).st, 400);
    }
    assert.equal((await req(adm, 'POST', '/catalogos', pacote)).j.produtos, 3);
    assert.equal((await req(adm, 'POST', '/catalogos', { ...pacote, categoria: 'Bolas' })).st, 409, 'código não pula de categoria');
    assert.equal((await req(adm, 'POST', '/catalogos', pacote)).st, 200, 'catálogo novo substitui o antigo');
    assert.equal(await prisma.supplierCatalogImage.count(), 6, 'sem foto órfã');

    // notas: a mais nova manda; transferência e outro fornecedor não contam
    const doc = async (issueDate, docType, issuerCnpj, unitValue, extra) => {
      const d = await prisma.xmlFiscalDocument.create({ data: { issueDate: new Date(issueDate), docType, issuerCnpj, accessKey: `pc${Math.random()}`,
        items: { create: [{ supplierCode: '124223168142', description: 'X 42', ean: '7900000000017', quantity: 2, unitValue, ...extra }] } } });
      docs.push(d.id);
    };
    await doc('2024-01-01', 'entrada', '61088894002909', 70);
    await doc('2026-01-01', 'entrada', '61.088.894/0029-09', 80, { ipiValue: 10 });
    await doc('2026-06-01', 'transferencia', '61088894002909', 1);
    await doc('2026-06-01', 'entrada', '11111111000111', 2);
    store = await prisma.store.create({ data: { code: `PC${Date.now()}`, name: 'Loja teste' } });
    prod = await prisma.product.create({ data: { sku: `pc-${Date.now()}`, name: 'X', brand: 'Penalty', category: 'Tênis', price: 200, sizes: { create: [{ size: '42', barcode: '7900000000017', stock: 2 }] } }, include: { sizes: true } });
    await prisma.storeStock.create({ data: { storeId: store.id, productSizeId: prod.sizes[0].id, stock: 3 } });
    const venda = (status, quantity) => prisma.sale.create({ data: { sellerId: adm.id, totalAmount: 1, status, items: { create: [{ productId: prod.id, productSizeId: prod.sizes[0].id, productName: 'X', brand: 'Penalty', quantity, unitPrice: 1, totalPrice: 1 }] } } });
    sale = [await venda('completed', 4), await venda('cancelled', 9)];

    const cat = (await req(adm, 'GET', '/catalogos/penalty')).j;
    const a = cat.itens.find((i) => i.codigo === '124223');
    assert.equal(a.nota.custo, 85, 'última nota + IPI por peça');
    assert.deepEqual([a.estoque, a.vendidos, a.cores[0].estoque, a.cores[1].estoque], [3, 4, 3, 0]);
    assert.equal(cat.pct['Calçados'], 42.5);
    const f = await fetch(`${base}/foto/${a.cores[0].foto}`);
    assert.equal(f.headers.get('content-type'), 'image/jpeg');
    assert.equal((await fetch(`${base}/foto/xxx`)).status, 404);

    // pedido
    let p = (await req(adm, 'POST', '/catalogos/penalty/pedidos', { nome: 'Natal' })).j;
    const corpo = { versao: p.versao, nome: 'Natal 2', linhas: { '124223|1681': { 37: 2, 99: 5 }, '124999|9000': { 38: 1 }, '675558|1681': { 'Único': 10 }, '000000|1': { 37: 1 } }, precos: {}, pct: {}, desconto: 10 };
    assert.equal((await req(adm, 'PUT', `/pedidos/${p.id}`, { ...corpo, linhas: { '124223|1681': { 37: -1 } } })).st, 400);
    assert.equal((await req(adm, 'PUT', `/pedidos/${p.id}`, { ...corpo, desconto: 99 })).st, 400);
    const r = await req(adm, 'PUT', `/pedidos/${p.id}`, corpo);
    assert.equal(r.st, 200);
    assert.deepEqual(r.j.linhas, { '124223|1681': { 37: 2 }, '124999|9000': { 38: 1 }, '675558|1681': { 'Único': 10 } }, 'tamanho e código fora do catálogo não entram');
    assert.equal((await req(adm, 'PUT', `/pedidos/${p.id}`, corpo)).st, 409, 'outro aparelho não sobrescreve');
    const t = calc.totais(cat.itens, r.j, cat.pct);
    // 2×85 (nota) + 1×42,50 (estimado) + 10×11,99 (lojista) = 332,40 − 10%
    assert.deepEqual([t.pecas, t.produtos, t.bruto, t.total, t.estimado, t.venda], [13, 3, 332.4, 299.16, 38.25, 500]);
    assert.equal(calc.totais(cat.itens, { ...r.j, precos: { 124223: 90 } }, cat.pct).bruto, 342.4, 'preço do representante vence a nota');
    p = (await req(adm, 'GET', '/catalogos/penalty/pedidos')).j.pedidos[0];
    assert.equal(p.nome, 'Natal 2');
    assert.equal((await req(cli, 'DELETE', `/pedidos/${p.id}`)).st, 403);
    assert.equal((await req(adm, 'DELETE', `/pedidos/${p.id}`)).st, 200);
    assert.equal((await req(adm, 'PUT', `/pedidos/${p.id}`, { ...corpo, versao: p.versao })).st, 404);
    const ps = await prisma.productSize.findUnique({ where: { id: prod.sizes[0].id } });
    assert.equal(ps.stock, 2, 'comprado intocado');
    console.log('pedido de compra: ok');
  } finally {
    for (const v of sale || []) { await prisma.saleItem.deleteMany({ where: { saleId: v.id } }); await prisma.sale.delete({ where: { id: v.id } }); }
    if (prod) { await prisma.storeStock.deleteMany({ where: { productSizeId: prod.sizes[0].id } }); await prisma.productSize.deleteMany({ where: { productId: prod.id } }); await prisma.product.delete({ where: { id: prod.id } }); }
    if (store) await prisma.store.delete({ where: { id: store.id } });
    await prisma.xmlFiscalDocument.deleteMany({ where: { id: { in: docs } } });
    await prisma.supplierCatalogImage.deleteMany(); await prisma.supplierCatalogItem.deleteMany(); await prisma.supplierOrderDraft.deleteMany(); await prisma.supplierCatalog.deleteMany();
    await prisma.user.deleteMany({ where: { id: { in: [adm.id, cli.id] } } });
    srv.close(); await prisma.$disconnect();
  }
})().catch((e) => { console.error(e); process.exit(1); });
