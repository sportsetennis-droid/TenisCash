// Testes do mecanismo 14 — Marcas e fornecedores (seção 16)
'use strict';

module.exports = async function (t, assert, h) {
  const m = require('../../src/services/gestao/m/m14-marcas-e-fornecedores');
  const c = m.contas;
  const r1 = (x) => h.r(x, 1);

  await t('M14.1 90% no prazo e 95% completo → 85,5%, amarelo', () => {
    const o = c.otif(90, 95);
    assert.strictEqual(r1(o.v), 85.5); assert.strictEqual(o.cor, 'amarelo');
  });
  await t('M14.2 1.000 pares pedidos, 950 recebidos → completo 95,0%', () => assert.strictEqual(r1(c.completo(950, 1000)), 95));
  await t('M14.3 R$ 10.000 a 60 dias e R$ 30.000 a 120 dias → prazo médio 105 dias', () =>
    assert.strictEqual(h.r(c.prazoMedioPonderado([{ valor: 10000, dias: 60 }, { valor: 30000, dias: 120 }]), 0), 105));
  await t('M14.4 120 + 45 − 90 → ciclo de caixa 75 dias', () => assert.strictEqual(c.cicloCaixa(120, 45, 90), 75));
  await t('M14.5 venda da marca 30.000 de 100.000 → 30,0%', () => assert.strictEqual(r1(c.pesoMarca(30000, 100000)), 30));
  await t('M14 boletim com pesos padrão e nota faltando → falta dado', () => {
    const notas = { prazo: 100, completo: 100, defeito: 100, custo: 100, notaFiscal: 100, comunicacao: 100, solucao: 100, alinhamento: 50 };
    assert.strictEqual(r1(c.notaBoletim(notas)), 97.5);
    assert.strictEqual(c.notaBoletim(Object.assign({}, notas, { custo: null })), null);
  });
  await t('M14 OTIF pelo painel com pedidos do período', () => {
    const pedidos = [];
    for (let i = 0; i < 10; i += 1) pedidos.push({ fornecedor: 'A', dataPrevista: '2027-06-01', dataChegada: i < 9 ? '2027-06-01' : '2027-06-05', paresPedidos: 100, paresRecebidos: 95 });
    const out = m.calcular({ registros: {}, pedidos }, { hoje: '2027-06-15', de: '2027-05-17', ate: '2027-06-15' });
    assert.strictEqual(out.resumo['prazo-completo'].v, 85.5);
  });
  await t('M14 loja vazia → tudo "falta dado"', async () => {
    const p = await h.engine.painel(h.dbVazio(), m, 's1', {}, new Date('2027-06-15T15:00:00Z'));
    for (const r of p.resumo) assert.strictEqual(r.valor, null, r.nome);
  });
};
