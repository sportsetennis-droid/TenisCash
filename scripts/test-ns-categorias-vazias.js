const assert = require('assert');
const { planejar, rodar } = require('../src/services/nuvemshopCategoriasVazias');
const v = '2026-01-01T00:00:00Z';
const c = (id, handle, parent = null, visibility = 'visible', created_at = v) => ({ id, handle: { pt: handle }, parent, visibility, created_at });
const cats = [c(1, 'tenis'), c(2, 'mulher', 1), c(3, 'corrida', 2), c(4, 'homem', 1), c(5, 'trail', 4), c(6, 'ofertas-placa-01'), c(7, 'x', 6),
  c(8, 'nova', 1, 'visible', new Date().toISOString()), c(9, 'mao', 1, 'hidden'), c(11, 'filha-vazia', 1)];
const prods = [{ id: 1, published: true, categories: [{ id: 4 }] }, { id: 2, published: false, categories: [{ id: 3 }] }, { id: 3, published: true, categories: [12] }, { id: 4, published: true, categories: [9] }];
const ids = (l) => l.map((x) => x.id);
const p = planejar(cats, prods, [{ id: 10, caminho: 'tenis/voltou', dentro: [12] }, { id: 20, caminho: 'segue', dentro: [] }]);
assert.deepStrictEqual(ids(p.ocultar), [3, 5, 11]); // só a ponta do ramo; placa, nova e cheia ficam
// com a ponta já oculta, a de cima não é ocultada (a ponta daria 404)
assert.deepStrictEqual(planejar([c(1, 'tenis'), c(2, 'mulher', 1)], [{ id: 1, published: true, categories: [1] }], [{ id: 3, caminho: 'tenis/mulher/corrida', dentro: [] }]).ocultar, []);
assert.deepStrictEqual(ids(p.mostrar), [10]); // só o que foi ocultado aqui
assert.deepStrictEqual(ids(p.ocultasAMao), [9]);
// gêmeas no mesmo endereço: a vazia fica
assert.deepStrictEqual(planejar([c(1, 'chuteiras'), c(2, 'chuteiras')], [{ id: 1, published: true, categories: [1] }]).ocultar, []);
assert.strictEqual(p.ocultar[1].caminho, 'tenis/homem/trail');
(async () => {
  const feito = []; let salvo = null;
  const prisma = { config: { findUnique: async () => ({ value: '[{"id":10,"dentro":[12]},{"id":20}]' }), upsert: async (a) => { salvo = a.update.value; } } };
  const ns = (produtos) => ({ fetchAllPages: async (_c, path) => (path.startsWith('/products') ? produtos : cats), nuvemshopApi: async (_c, m, path, b) => { feito.push(`${m} ${path} ${b.visibility}`); return b; } });
  await rodar({ prisma, ns: ns(prods), connection: {}, aplicar: false });
  assert.deepStrictEqual(feito, []);
  assert.ok((await rodar({ prisma, ns: ns([]), connection: {}, aplicar: true })).erro); // leitura vazia não oculta nada
  assert.deepStrictEqual(feito, []);
  await rodar({ prisma, ns: ns(prods), connection: {}, aplicar: true });
  assert.deepStrictEqual(feito, ['PUT /categories/10 visible', 'PUT /categories/3 hidden', 'PUT /categories/5 hidden', 'PUT /categories/11 hidden']);
  assert.deepStrictEqual(JSON.parse(salvo).map((o) => o.id), [20, 3, 5, 11]);
  // loja que ignora a mudança: para na 3ª falha
  const teimosa = { ...ns(prods), nuvemshopApi: async () => ({ visibility: 'visible' }) };
  assert.strictEqual((await rodar({ prisma: { config: { findUnique: async () => null, upsert: async () => {} } }, ns: teimosa, connection: {}, aplicar: true })).falhas.length, 3);
  console.log('ok');
})().catch((e) => { console.error(e); process.exit(1); });
