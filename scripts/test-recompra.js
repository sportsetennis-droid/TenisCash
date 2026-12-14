const assert = require('node:assert/strict');
const { classify, addDays } = require('../src/services/recompra');
const { calculateRankingCommissions } = require('../src/services/rankingCommission');
const { computeOn } = require('../src/services/payroll/commission');
const cfg = { pct: 3, days: 60, startDay: '2026-12-14', countBefore: true };
const at = (day, h = 15) => new Date(`${day}T${String(h).padStart(2, '0')}:00:00Z`);
const S = (id, day, extra = {}) => ({ id, sellerId: 'v1', customerUserId: 'c1', createdAt: at(day), status: 'completed', totalAmount: 100, ...extra });
const kinds = (sales, c = cfg) => { const r = classify(sales, c); return sales.map((s) => r.bySale.get(s.id) || null); };

// Compra, recompra dentro de 60 dias, e a seguinte abre ciclo novo.
assert.deepEqual(kinds([S('a', '2026-12-14'), S('b', '2026-12-20'), S('c', '2026-12-22'), S('d', '2027-01-05')]), ['COMPRA', 'RECOMPRA', 'COMPRA', 'RECOMPRA']);
// O prazo começa no dia seguinte: segunda compra no mesmo dia não é recompra e não fecha o ciclo.
assert.deepEqual(kinds([S('a', '2026-12-14', { createdAt: at('2026-12-14', 13) }), S('b', '2026-12-14', { createdAt: at('2026-12-14', 20) }), S('c', '2026-12-15')]), ['COMPRA', 'COMPRA', 'RECOMPRA']);
// Dia 60 ainda vale; dia 61 venceu e volta a ser compra.
assert.equal(addDays('2026-12-14', 60), '2027-02-12');
assert.deepEqual(kinds([S('a', '2026-12-14'), S('b', '2027-02-12')]), ['COMPRA', 'RECOMPRA']);
assert.deepEqual(kinds([S('a', '2026-12-14'), S('b', '2027-02-13'), S('c', '2027-02-14')]), ['COMPRA', 'COMPRA', 'RECOMPRA']);
// Venda 21h de Fortaleza (00h UTC do dia seguinte) conta no dia local.
assert.deepEqual(kinds([S('a', '2026-12-14'), S('b', '2026-12-15', { createdAt: new Date('2026-12-15T02:30:00Z') })]), ['COMPRA', 'COMPRA']);
// Cancelada não conta nem abre prazo; sem cadastro fica fora.
assert.deepEqual(kinds([S('a', '2026-12-14', { status: 'canceled' }), S('b', '2026-12-16')]), [null, 'COMPRA']);
assert.deepEqual(kinds([S('a', '2026-12-14', { customerUserId: null }), S('b', '2026-12-16')]), [null, 'COMPRA']);
// Carteira é por vendedor: outro vendedor vendendo ao mesmo cliente não é recompra.
assert.deepEqual(kinds([S('a', '2026-12-14'), S('b', '2026-12-16', { sellerId: 'v2' }), S('c', '2026-12-18')]), ['COMPRA', 'COMPRA', 'RECOMPRA']);
// Antes do início ninguém ganha recompra, mas a última compra abre o prazo.
assert.deepEqual(kinds([S('a', '2026-11-01'), S('b', '2026-11-20'), S('c', '2026-12-15')]), ['COMPRA', 'COMPRA', 'RECOMPRA']);
assert.deepEqual(kinds([S('a', '2026-10-01'), S('c', '2026-12-15')]), ['COMPRA', 'COMPRA']); // prazo da compra antiga venceu
assert.deepEqual(kinds([S('b', '2026-11-20'), S('c', '2026-12-15')], { ...cfg, countBefore: false }), ['COMPRA', 'COMPRA']);
// Ciclo aberto e prazo.
{ const r = classify([S('a', '2026-12-14'), S('b', '2026-12-20'), S('c', '2026-12-22')], cfg).cycles.get('v1|c1');
  assert.equal(r.open.day, '2026-12-22'); assert.equal(r.open.deadline, '2027-02-20'); assert.equal(r.recompras, 1); }
assert.equal(classify([S('a', '2026-12-14'), S('b', '2026-12-20')], cfg).cycles.get('v1|c1').open, null);
console.log('PASS ciclo de recompra');

// Ranking: recompra paga 3%; roupa S&T batendo 20k continua a 4%.
{ const start = new Date('2026-12-01T03:00:00Z'), end = new Date('2027-01-01T03:00:00Z');
  const sale = (id, total, clothes) => ({ id, sellerId: 'v1', storeId: 'a', createdAt: at('2026-12-16'), totalAmount: total,
    items: [{ id: id + '1', totalPrice: clothes, quantity: 1, brand: 'Sports & Tennis', category: 'Roupas' }, { id: id + '2', totalPrice: total - clothes, quantity: 1, brand: 'Nike', category: 'Tênis' }] });
  const calc = (sales, ids) => calculateRankingCommissions(sales, { start, end, recompraSaleIds: ids }).get('v1');
  const plain = calc([sale('x', 1000, 0), sale('y', 500, 0)], null);
  assert.equal(plain.recompraCount, 0); assert.equal(plain.totalAt1Percent, 15); assert.equal(plain.earnedAmount, 15);
  const r = calc([sale('x', 1000, 0), sale('y', 500, 0)], new Set(['y']));
  assert.equal(r.recompraCount, 1); assert.equal(r.recompraSalesAmount, 500); assert.equal(r.recompraAmount, 15);
  assert.equal(r.totalAt1Percent, 25);       // 1000 × 1% + 500 × 3%
  assert.equal(r.totalAt2And4Percent, 35);   // 1000 × 2% + 500 × 3%
  assert.equal(r.earnedAmount, 25);
  const big = calc([sale('x', 30000, 25000), sale('y', 1000, 400)], new Set(['y']));
  assert.equal(big.earnedAmount, 1134);      // roupa 25.400 × 4% + geral 5.000 × 2% (passou de 20 mil) + recompra geral 600 × 3%
  assert.equal(big.totalAt2And4Percent, 1134); // 25.400 × 4% + 5.000 × 2% + 600 × 3%
}
console.log('PASS recompra no ranking');

