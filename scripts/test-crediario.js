const assert = require('assert');
const { schedule, addMonths, summarize, cardNumber } = require('../src/services/crediario');
assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
assert.equal(addMonths('2026-12-15', 1), '2027-01-15');
assert.equal(addMonths('2026-12-15', 0), '2026-12-15');
let p = schedule(10000, 3, '2027-01-10');
assert.deepEqual(p.map((x) => x.amountCents), [3334, 3333, 3333]);
assert.deepEqual(p.map((x) => x.dueDate), ['2027-01-10', '2027-02-10', '2027-03-10']);
assert.equal(p.reduce((s, x) => s + x.amountCents, 0), 10000);
assert.equal(schedule(4990, 1, '2027-01-10')[0].amountCents, 4990);
assert.throws(() => schedule(0, 1, '2027-01-10'));
assert.throws(() => schedule(100, 0, '2027-01-10'));
assert.throws(() => schedule(10000, 5, '2027-01-10'));
assert.throws(() => schedule(100, 2, '10/01/2027'));
const s = summarize({ limitCents: 50000 }, [
  { amountCents: 10000, paidCents: 10000, dueDate: '2026-11-10' },
  { amountCents: 10000, paidCents: 4000, dueDate: '2026-12-10' },
  { amountCents: 10000, paidCents: 0, dueDate: '2027-01-10' }], '2026-12-15');
assert.deepEqual([s.usedCents, s.availableCents, s.overdueCents, s.overdueCount], [16000, 34000, 6000, 1]);
assert.deepEqual(s.nextDue, { dueDate: '2026-12-10', amountCents: 6000 });
assert.equal(summarize({ limitCents: 1000 }, [{ amountCents: 5000, paidCents: 0, dueDate: '2027-01-01' }], '2026-12-15').availableCents, 0);
assert.equal(cardNumber(7), 'ST 000007');
console.log('PASS cartão crediário');

// Auditoria 15/12: valor no formato brasileiro, parcela mínima e data que existe.
{ process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://x:x@localhost:5432/x';
  const { cents } = require('../src/routes/crediario');
  assert.deepEqual(['500', '49,90', '1.500', '1.234,56', 'R$ 1.500,00', '1.15', '12.5'].map(cents), [50000, 4990, 150000, 123456, 150000, 115, 1250]);
  for (const bad of ['1,234.56', 'abc', '-5', '1.50.0', '99999999']) assert.ok(Number.isNaN(cents(bad)), bad);
  assert.equal(cents(''), null); assert.equal(cents(' '), null); assert.equal(cents(undefined), null);
  assert.throws(() => schedule(200, 3, '2027-01-10'));
  assert.throws(() => schedule(1000, 2, '2026-02-31'));
  assert.equal(schedule(300, 3, '2027-01-10').length, 3); }
console.log('PASS auditoria do cartão');
