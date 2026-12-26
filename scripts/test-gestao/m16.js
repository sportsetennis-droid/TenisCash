// Testes do mecanismo 16 — Resultado da loja (seção 16)
'use strict';

module.exports = async function (t, assert, h) {
  const m = require('../../src/services/gestao/m/m16-resultado-da-loja');
  const c = m.contas;
  const r1 = (x) => h.r(x, 1);
  const LINHAS = { vendaBruta: 100000, impostos: 12000, custo: 50000, cartaoComissoes: 8000, ocupacao: 12000, pessoal: 10000, funcionamento: 3000, perdas: 1000 };

  await t('M16.1 DRE: receita 88.000, lucro bruto 38.000 (43,2%), MC 30.000 (30,0%), 4 paredes 4.000 (4,0%), resultado 1.500 (1,5%)', () => {
    const d = c.dre(LINHAS, {}, 2500);
    assert.strictEqual(d.receitaLiquida, 88000);
    assert.strictEqual(d.lucroBruto, 38000);
    assert.strictEqual(r1(d.margemBrutaPct), 43.2);
    assert.strictEqual(d.margemContribuicao, 30000);
    assert.strictEqual(r1(d.mcPct), 30);
    assert.strictEqual(d.quatroParedes, 4000);
    assert.strictEqual(r1(h.num.pct(d.quatroParedes, d.vendaBruta)), 4);
    assert.strictEqual(d.resultado, 1500);
    assert.strictEqual(r1(h.num.pct(d.resultado, d.vendaBruta)), 1.5);
  });
  await t('M16.2 custo fixo 20.000, MC 17,56% → equilíbrio R$ 113.924; tíquete R$ 180 → 633 compras', () => {
    const eq = c.pontoEquilibrio(20000, 31.6 / 180);
    assert.strictEqual(h.r(eq, 0), 113924);
    assert.strictEqual(c.comprasParaEquilibrio(eq, 180), 633);
  });
  await t('M16.3 venda 99.900 e meta 111.000 → 90,0%', () => {
    assert.strictEqual(r1(c.vendaSobreMeta(99900, 111000)), 90);
  });
  await t('M16.4 mês sem pessoal → quatro paredes e resultado "falta dado"', () => {
    const sem = Object.assign({}, LINHAS, { pessoal: null });
    const d = c.dre(sem, {}, 2500);
    assert.strictEqual(d.quatroParedes, null);
    assert.strictEqual(d.resultado, null);
    assert.strictEqual(d.margemContribuicao, 30000);
  });
  await t('M16 manual vence o automático; rateio por venda e igual', () => {
    const d = c.dre({ vendaBruta: 100000 }, { vendaBruta: 90000 });
    assert.strictEqual(d.vendaBruta, 100000);
    assert.strictEqual(c.rateioLoja({ escritorio: 10000, criterio: 'venda', vendaLoja: 25000, vendaRede: 100000, nLojas: 5, naRede: true }), 2500);
    assert.strictEqual(c.rateioLoja({ escritorio: 10000, criterio: 'igual', vendaLoja: 25000, vendaRede: 100000, nLojas: 5, naRede: true }), 2000);
    assert.strictEqual(c.rateioLoja({ escritorio: 10000, criterio: 'venda', vendaLoja: 25000, vendaRede: 100000, nLojas: 5, naRede: false }), null);
    assert.strictEqual(c.custoEscritorio({ compras: null, marketing: null }), null);
  });
  await t('M16 loja vazia: todos os itens com "falta dado"', async () => {
    const p = await h.engine.painel(h.dbVazio(), m, 's1', {}, new Date('2027-06-15T15:00:00Z'));
    for (const r of p.resumo) assert.strictEqual(r.valor, null, r.nome);
  });
};
