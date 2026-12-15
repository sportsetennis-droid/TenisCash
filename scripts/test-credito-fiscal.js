const assert = require('assert');
const { splitCoverage, periodBounds, currentQuarter } = require('../src/services/creditoFiscalLojas');
const base = { cnpj: '44052617000207', grupoQ: 10, grupoIcms: 100, grupoPis: 10, grupoCofins: 50 };
// Tudo coberto: entrou 5 por compra, tem 3 na loja.
let p = splitCoverage({ ...base, qty: 3, compra: 5, recebida: 0, enviada: 0, vendida: 0 });
assert.deepEqual([p.comNota, p.semNotaNestaLoja, p.semNotaDeCompra], [3, 0, 0]);
assert.equal(p.unit.icms, 10);
// Saldo de notas menor que o estoque: comprou 5, transferiu 2, vendeu 2, tem 4 na loja.
p = splitCoverage({ ...base, qty: 4, compra: 5, recebida: 0, enviada: 2, vendida: 2 });
assert.deepEqual([p.comNota, p.semNotaNestaLoja], [1, 3]);
// Nunca entrou por nota nesta loja, mas outro CNPJ comprou.
p = splitCoverage({ ...base, qty: 2, compra: 0, recebida: 0, enviada: 0, vendida: 0 });
assert.deepEqual([p.comNota, p.semNotaNestaLoja, p.semNotaDeCompra], [0, 2, 0]);
// Sem nota de compra em nenhum CNPJ: não inventa crédito.
p = splitCoverage({ cnpj: '44052617000207', qty: 2, compra: 0, recebida: 0, enviada: 0, vendida: 0, grupoQ: null });
assert.deepEqual([p.semNotaNestaLoja, p.semNotaDeCompra, p.unit.icms], [0, 2, 0]);
// Transferência recebida cobre.
p = splitCoverage({ ...base, qty: 2, compra: 0, recebida: 2, enviada: 0, vendida: 0 });
assert.equal(p.comNota, 2);
// Loja sem CNPJ vinculado: nada é dado como coberto.
p = splitCoverage({ ...base, cnpj: null, qty: 2, compra: 5 });
assert.equal(p.comNota, 0);
assert.equal(periodBounds('2026-Q4').from.toISOString(), '2026-10-01T03:00:00.000Z');
assert.equal(periodBounds('2026-Q4').to.toISOString(), '2027-01-01T03:00:00.000Z');
assert.equal(periodBounds('x'), null);
assert.equal(currentQuarter(new Date('2026-12-15T12:00:00Z')), '2026-Q4');
// Por produto: duas lojas no mesmo CNPJ dividem o saldo; transferência sem código de barras liga pelo produto.
{ const { coverageRows } = require('../src/services/creditoFiscalLojas');
  const stores = [{ id: 'A' }, { id: 'B' }, { id: 'C' }];
  const cn = new Map([['A', '1'], ['B', '1'], ['C', '2']]);
  const data = { moves: { inRows: [
      { cnpj: '1', tipo: 'entrada', pid: 'p', via: 'codigo de barras', q: 10, icms: 100 },
      { cnpj: '2', tipo: 'transferencia', pid: 'p', via: 'vinculo da importacao', q: 4, icms: 0 },
      { cnpj: '2', tipo: 'transferencia', pid: null, via: 'sem ligacao', q: 3, icms: 0 }],
    outRows: [{ cnpj: '1', tipo: 'transferencia', pid: 'p', via: 'vinculo da importacao', q: 4, icms: 0 }] },
    stock: [{ store: 'B', pid: 'p', qty: 3, venda: 300 }, { store: 'A', pid: 'p', qty: 4, venda: 400 }, { store: 'C', pid: 'p', qty: 5, venda: 500 }, { store: 'C', pid: 'x', qty: 1, venda: 50 }],
    sold: [{ store: 'A', pid: 'p', q: 1 }],
    grupo: [{ pid: 'p', q: 10, icms: 100, pis: 10, cofins: 50, comprador: '1' }] };
  const cv = coverageRows(data, stores, cn);
  const of = (st, pid) => splitCoverage(cv.rows.find((r) => r.store === st && r.pid === pid));
  // CNPJ 1: comprou 10, mandou 4, vendeu 1 => saldo 5. Loja A usa 4, sobra 1 para a B.
  assert.deepEqual([of('A', 'p').comNota, of('B', 'p').comNota, of('B', 'p').semNotaNestaLoja], [4, 1, 2]);
  // CNPJ 2: recebeu 4 por transferência, tem 5 => 1 sem nota aqui. Produto x nunca teve compra.
  assert.deepEqual([of('C', 'p').comNota, of('C', 'p').semNotaNestaLoja, of('C', 'x').semNotaDeCompra], [4, 1, 1]);
  assert.deepEqual(cv.semLigacao['2'], { compra: 0, recebida: 3, enviada: 0 });
  // As 4 peças transferidas carregavam R$ 40 de ICMS da compra e a transferência destacou zero.
  assert.deepEqual([cv.naoTransferido['2'].pecas, cv.naoTransferido['2'].icmsDaCompra, cv.naoTransferido['2'].icmsDestacado], [4, 40, 0]);
  assert.equal(cv.naoTransferido['1'], undefined);
  // Peça que chegou por transferência sem destaque não traz crédito para o CNPJ que recebeu.
  assert.deepEqual([of('C', 'p').unitAqui.icms, of('C', 'p').unitAqui.pis, of('A', 'p').unitAqui.icms], [0, 0, 10]); }
