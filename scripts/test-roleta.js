// Teste do placar da Roleta do dia (sem banco): node scripts/test-roleta.js
const assert = require('assert');
const { scoreboard, isPair, describe } = require('../src/services/roleta');
const t = (h) => new Date(`2026-12-18T${h}:00-03:00`);
const it = (category, quantity, productName = category) => ({ category, quantity, productName, totalPrice: 10 });
const sales = [
  { id: 's1', sellerId: 'A', storeId: 'L1', createdAt: t('10:00'), totalAmount: 500, items: [it('Tênis', 2), it('Acessórios', 1, 'Meia Lupo')] },
  { id: 's2', sellerId: 'B', storeId: 'L2', createdAt: t('11:00'), totalAmount: 500, items: [it('Chuteiras', 1), it('Tênis', 1), it('Roupas', 3)] },
  { id: 's3', sellerId: 'C', storeId: 'L3', createdAt: t('09:30'), totalAmount: 900, items: [it('Roupas', 1), it('INSUMO', 9, 'Sacola')] },
  { id: 's4', sellerId: 'A', storeId: 'L1', createdAt: t('15:00'), totalAmount: 50, items: [it('Acessórios', 2, 'KIT MEIAO UMBRO')] },
  { id: 's5', sellerId: 'C', storeId: 'L3', createdAt: t('12:00'), totalAmount: 30, items: [it('Acessórios', 3, 'Meia Puma')] },
];
let pass = 0;
const ok = (name, fn) => { fn(); pass++; console.log('  ok', name); };
ok('pares: empate em 2 pares vence quem vendeu primeiro', () => {
  const b = scoreboard(sales, 'pares');
  assert.deepStrictEqual(b.map((r) => [r.sellerId, r.value]), [['A', 2], ['B', 2]]);
});
ok('valor: maior venda única', () => assert.strictEqual(scoreboard(sales, 'valor')[0].sellerId, 'C'));
ok('valor: empate de valor vence o mais cedo', () => { const b = scoreboard(sales, 'valor'); assert.deepStrictEqual(b.slice(1, 3).map((r) => r.sellerId), ['A', 'B']); });
ok('peças: insumo não conta', () => { const b = scoreboard(sales, 'pecas'); assert.deepStrictEqual(b.map((r) => [r.sellerId, r.value]), [['B', 5], ['A', 3], ['C', 3]]); });
ok('meias: soma do dia; empate vence quem chegou primeiro ao total', () => {
  const b = scoreboard(sales, 'meias');
  assert.deepStrictEqual(b.map((r) => [r.sellerId, r.value]), [['C', 3], ['A', 3]]);
});
ok('"camiseta meia manga" não é meia', () => assert.strictEqual(scoreboard([{ id: 'x', sellerId: 'Z', createdAt: t('10:00'), totalAmount: 1, items: [it('Roupas', 4, 'Camiseta meia manga')] }], 'meias').length, 0));
ok('par reconhece categoria e nome', () => { assert.ok(isPair({ category: 'Tênis' })); assert.ok(isPair({ category: null, productName: 'TENIS NIKE' })); assert.ok(!isPair({ category: 'Sandálias' })); });
ok('texto do resultado', () => assert.strictEqual(describe('pares', 3), '3 pares de tênis/chuteira numa venda'));
console.log(`PASS ${pass} testes da roleta`);
