// Testes do mecanismo 12 — Gestão de estoque (seção 16)
'use strict';

module.exports = async function (t, assert, h) {
  const m = require('../../src/services/gestao/m/m12-gestao-de-estoque');
  const c = m.contas;
  const r1 = (x) => h.r(x, 1);

  await t('M12.1 100 itens contados, 95 batem → acurácia 95,0%', () => {
    const cont = [];
    for (let i = 0; i < 100; i += 1) cont.push({ qtdSistema: 2, qtdContada: i < 95 ? 2 : 1 });
    assert.strictEqual(r1(c.acuracia(cont)), 95);
  });
  await t('M12.2 custo da venda R$ 480.000 e estoque médio R$ 120.000 → giro 4,0', () => assert.strictEqual(r1(c.giro(480000, 120000)), 4));
  await t('M12.3 1.000 pares e 60 vendidos por semana → cobertura 16,7 semanas', () => assert.strictEqual(r1(c.cobertura(1000, 60)), 16.7));
  await t('M12.4 150 pares com mais de 26 semanas em 1.000 → 15,0%', () => assert.strictEqual(r1(c.idade({ paresAte10: 600, pares11a26: 250, paresMais26: 150 }).pctMais26), 15));
  await t('M12.5 12 modelos sem venda em 30 dias, de 80 → 15,0%', () => {
    assert.strictEqual(r1(c.parados(12, 80)), 15);
    const estoque = []; const vendidos30 = [];
    for (let i = 0; i < 80; i += 1) { estoque.push({ productId: 'p' + i, produto: 'M' + i, marca: 'X', qtd: 3 }); if (i >= 12) vendidos30.push('p' + i); }
    const out = m.calcular({ registros: {}, estoque, vendidos30 }, { hoje: '2027-06-15', de: '2027-05-17', ate: '2027-06-15' });
    assert.strictEqual(out.resumo.parados.v, 15);
  });
  await t('M12 giro pelo painel: estoque médio dos meses lançados', () => {
    const regs = { GestaoEstoqueMensal: [{ mes: '2027-05', estoqueCusto: 100000 }, { mes: '2027-04', estoqueCusto: 140000 }, { mes: '2025-01', estoqueCusto: 999999 }] };
    const out = m.calcular({ registros: regs, custo12: { custo: 480000, cobertura: 100 } }, { hoje: '2027-06-15', de: '2027-05-17', ate: '2027-06-15' });
    assert.strictEqual(out.resumo.giro.v, 4);
  });
  await t('M12 loja vazia → tudo "falta dado"', async () => {
    const p = await h.engine.painel(h.dbVazio(), m, 's1', {}, new Date('2027-06-15T15:00:00Z'));
    for (const r of p.resumo) assert.strictEqual(r.valor, null, r.nome);
  });
};
