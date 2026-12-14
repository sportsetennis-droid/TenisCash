const assert = require('node:assert/strict');
const { calculateRankingCommissions, commissionWindow, isSportsClothing, clothingCents } = require('../src/services/rankingCommission');
const start = new Date('2026-09-01T03:00:00Z');
const end = new Date('2026-10-01T03:00:00Z');
function sale(total, clothes, extra = {}) {
  return { sellerId: 'seller', storeId: 'a', createdAt: '2026-09-11T15:00:00Z', totalAmount: total,
    items: [{ totalPrice: clothes, brand: 'Sports & Tennis', category: 'Vestuário' },
      { totalPrice: total - clothes, brand: 'Nike', category: 'roupa' }], ...extra };
}
const calc = (sales, options = {}) => calculateRankingCommissions(sales, { start, end, ...options }).get('seller');
let row = calc([sale(50000, 20000)]);
assert.equal(row.baseAmount, 500);
assert.equal(row.at50kAmount, 1000);
assert.equal(row.clothingBaseAmount, 200);
assert.equal(row.at20kClothingAmount, 800);
assert.equal(row.earnedAmount, 1400);
assert.equal(row.totalAt1Percent, 500);
assert.equal(row.totalAt2And4Percent, 1400);
assert.equal(calc([sale(10000, 2000)]).totalAt2And4Percent, 240);
assert.equal(calc([sale(10000, 0)]).totalAt2And4Percent, 200);
assert.equal(calc([sale(10000, 10000)]).totalAt2And4Percent, 400);
assert.equal(row.months[0].generalReached, true);
assert.equal(row.months[0].clothingReached, true);
assert.equal(calc([sale(19999, 5000)]).earnedAmount, 199.99);
assert.equal(calc([sale(20000, 5000)]).earnedAmount, 400);
assert.equal(calc([sale(49999, 19999)]).earnedAmount, 999.98);
assert.equal(calc([sale(50000, 19999)]).earnedAmount, 1000);
assert.equal(calc([sale(30000, 20000)]).earnedAmount, 1000);
assert.equal(calc([sale(0, 0)]).earnedAmount, 0);
assert.equal(calc([sale(30000, 10000), sale(30000, 10000, {status:'canceled'})]).earnedAmount, 600);
assert.equal(calc([sale(15000, 10000), sale(15000, 10000, {status:'canceled'})]).earnedAmount, 150);
assert.equal(calc([sale(50000, 20000), sale(90000, 50000, {sellerId:'other'})]).earnedAmount, 1400);

// A meta é mensal e acompanha o vendedor entre lojas; o recorte diário só muda a base exibida.
row = calc([sale(40000, 15000, {storeId:'b', createdAt:'2026-09-02T15:00:00Z'}), sale(10000, 5000)],
  {start: new Date('2026-09-11T03:00:00Z'), end: new Date('2026-09-12T03:00:00Z'), storeId:'a'});
assert.equal(row.earnedAmount, 300);
assert.equal(row.baseAmount, 100);
assert.equal(row.months[0].salesAmount, 50000);
// Dois meses abaixo da meta não atingem a faixa somando seus valores.
row = calc([sale(15000, 5000), sale(15000, 5000, {createdAt:'2026-08-15T15:00:00Z'})],
  {start:new Date('2026-08-01T03:00:00Z')});
assert.equal(row.earnedAmount, 300);
assert.equal(row.months.every(m => !m.generalReached && !m.clothingReached), true);
const discounted = sale(1000, 400); discounted.totalAmount = 800;
assert.equal(clothingCents(discounted), 32000);
assert.equal(calc([discounted]).clothingBaseAmount, 3.2);
assert.equal(calc([discounted]).clothingItems[0].amount, 320);
const multipleItems = sale(10, 10, {items:[1,1,1].map((n,i)=>({id:String(i),productName:'Camiseta '+i,quantity:1,totalPrice:n,brand:'Sports & Tennis',category:'roupa'}))});
row = calc([multipleItems]);
assert.equal(row.clothingItems.reduce((sum,i)=>sum+Math.round(i.amount*100),0), 1000);
assert.equal(row.clothingItems.length, 3);
assert.equal(calc([sale(10,10),sale(30,30,{status:'canceled'})]).clothingItems.length,1);
assert.equal(isSportsClothing({brand:'Sports & Tennis', category:'tênis'}), false);
assert.equal(isSportsClothing({brand:'Nike', category:'roupa'}), false);
assert.equal(isSportsClothing({brand:'Sports e Tennis', category:'Roupas'}), true);
assert.equal(isSportsClothing({brand:'Sports & Tennis', category:null, product:{category:'Vestuário'}}), true);
assert.equal(isSportsClothing({brand:'Nike', category:'roupa', product:{brand:'Sports & Tennis'}}), false);
const window = commissionWindow(new Date('2026-09-01T02:59:59Z'), new Date('2026-10-01T03:00:00Z'));
assert.equal(window.start.toISOString(), '2026-08-01T03:00:00.000Z');
assert.equal(window.end.toISOString(), '2026-10-01T03:00:00.000Z');
console.log('PASS: 1%, 2%, 4%, exact thresholds, no double counting, monthly goals, stores, discounts and clothing classification');

// Campanha de meias: meia e meião de qualquer marca, valor com o desconto da venda rateado.
{ const sockSale = { sellerId: 'seller', storeId: 'a', createdAt: '2026-09-11T15:00:00Z', totalAmount: 90, items: [
  { productName: 'Meia Lupo AM Sport', quantity: 2, totalPrice: 40, brand: 'LUPO', category: 'Acessórios' },
  { productName: 'MEIÃO UMBRO CLASSIC', quantity: 1, totalPrice: 20, brand: 'UMBRO' },
  { productName: 'CAMISETA MEIA MANGA', quantity: 1, totalPrice: 40, brand: 'X' }] };
  const r = calc([sockSale]);
  assert.equal(r.socksQuantity, 3);
  assert.equal(r.socksAmount, 54);
  assert.equal(r.socksItems.length, 2);
  assert.equal(r.socksItems.reduce((s, i) => s + i.amount, 0), 54);
  assert.equal(calc([{ ...sockSale, status: 'canceled' }, sale(100, 0)]).socksQuantity, 0);
  assert.equal(calc([sockSale], { start: new Date('2026-09-12T03:00:00Z') }).socksQuantity, 0); }
console.log('PASS campanha de meias');

// Contagem das roupas Sports & Tennis: mesma leitura das meias (peças e valor com desconto rateado).
{ const s = { sellerId: 'seller', storeId: 'a', createdAt: '2026-09-11T15:00:00Z', totalAmount: 90, items: [
  { productName: 'Camiseta S&T', quantity: 2, totalPrice: 40, brand: 'Sports & Tennis', category: 'Roupas' },
  { productName: 'Short S&T', quantity: 1, totalPrice: 20, brand: 'Sports & Tennis', category: 'Vestuário' },
  { productName: 'Camiseta Nike', quantity: 1, totalPrice: 40, brand: 'Nike', category: 'Roupas' }] };
  const r = calc([s]);
  assert.equal(r.clothingQuantity, 3);
  assert.equal(r.clothingSalesAmount, 54);
  const outra = { ...s, id: 'n', items: [{ productName: 'Tênis', quantity: 1, totalPrice: 90, brand: 'Nike', category: 'Tênis' }] };
  assert.equal(calc([{ ...s, status: 'canceled' }, outra]).clothingQuantity, 0);
  assert.equal(calc([s], { start: new Date('2026-09-12T03:00:00Z') }).clothingQuantity, 0); }
console.log('PASS contagem de roupas Sports & Tennis');
