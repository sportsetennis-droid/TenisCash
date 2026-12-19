'use strict';

// Código sem tamanho no cadastro (Adidas T-<EAN>): a transferência/recebimento
// não trava mais; o vendedor digita o tamanho da etiqueta (dono 19/12).
// PostgreSQL real e local, como os demais testes de transferência.
const assert = require('node:assert/strict');
const { randomUUID, randomInt } = require('node:crypto');
const url = process.env.TRANSFER_TEST_DATABASE_URL;
if (!url || !['postgres:', 'postgresql:'].includes(new URL(url).protocol)
  || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
  throw Error('Use an isolated local TRANSFER_TEST_DATABASE_URL');
}
process.env.DATABASE_URL = url;
const { PrismaClient } = require('@prisma/client');
const service = require('../src/services/scanActionTransfers');
const { normalizarTamanhoDigitado } = require('../src/services/tamanhoRoupa');
const db = new PrismaClient({ datasources: { db: { url } } });

function ean() {
  const digits = '28' + String(randomInt(0, 10000000000)).padStart(10, '0');
  const sum = [...digits].reduce((n, d, index) => n + Number(d) * (index % 2 ? 3 : 1), 0);
  return digits + ((10 - sum % 10) % 10);
}
async function rejects(promise, pattern) {
  await assert.rejects(promise, error => { assert.match(error.message, pattern); return true; });
}

