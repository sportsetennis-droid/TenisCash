const assert = require('assert');
const e = require('../src/services/escolaInvertido');
// Conteúdo de teste: o questionário de verdade fica no banco.
const content = e.cleanContent({ title: 'T', lead: 'L', scale: ['nunca', 'às vezes', 'sempre'], openQuestion: 'O que mais?', rules: ['r1'],
  sections: [{ key: 'A', title: 'Bloco A', items: [{ n: 1, text: 'item um', metric: 'm1' }, { n: 2, text: 'item dois', metric: 'm2', metricType: 'sn' }] }, { key: 'B', title: 'Bloco B', items: [{ n: 3, text: 'item três' }] }] });
assert.equal(e.itemsOf(content).length, 3);
assert.equal(e.itemsOf(content)[1].metricType, 'sn');
assert.equal(e.itemsOf(content)[2].section, 'Bloco B');
assert.throws(() => e.cleanContent({ sections: [] }), /sem itens/);
assert.throws(() => e.cleanContent({ sections: [{ title: 'x', items: [{ n: 1, text: 'a' }, { n: 1, text: 'b' }] }] }), /repetido/);
assert.throws(() => e.cleanContent({ sections: [{ title: 'x', items: [{ n: 1, text: '' }] }] }), /sem texto/);
// marcas
assert.deepEqual(e.cleanMarks(content, { 1: { v: 2 }, 2: { d: 0, v: null } }), { 1: { v: 2 }, 2: { v: null, d: 0 } });
assert.throws(() => e.cleanMarks(content, { 9: { v: 1 } }), /não existe/);
assert.throws(() => e.cleanMarks(content, { 1: { v: 3 } }), /inválida/);
assert.throws(() => e.cleanMarks(content, { 1: { d: '1' } }), /inválida/);
assert.deepEqual(e.missing(content, { 1: { v: 0, d: 0 }, 2: { v: 1 }, 3: { v: null, d: 2 } }), [2, 3]);
assert.deepEqual(e.missing(content, { 1: { v: 0, d: 2 }, 2: { v: 1, d: 1 }, 3: { v: 2, d: 2 } }), []);
// número ligado
const logs = (a) => a.map((value, i) => ({ day: '2027-01-' + String(i + 1).padStart(2, '0'), value }));
assert.equal(e.trend(logs([]), 'n').direction, null);
assert.equal(e.trend(logs([5]), 'n').direction, null);
assert.deepEqual(e.trend(logs([1, 3]), 'n'), { days: 2, first: 1, last: 3, direction: 'subiu' });
let t = e.trend(logs([1, 1, 1, 1, 1, 1, 1, 9, 9, 9, 5, 5, 5, 5, 5, 5, 5]), 'n');
assert.deepEqual([t.first, t.last, t.direction], [1, 5, 'subiu']);
t = e.trend(logs([1, 1, 0, 0]), 'sn');
assert.deepEqual([t.first, t.last, t.direction], [100, 0, 'caiu']);
assert.equal(e.trend(logs([2, 2, 2, 2]), 'n').direction, 'igual');
// venda: média por dia antes contra durante
let s = e.salesCompare({ startDay: '2027-01-01', closeDay: '2027-01-31', closeSalesCents: 3600000, prev30SalesCents: 3000000, prevMonth: '2026-12', prevMonthSalesCents: 3100000 }, null, '2027-02-10');
assert.deepEqual([s.days, s.beforePerDayCents, s.duringPerDayCents, s.direction], [30, 100000, 120000, 'subiu']);
s = e.salesCompare({ startDay: '2027-01-01', prev30SalesCents: 3000000 }, 450000, '2027-01-06');
assert.deepEqual([s.days, s.duringPerDayCents, s.direction], [5, 90000, 'caiu']);
s = e.salesCompare({ startDay: '2027-01-01', closeDay: '2027-01-01', closeSalesCents: 0, prev30SalesCents: 3000000 }, null, '2027-01-01');
assert.equal(s.direction, null);
assert.equal(e.salesCompare({}, 1, '2027-01-01'), null);
assert.equal(e.addDays('2026-12-15', 30), '2027-01-14');
assert.equal(e.ymd(new Date('2026-12-16T02:30:00Z')), '2026-12-15');
// auditoria 15/12: conteúdo torto não derruba, janela da rodada vale na média
assert.throws(() => e.cleanContent({ sections: [null] }), /sem itens|sem texto/);
s = e.salesCompare({ startDay: '2027-01-01', dueDay: '2027-01-11', prev30SalesCents: 1000000 }, 0, '2027-01-01');
assert.deepEqual([s.beforePerDayCents, s.direction], [100000, null]);
console.log('PASS escola questionário invertido');