// Nota de regularização cobre a peça mesmo com venda antiga sem nota no histórico.
{ const { coverageRows } = require('../src/services/creditoFiscalLojas');
  const data = { moves: { inRows: [{ cnpj: '2', tipo: 'transferencia', pid: 'p', via: 'codigo de barras', q: 1, icms: 6, proc: true }], outRows: [] },
    stock: [{ store: 'C', pid: 'p', qty: 3, venda: 300 }], sold: [{ store: 'C', pid: 'p', q: 9 }], grupo: [{ pid: 'p', q: 10, icms: 60, pis: 0, cofins: 0, comprador: '1' }] };
  const p = splitCoverage(coverageRows(data, [{ id: 'C' }], new Map([['C', '2']])).rows[0]);
  assert.deepEqual([p.comNota, p.semNotaNestaLoja], [1, 2]); }
{ const { gtinOk } = require('../src/services/creditoFiscalLojas');
  assert.deepEqual(['7908341493884', '8447534721810', '197862199901', '0197976826465', '7908341493885', '12345', 'SEM GTIN'].map(gtinOk), [true, true, true, true, false, false, false]); }
console.log('PASS crédito fiscal por loja');

// Regravação de impostos: casa item do banco com item do XML sem trocar linhas iguais.
{ const { pairItems } = require('../src/services/nfeTaxBackfill');
  const db = [{ id: 1, supplierCode: 'A', quantity: 2, totalValue: 100 }, { id: 2, supplierCode: 'A', quantity: 2, totalValue: 100 }, { id: 3, supplierCode: 'B', quantity: 1, totalValue: 50 }, { id: 4, supplierCode: 'Z', quantity: 1, totalValue: 9 }];
  const xml = [{ supplierCode: 'B', quantity: 1, totalValue: 50, icmsValue: 5 }, { supplierCode: 'A', quantity: 2, totalValue: 100, icmsValue: 10 }, { supplierCode: 'A', quantity: 2, totalValue: 100, icmsValue: 11 }];
  const r = pairItems(db, xml);
  assert.deepEqual(r.pairs.map(([d, x]) => [d.id, x.icmsValue]), [[1, 10], [2, 11], [3, 5]]);
  assert.deepEqual(r.unmatched.map((d) => d.id), [4]); }
console.log('PASS regravação de impostos');