// Contracheque: recompra sai da base geral e paga 3%; roupa na regra especial atingida fica na especial.
{ const config = { tiers: [{ aboveCents: 0, pct: 1 }, { aboveCents: 5000000, pct: 2 }],
    special: [{ name: 'Roupas', aboveCents: 2000000, pct: 4, match: { brands: ['Sports & Tennis'] } }] };
  const sale = (total, clothes, recompra) => ({ status: 'completed', totalAmount: total, recompra,
    items: [{ totalPrice: clothes, brand: 'Sports & Tennis', category: 'Roupas' }, { totalPrice: total - clothes, brand: 'Nike', category: 'Tênis' }] });
  let r = computeOn([sale(1000, 0, false), sale(500, 0, true)], config);
  assert.equal(r.generalCommissionCents, 1000); assert.equal(r.recompra.commissionCents, 1500); assert.equal(r.commissionCents, 2500); assert.equal(r.recompra.count, 1);
  r = computeOn([sale(1000, 0, false), sale(500, 0, false)], config);
  assert.equal(r.commissionCents, 1500); assert.equal(r.recompra.commissionCents, 0);
  r = computeOn([sale(30000, 25000, false), sale(1000, 400, true)], config);
  assert.equal(r.commissionCents, 108400);
  r = computeOn([sale(1000, 0, false), sale(500, 0, true)], { ...config, recompra: false });
  assert.equal(r.commissionCents, 1500);
}
console.log('PASS recompra no contracheque');

// Carteira do vendedor (banco simulado).
(async () => {
  const { wallet } = require('../src/services/recompra');
  const sales = [
    { id: 's1', sellerId: 'v1', customerUserId: 'ana', createdAt: at('2026-12-14'), status: 'completed', totalAmount: 300 },
    { id: 's2', sellerId: 'v1', customerUserId: 'bia', createdAt: at('2026-12-14'), status: 'completed', totalAmount: 200 },
    { id: 's3', sellerId: 'v1', customerUserId: 'bia', createdAt: at('2026-12-20'), status: 'completed', totalAmount: 150 },
    { id: 's4', sellerId: 'v1', customerUserId: 'caio', createdAt: at('2026-10-25'), status: 'completed', totalAmount: 90 },
    { id: 's5', sellerId: 'v1', customerUserId: 'duda', createdAt: at('2026-10-01'), status: 'completed', totalAmount: 90 },
  ];
  const prisma = { sale: { findMany: async ({ where }) => sales.filter((s) => where.sellerId.in.includes(s.sellerId) && s.createdAt >= where.createdAt.gte) },
    user: { findMany: async ({ where }) => where.id.in.map((id) => ({ id, name: id.toUpperCase(), phone: '8399999000' + id.length })) } };
  const w = await wallet(prisma, 'v1', { now: at('2026-12-21'), cfg });
  const by = Object.fromEntries(w.clients.map((c) => [c.customerUserId, c]));
  assert.equal(by.ana.status, 'APTO'); assert.equal(by.ana.deadline, '2027-02-12'); assert.equal(by.ana.daysLeft, 53);
  assert.equal(by.bia.status, 'RECOMPROU');
  assert.equal(by.caio.status, 'APTO'); assert.equal(by.caio.daysLeft, 3); // compra antes do início também abre prazo
  assert.equal(by.duda, undefined);                                         // compra fora da janela de 60 dias antes do início
  assert.deepEqual(w.summary, { clients: 3, aptos: 2, ending7: 1, vencidos: 0, monthRecompras: 1, monthAmount: 150, monthCommission: 4.5 });
  assert.equal(w.clients[0].customerUserId, 'caio'); // quem vence primeiro vem primeiro
  const later = await wallet(prisma, 'v1', { now: at('2026-12-25'), cfg });
  assert.equal(later.clients.find((c) => c.customerUserId === 'caio').status, 'VENCIDO');
  console.log('PASS carteira de recompra');
})().catch((e) => { console.error(e); process.exit(1); });

// PIX gerado e não pago não abre prazo nem fecha ciclo (auditoria 14/12).
assert.deepEqual(kinds([S('a', '2026-12-14'), S('b', '2026-12-20', { status: 'pending_payment' }), S('c', '2026-12-20', { createdAt: at('2026-12-20', 16) })]), ['COMPRA', null, 'RECOMPRA']);
assert.deepEqual(kinds([S('a', '2026-12-14', { status: 'pending_payment' }), S('b', '2026-12-20')]), [null, 'COMPRA']);
console.log('PASS só venda paga entra no ciclo');

// Padrão do dono (14/12): compra anterior ao início não abre prazo.
{ const { config } = require('../src/services/recompra');
  assert.equal(config().countBefore, false);
  assert.deepEqual(kinds([S('a', '2026-12-10'), S('b', '2026-12-14'), S('c', '2026-12-16')], config()), ['COMPRA', 'COMPRA', 'RECOMPRA']);
  assert.deepEqual(kinds([S('a', '2026-12-10'), S('b', '2026-12-14')], config()), ['COMPRA', 'COMPRA']); }
console.log('PASS vendas para trás não valem');
