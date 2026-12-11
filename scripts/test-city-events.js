// Teste do calendário de eventos da cidade (sem banco).
//   node scripts/test-city-events.js
const assert = require('assert');
const ce = require('../src/services/cityEvents');
const file = require('../src/data/eventosCidade.json');

let n = 0;
function ok(name, fn) { fn(); n += 1; console.log('  ✓', name); }

ok('carga inicial: toda linha é válida, com chave única e fonte', () => {
  const keys = new Set();
  for (const e of file.eventos) {
    const r = ce.normalize(e);
    assert.ok(!r.error, `${e.key}: ${r.error}`);
    assert.ok(e.key && !keys.has(e.key), `chave repetida ou vazia: ${e.key}`);
    keys.add(e.key);
    assert.ok(e.key.startsWith(e.date), `chave não começa pela data: ${e.key}`);
    assert.ok(/^https?:\/\//.test(e.sourceUrl || ''), `sem fonte: ${e.key}`);
  }
  assert.ok(file.eventos.length >= 30);
});

ok('normalize: recusa dado ruim e não inventa campo', () => {
  assert.ok(ce.normalize({ title: 'X' }).error);
  assert.ok(ce.normalize({ date: '2026-13-01', title: 'X' }).error);
  assert.ok(ce.normalize({ date: '2026-12-13', title: '' }).error);
  assert.ok(ce.normalize({ date: '2026-12-13', title: 'X', startTime: '25:00' }).error);
  assert.ok(ce.normalize({ date: '2026-12-13', title: 'X', region: 'RJ' }).error);
  assert.ok(ce.normalize({ date: '2026-12-13', title: 'X', sourceUrl: 'javascript:alert(1)' }).error);
  assert.ok(ce.normalize({ date: '2026-12-13', endDate: '2026-12-12', title: 'X' }).error);
  const d = ce.normalize({ date: '2026-12-13', title: '  Corrida   X ' }).data;
  assert.strictEqual(d.title, 'Corrida X');
  assert.strictEqual(d.startTime, null);
  assert.strictEqual(d.place, null);
  assert.strictEqual(d.city, null);
  assert.strictEqual(d.region, 'JP');
});

ok('região do vendedor sai da loja', () => {
  assert.strictEqual(ce.regionOfStore({ name: 'Sports & Tennis Rainha da Borborema', city: null }), 'CG');
  assert.strictEqual(ce.regionOfStore({ name: 'Loja X', city: 'Campina Grande' }), 'CG');
  assert.strictEqual(ce.regionOfStore({ name: 'Sports & Tennis Tambiá', city: 'João Pessoa' }), 'JP');
  assert.strictEqual(ce.regionOfStore(null), 'JP');
});

ok('evento com hora vira horário de Fortaleza; sem hora vira dia inteiro', () => {
  const timed = ce.toCalendarEvent({ id: 'a', date: '2026-12-19', endDate: null, title: 'Corrida do Natal', categoryLabel: 'Corrida', startTime: '19:00', place: 'Parque Sólon de Lucena', city: 'João Pessoa' });
  assert.strictEqual(timed.allDay, false);
  assert.strictEqual(timed.start.toISOString(), '2026-12-19T22:00:00.000Z'); // 19:00 em UTC-3
  assert.strictEqual(timed.location, 'Parque Sólon de Lucena, João Pessoa');
  const day = ce.toCalendarEvent({ id: 'b', date: '2026-12-31', endDate: null, title: 'Corrida da Virada', categoryLabel: 'Corrida', startTime: null, place: null, city: null });
  assert.strictEqual(day.allDay, true);
  assert.strictEqual(day.location, null);
  assert.ok(/Horário a confirmar/.test(day.description));
  assert.ok(/Local a confirmar/.test(day.description));
  const period = ce.toCalendarEvent({ id: 'c', date: '2026-12-30', endDate: '2026-12-31', title: 'Réveillon', categoryLabel: 'Show', startTime: null });
  assert.strictEqual(period.allDay, true);
  assert.strictEqual(period.end.toISOString().slice(0, 10), '2027-01-01'); // fim exclusivo
});

ok('.ics: horário de parede certo, dia inteiro e CRLF', () => {
  const events = file.eventos.map((e, i) => ({ id: 'id' + i, ...ce.normalize(e).data, categoryLabel: ce.CATEGORIES[e.category] }));
  const ics = ce.buildIcs(events, { now: new Date('2026-12-11T12:00:00Z'), region: 'JP' });
  assert.ok(ics.startsWith('BEGIN:VCALENDAR'));
  assert.strictEqual((ics.match(/BEGIN:VEVENT/g) || []).length, events.length);
  assert.ok(/DTSTART;TZID=America\/Fortaleza:20261219T190000/.test(ics), 'Corrida do Natal às 19:00 de Fortaleza');
  assert.ok(/DTSTART;VALUE=DATE:20261231/.test(ics), 'evento sem hora é dia inteiro');
  assert.ok(/DTSTAMP:20261211T120000Z/.test(ics));
  assert.ok(!/[^\r]\n/.test(ics), 'toda linha termina em CRLF');
});

console.log(`\n${n} testes do calendário de eventos passaram.`);
