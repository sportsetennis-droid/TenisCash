// Testes do mecanismo 6 — Diagnóstico de loja (seção 16)
'use strict';

module.exports = async function (t, assert, h) {
  const m = require('../../src/services/gestao/m/m06-diagnostico-de-loja');
  const c = m.contas;
  const r = h.r;

  await t('M6.1 venda 45.000, entradas 1.500, 225 vendas, 315 itens → 15,0% / 200,00 / 1,40 / 142,86 / 30,00', () => {
    assert.strictEqual(r(c.conversao(225, 1500), 1), 15);
    assert.strictEqual(r(c.ticket(45000, 225), 2), 200);
    assert.strictEqual(r(c.itensPorVenda(315, 225), 2), 1.4);
    assert.strictEqual(r(c.precoMedio(45000, 315), 2), 142.86);
    assert.strictEqual(r(c.vendaPorPessoa(45000, 1500), 2), 30);
  });
  await t('M6.2 árvore: 1.500 × 15% × 200 = 45.000', () => assert.strictEqual(r(c.vendaPelaArvore(1500, 15, 200), 2), 45000));
  await t('M6.3 aberta há 14 meses, 110.000 contra 100.000 → +10,0%', () => {
    const x = c.mesmasLojas(14, 110000, 100000);
    assert.strictEqual(r(x.pct, 1), 10); assert.strictEqual(x.texto, null);
  });
  await t('M6.4 aberta há 8 meses → "loja com menos de 12 meses"', () => {
    const ctx = { hoje: '2027-06-15', de: '2027-05-17', ate: '2027-06-15', deAnt: '2027-04-17', ateAnt: '2027-05-16' };
    const out = m.calcular({ res: { valor: 110000, vendas: 500, itens: 700 }, resAnoAnt: { valor: 100000 }, abertura: '2026-10-01' }, ctx);
    assert.strictEqual(out.resumo['mesmas-lojas'].v, 'loja com menos de 12 meses');
  });
  await t('M6.5 sem contagem → conversão e venda por pessoa "falta dado"; tíquete calculado', () => {
    const ctx = { hoje: '2027-06-15', de: '2027-05-17', ate: '2027-06-15', deAnt: '2027-04-17', ateAnt: '2027-05-16' };
    const vendasDetalhe = [{ dia: '2027-06-01', valor: 300 }, { dia: '2027-06-02', valor: 100 }];
    const out = m.calcular({ contagens: [], vendasDetalhe, res: { valor: 400, vendas: 2, itens: 3 } }, ctx);
    assert.strictEqual(out.resumo.conversao == null, true);
    assert.strictEqual(out.itens.conversao[0].linhas[0].v.v, null);
    assert.strictEqual(out.itens['venda-por-pessoa'][0].linhas[0].v.v, null);
    assert.strictEqual(out.resumo.tiquete.v, 200);
  });
  await t('M6.6 loja vazia: todo resumo "falta dado"', async () => {
    const p = await h.engine.painel(h.dbVazio(), m, 's1', {}, new Date('2027-06-15T15:00:00Z'));
    for (const x of p.resumo) assert.strictEqual(x.valor, null, x.id);
  });
};
