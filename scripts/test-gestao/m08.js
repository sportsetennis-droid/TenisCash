// Testes do mecanismo 8 — Grade de numeração (seção 16)
'use strict';

module.exports = async function (t, assert, h) {
  const m = require('../../src/services/gestao/m/m08-grade-de-numeracao');
  const c = m.contas;
  const r = h.r;
  const ctx = { hoje: '2027-06-15', de: '2027-05-17', ate: '2027-06-15', deAnt: '2027-04-17', ateAnt: '2027-05-16' };

  await t('M8.1 40 modelos ativos, 28 com todos os centrais → 70,0%', () => assert.strictEqual(r(c.gradeCompleta(28, 40), 1), 70));
  await t('M8.2 número com 25% da venda e 15% do estoque → −10,0 pontos', () => assert.strictEqual(r(c.diferenca(15, 25), 1), -10));
  await t('M8.3 1.200 pares, 60 em modelos com 2 números ou menos → 5,0%', () => {
    const est = [{ productId: 'a', produto: 'A', numero: '40', qtd: 30 }, { productId: 'a', produto: 'A', numero: '41', qtd: 30 }];
    for (let i = 0; i < 4; i += 1) est.push({ productId: 'b', produto: 'B', numero: String(38 + i), qtd: 285 });
    const o = c.orfaos(est);
    assert.strictEqual(o.total, 1200); assert.strictEqual(o.orfaos, 60); assert.strictEqual(r(o.pct, 1), 5);
  });
  await t('M8.4 20 procuras sem número, 5 compraram outro → 25,0%', () => {
    const faltas = [];
    for (let i = 0; i < 20; i += 1) faltas.push({ data: '2027-06-01', modelo: 'X', numero: '42', comprouOutro: i < 5 });
    const out = m.calcular({ registros: { GestaoFaltaNumero: faltas }, itensPeriodo: [], estoque: [] }, ctx);
    assert.strictEqual(out.resumo['numero-vizinho'].v, 25);
    assert.strictEqual(r(c.vizinho(5, 20), 1), 25);
  });
  await t('M8.5 sem números centrais marcados → concentração "falta dado"', () => {
    const itensPeriodo = [{ categoria: 'Tênis', genero: 'Homem', numero: '40', qtd: 3 }];
    const out = m.calcular({ registros: { GestaoNumeroCentral: [] }, itensPeriodo, estoque: [] }, ctx);
    const kv = out.itens.curva.find((b) => b.t === 'kv');
    assert.strictEqual(kv.linhas[0].v.v, null);
    assert.strictEqual(out.resumo.curva, null);
    const cv = c.curva({ 39: 10, 40: 30, 41: 40, 42: 20 }, {}, ['40', '41']);
    assert.strictEqual(r(cv.concentracao, 1), 70);
  });
  await t('M8.6 loja vazia: todo resumo "falta dado"', async () => {
    const p = await h.engine.painel(h.dbVazio(), m, 's1', {}, new Date('2027-06-15T15:00:00Z'));
    for (const x of p.resumo) assert.strictEqual(x.valor, null, x.id);
  });
};