(async () => {
  for (const [typed, expected] of [['L', 'G'], ['xl', 'GG'], ['S', 'P'], ['XS', 'PP'], ['M', 'M'], ['BR 38', '38'], ['40/41', '40/41'], ['8a', '8A'], ['U', 'Único']]) {
    assert.equal(normalizarTamanhoDigitado(typed), expected, typed);
  }
  for (const typed of ['2XL', 'XXL', '3XL', 'US 10', '99', '', 'abc']) assert.equal(normalizarTamanhoDigitado(typed), null, typed);

  const suffix = randomUUID();
  const store = await db.store.create({ data: { name: 'Size pending ' + suffix, code: 'SP-' + suffix } });
  const seller = await db.user.create({ data: { name: 'Seller', phone: 'sp-' + suffix, pin: 'isolated-test', role: 'seller', storeId: store.id } });
  const codes = [ean(), ean(), ean(), ean()];
  const adidas = await db.product.create({ data: { name: 'CAMI ESSENTIALS P/G', sku: 'SP-A-' + suffix, brand: 'ADIDAS', category: 'roupas', price: 200, costPrice: 50,
    sizes: { create: [{ size: 'T-' + codes[0], barcode: codes[0], stock: 3 }, { size: 'G', barcode: codes[1], stock: 1 },
      { size: 'M', barcode: codes[2], stock: 2, sizeConfirmedAt: new Date() }, { size: 'T-' + codes[3], barcode: codes[3], stock: 1 }] } }, include: { sizes: true } });
  const other = [ean(), ean()];
  const lupo = await db.product.create({ data: { name: 'MEIA LUPO', sku: 'SP-L-' + suffix, brand: 'LUPO', category: 'acessorios', price: 40, costPrice: 10,
    sizes: { create: [{ size: 'T-' + other[0], barcode: other[0], stock: 2 }, { size: 'G', barcode: other[1], stock: 2 }] } } });
  const byCode = async code => db.productSize.findFirst({ where: { barcode: code } });
  const outsiderStore = await db.store.create({ data: { name: 'Other ' + suffix, code: 'SPO-' + suffix } });
  const conf = input => service.confirmSize(db, seller, { storeId: store.id, ...input });
  await rejects(service.confirmSize(db, seller, { barcode: codes[0], size: 'M' }), /Selecione a loja/);
  await rejects(service.confirmSize(db, seller, { storeId: outsiderStore.id, barcode: codes[0], size: 'M' }), /não está vinculada/);

  // 1) lookup não trava: devolve a peça marcada como "sem tamanho".
  const look = await service.lookup(db, seller, { barcode: codes[0] });
  assert.equal(look.sizePending, true); assert.equal(look.product.sizePending, true); assert.equal(look.requiresSizeConfirmation, true);

  // 2) inválido / tamanho já confirmado em outro código → recusa, nada muda.
  await rejects(conf({ barcode: codes[0], size: '2XL' }), /Tamanho inválido/);
  await rejects(conf({ barcode: codes[0], size: 'M' }), /já está em outro código/);
  assert.equal((await byCode(codes[0])).size, 'T-' + codes[0]);

  // 3) "L" da etiqueta vira G; o G não confirmado (chute) do outro código volta a pendente.
  const done = await conf({ barcode: codes[0], size: 'L' });
  assert.equal(done.size, 'G');
  const confirmed = await byCode(codes[0]);
  assert.equal(confirmed.size, 'G'); assert.ok(confirmed.sizeConfirmedAt);
  assert.equal((await byCode(codes[1])).size, 'T-' + codes[1]);
  assert.equal((await byCode(codes[2])).size, 'M');
  assert.equal((await db.adminAction.count({ where: { action: 'scan-size-confirm', adminId: seller.id } })), 1);

  // 3b) outro código com o mesmo tamanho em transferência em trânsito: não remaneja.
  const ghost = await db.productSize.create({ data: { productId: adidas.id, size: 'GG', barcode: ean(), stock: 1 } });
  const travel = await db.productSize.create({ data: { productId: adidas.id, size: 'T-x', barcode: ean(), stock: 1 } });
  const transfer = await db.stockTransfer.create({ data: { code: randomInt(100000000, 999999999), fromStoreId: store.id, toStoreId: outsiderStore.id, status: 'in_transit', createdById: seller.id,
    items: { create: [{ productSizeId: ghost.id, quantity: 1, size: 'GG' }] } } });
  await rejects(conf({ barcode: travel.barcode, size: 'XL' }), /em transferência/);
  assert.equal((await byCode(ghost.barcode)).size, 'GG');
  await db.stockTransfer.delete({ where: { id: transfer.id } });

  // 4) confirmado não é sobrescrito; repetir o mesmo tamanho é aceito sem mudar nada.
  await rejects(conf({ barcode: codes[0], size: 'GG' }), /já tem o tamanho G/);
  assert.equal((await conf({ barcode: codes[0], size: 'G' })).already, true);

  // 5) depois de gravado, o lookup volta normal (sem pendência).
  const after = await service.lookup(db, seller, { barcode: codes[0] });
  assert.ok(!after.sizePending); assert.equal(after.product.size, 'G');

  // 6) outra marca: tamanho igual em outro código não é chute → conflito, nada muda.
  await rejects(conf({ barcode: other[0], size: 'L' }), /já está em outro código/);
  assert.equal((await byCode(other[1])).size, 'G');
  assert.equal((await byCode(other[0])).size, 'T-' + other[0]);

  // 7) produto inativo continua travado no lookup.
  await db.product.update({ where: { id: adidas.id }, data: { active: false } });
  await rejects(service.lookup(db, seller, { barcode: codes[3] }), /inativo/);

  await db.adminAction.deleteMany({ where: { adminId: seller.id } });
  await db.productSize.deleteMany({ where: { productId: { in: [adidas.id, lupo.id] } } });
  await db.product.deleteMany({ where: { id: { in: [adidas.id, lupo.id] } } });
  await db.user.delete({ where: { id: seller.id } }); await db.store.deleteMany({ where: { id: { in: [store.id, outsiderStore.id] } } });
  console.log('PASS: código sem tamanho é identificado, o vendedor grava o tamanho da etiqueta (L→G), confirmado não é sobrescrito, chute Adidas volta a pendente, outra marca dá conflito.');
  await db.$disconnect();
})().catch(async error => { console.error(error); await db.$disconnect(); process.exit(1); });
