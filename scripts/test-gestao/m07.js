// Testes do mecanismo 7 — Mix por categoria (seção 16)
'use strict';

module.exports = async function (t, assert, h) {
  const m = require('../../src/services/gestao/m/m07-mix-por-categoria');
  const c = m.contas;
  const r = h.r;
  const ctx = { hoje: '2027-06-15', de: '2027-05-17', ate: '2027-06-15', deAnt: '2027-04-17', ateAnt: '2027-05-16' };

  await t('M7.1 lucro bruto 36.000, estoque médio 20.000 → retorno 1,80', () => assert.strictEqual(r(c.retornoEstoque(36000, 20000), 2), 1.8));
  await t('M7.2 30% da venda em 20% do espaço → 1,50', () => assert.strictEqual(r(c.espacoVenda(30, 20), 2), 1.5));
  await t('M7.3 venda 50.000, custo 27.500 → margem 45,0%', () => assert.strictEqual(r(c.margemBruta(50000, 27500), 1), 45));
  await t('M7.4 300 vendas de calçado, 45 com meia ou acessório → 15,0%', () => {
    const itens = [];
    for (let i = 0; i < 300; i += 1) {
      itens.push({ saleId: 's' + i, categoria: 'Tênis', produto: 'Tênis X', qtd: 1, valor: 100 });
      if (i < 45) itens.push({ saleId: 's' + i, categoria: 'Acessórios', produto: 'Meia Y', qtd: 1, valor: 20 });
    }
    itens.push({ saleId: 'z', categoria: 'Acessórios', produto: 'Meia', qtd: 1, valor: 20 }); // sem calçado: não entra
    const v = c.vendaCasada(itens);
    assert.strictEqual(v.calcado, 300); assert.strictEqual(v.casadas, 45); assert.strictEqual(r(v.pct, 1), 15);
  });
  await t('M7.5 sem estoque médio da categoria → retorno "falta dado"', () => {
    const registros = { GestaoCategoria: [{ nome: 'Corrida', valores: ['Tênis'] }], GestaoCategoriaMensal: [] };
    const itens12 = [{ saleId: 'a', dia: '2027-06-01', categoria: 'Tênis', produto: 'Tênis', qtd: 1, valor: 500, custo: 250 }];
    const out = m.calcular({ registros, itensPeriodo: itens12, itens12, itensLongo: itens12, estoque: [] }, ctx);
    const lin = out.itens.margem[0].linhas.find((l) => l[0].v === 'Corrida');
    assert.strictEqual(lin[5].v, null); // retorno do estoque
    assert.strictEqual(lin[3].v, 50); // margem bruta calculada
  });
  await t('M7.6 loja vazia: todo resumo "falta dado"', async () => {
    const p = await h.engine.painel(h.dbVazio(), m, 's1', {}, new Date('2027-06-15T15:00:00Z'));
    for (const x of p.resumo) assert.strictEqual(x.valor, null, x.id);
  });
};
