// Testes do mecanismo 13 — Planejamento de compra (seção 16)
'use strict';

module.exports = async function (t, assert, h) {
  const m = require('../../src/services/gestao/m/m13-planejamento-de-compra');
  const c = m.contas;
  const r1 = (x) => h.r(x, 1);
  const r2 = (x) => h.r(x, 2);

  await t('M13.1 100.000 + 5.000 + 250.000 − 270.000 − 20.000 a chegar → verba R$ 65.000', () =>
    assert.strictEqual(r2(c.verbaAberta({ vendaPlanejada: 100000, remarcacaoPlanejada: 5000, estoqueFinalDesejado: 250000, estoqueInicial: 270000 }, 20000)), 65000));
  await t('M13.2 verba 65.000 com margem 45% → verba a custo R$ 35.750', () => assert.strictEqual(r2(c.verbaCusto(65000, 45)), 35750));
  await t('M13.3 real 262.500 × desejado 250.000 → +5,0%, verde', () => assert.deepStrictEqual(c.acertoEstoque(262500, 250000), { v: 5, cor: 'verde' }));
  await t('M13.4 real 270.000 × desejado 250.000 → +8,0%, vermelho', () => assert.deepStrictEqual(c.acertoEstoque(270000, 250000), { v: 8, cor: 'vermelho' }));
  await t('M13.5 240 recebidos, 60 vendidos → 25,0%', () => assert.strictEqual(r1(c.primeirasSemanas(60, 240)), 25));
  await t('M13.6 18 de 20 pedidos na data → 90,0%', () => {
    const ped = [];
    for (let i = 0; i < 20; i += 1) ped.push({ dataPrevista: '2027-05-10', dataChegada: i < 18 ? '2027-05-09' : '2027-05-12' });
    assert.strictEqual(r1(c.entregaNaData(ped, '2027-06-15').pct), 90);
  });
  await t('M13 verba pelo painel: pedidos a chegar do mês descontados, negativa em vermelho', () => {
    const registros = {
      GestaoPlanoCompra: [{ mes: '2027-06', categoria: null, vendaPlanejada: 100000, remarcacaoPlanejada: 5000, estoqueFinalDesejado: 250000, estoqueInicial: 270000, margemBrutaMedia: 45 }],
      GestaoPedido: [{ fornecedor: 'X', dataPrevista: '2027-06-20', dataChegada: null, valorVenda: 20000 }, { fornecedor: 'Y', dataPrevista: '2027-07-20', dataChegada: null, valorVenda: 999 }],
    };
    const out = m.calcular({ registros }, { hoje: '2027-06-15', de: '2027-05-17', ate: '2027-06-15' });
    assert.strictEqual(out.resumo.verba.v, 65000);
    registros.GestaoPlanoCompra[0].estoqueInicial = 400000;
    const neg = m.calcular({ registros }, { hoje: '2027-06-15', de: '2027-05-17', ate: '2027-06-15' });
    assert.strictEqual(neg.resumo.verba.cor, 'vermelho');
  });
  await t('M13 categoria do plano fora do Mix → venda real "falta dado"', () => {
    const registros = { GestaoPlanoCompra: [{ mes: '2027-06', categoria: 'Corrida', vendaPlanejada: 1000 }] };
    const out = m.calcular({ registros, itens: [{ dia: '2027-06-02', categoria: 'Tênis', produto: 'Tênis corrida', valor: 500, qtd: 1 }], categorias: [] }, { hoje: '2027-06-15', de: '2027-05-17', ate: '2027-06-15' });
    assert.strictEqual(out.resumo.plano, null);
  });
  await t('M13 loja vazia → tudo "falta dado"', async () => {
    const p = await h.engine.painel(h.dbVazio(), m, 's1', {}, new Date('2027-06-15T15:00:00Z'));
    for (const r of p.resumo) assert.strictEqual(r.valor, null, r.nome);
  });
};
