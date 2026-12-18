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

// Agenda (dono 18/12/2026): o dia girado vira atividade da equipe; zerou → sai.
(async () => {
  const { syncAgenda } = require('../src/services/roleta');
  let day = null; const store = {};
  const prisma = {
    $executeRawUnsafe: async () => 0, $executeRaw: async () => 0,
    $queryRaw: async (strings) => (strings.join('?').includes('FROM "RouletteDay"') && day ? [day] : []),
    user: { findUnique: async ({ where }) => ({ name: { amb: 'Elias Gomes', ven: 'Pedro Lima' }[where.id] }) },
    store: { findUnique: async () => ({ name: 'Praia do Bessa' }) },
    agendaActivity: {
      upsert: async ({ where, create, update }) => { store[where.id] = store[where.id] ? { ...store[where.id], ...update } : create; },
      deleteMany: async ({ where }) => { delete store[where.id]; },
    },
  };
  const base = { day: '2026-12-18', ambassadorId: 'amb', status: 'girado', sliceKey: 'valor', challenge: 'Maior valor em uma única venda', prize: 'Energético 250 ml',
    spunAt: new Date('2026-12-18T17:14:00Z'), spunBy: 'embaixador', cutoffAt: new Date('2026-12-19T01:00:00Z'), closedAt: null, winnerSellerId: null };
  day = { ...base };
  await syncAgenda(prisma, '2026-12-18');
  let a = store['roleta-2026-12-18'];
  assert.ok(a && a.title.includes('Maior valor') && a.note.includes('Elias Gomes (embaixador) às 14:14') && a.note.includes('até 22:00') && !a.done && a.sellerId === null);
  ok('girou → entra na agenda da equipe', () => {});
  day = { ...base, status: 'fechado', closedAt: new Date(), winnerSellerId: 'ven', winnerStoreId: 'L', winnerValue: 899.9 };
  await syncAgenda(prisma, '2026-12-18');
  a = store['roleta-2026-12-18'];
  assert.ok(a.title.includes('Pedro Lima venceu') && a.note.includes('Praia do Bessa') && a.note.includes('não entregue') && !a.done);
  ok('fechou → vencedor na agenda', () => {});
  day = { ...day, deliveredAt: new Date('2026-12-19T12:00:00Z') };
  await syncAgenda(prisma, '2026-12-18');
  assert.ok(store['roleta-2026-12-18'].done && store['roleta-2026-12-18'].note.includes('entregue em 2026-12-19 09:00'));
  ok('prêmio entregue → feito', () => {});
  day = { ...base, spunAt: null, status: 'sorteado' };
  await syncAgenda(prisma, '2026-12-18');
  assert.ok(!store['roleta-2026-12-18']);
  ok('zerou → sai da agenda', () => {});
  console.log(`PASS ${pass} testes da roleta (com agenda)`);
})().catch((e) => { console.error(e); process.exit(1); });

// Resultado no grupo (dono 18/12/2026: "Tem q mandar no grupo").
(async () => {
  const path = require('path');
  const sent = [];
  require.cache[require.resolve(path.join(__dirname, '../src/whatsapp'))] = { exports: { sendEvolutionRaw: async (jid, text) => { sent.push({ jid, text }); return { ok: true }; } } };
  const { postResultToGroup, resultText } = require('../src/services/roleta');
  let day = { day: '2026-12-18', challenge: 'Maior valor em uma única venda', prize: 'Energético 250 ml', sliceKey: 'valor', closedAt: null,
    winnerSellerId: 'ven', winnerStoreId: 'L', winnerValue: 899.9 };
  const marks = [];
  const prisma = {
    $executeRawUnsafe: async () => 0,
    $executeRaw: async (strings, ...v) => { if (strings.join('?').includes('"notes"')) marks.push(JSON.parse(v[0])); return 1; },
    $queryRaw: async (strings) => (strings.join('?').includes('FROM "RouletteDay"') ? [day] : []),
    user: { findMany: async () => [{ id: 'ven', name: 'Pedro Lima' }] },
    store: { findMany: async () => [{ id: 'L', name: 'Sports & Tennis Praia do Bessa' }] },
  };
  const r0 = await postResultToGroup(prisma, '2026-12-18');
  assert.ok(!r0.ok && sent.length === 0);
  console.log('  ok dia aberto não manda');
  day = { ...day, closedAt: new Date() };
  const r1 = await postResultToGroup(prisma, '2026-12-18');
  assert.ok(r1.ok && sent.length === 1 && sent[0].jid.endsWith('@g.us'));
  assert.ok(sent[0].text.includes('Roleta do dia 18/12') && sent[0].text.includes('*Pedro Lima* (Sports & Tennis Praia do Bessa)') && sent[0].text.includes('Energético 250 ml'));
  assert.ok(marks.length === 1 && marks[0].grupo.ok === true);
  console.log('  ok fechou → resultado no grupo (e marca enviado)');
  const t = await resultText(prisma, { ...day, winnerSellerId: null });
  assert.ok(t.includes('Ninguém pontuou') && t.includes('18/12'));
  console.log('  ok sem vencedor → texto "ninguém pontuou"');
  process.env.ROLETA_GRUPO = 'off';
  const r2 = await postResultToGroup(prisma, '2026-12-18');
  assert.ok(!r2.ok && sent.length === 1);
  console.log('  ok ROLETA_GRUPO=off não manda');
  console.log('PASS testes do grupo');
})().catch((e) => { console.error(e); process.exit(1); });
