// Testes do mecanismo 2 — Caminho do cliente (seção 16)
'use strict';

module.exports = async function (t, assert, h) {
  const m = require('../../src/services/gestao/m/m02-caminho-do-cliente');
  const c = m.contas;
  const r1 = (x) => h.r(x, 1);

  await t('M2.1 200 entradas e 120 "calçou" → experimentação 60,0%', () => assert.strictEqual(r1(c.experimentacao(120, 200)), 60));
  await t('M2.2 120 "calçou" e 30 vendas → fechamento 25,0%; 200 entradas → conversão 15,0%', () => {
    assert.strictEqual(r1(c.fechamento(30, 120)), 25);
    assert.strictEqual(r1(c.conversao(30, 200)), 15);
  });
  await t('M2.3 400 clientes no período, 48 compraram de novo em 60 dias → recompra 12,0%', () => {
    const compras = [];
    for (let i = 0; i < 400; i += 1) {
      compras.push({ cliente: 'c' + i, dia: '2027-03-10' });
      if (i < 48) compras.push({ cliente: 'c' + i, dia: '2027-04-20' }); // 41 dias depois
      else if (i < 60) compras.push({ cliente: 'c' + i, dia: '2027-06-01' }); // 83 dias depois: não conta
    }
    const rc = c.recompra60(compras, '2027-03-01', '2027-03-31');
    assert.strictEqual(rc.base, 400); assert.strictEqual(rc.voltaram, 48); assert.strictEqual(r1(rc.pct), 12);
  });
  await t('M2.4 início 1.000, fim 1.100, novos 300 → retenção 80,0%', () => assert.strictEqual(r1(c.retencao(1100, 300, 1000)), 80));
  await t('M2.5 50 vendas com origem, 10 de indicação → 20,0%', () => {
    const vendas = [];
    for (let i = 0; i < 50; i += 1) vendas.push({ origem: i < 10 ? 'indicacao' : 'rede_social' });
    vendas.push({ origem: null }); // sem origem não entra na conta
    const p = c.participacaoOrigem(vendas);
    const ind = p.find((x) => x.origem === 'indicacao');
    assert.strictEqual(r1(ind.pct), 20); assert.strictEqual(ind.total, 50);
  });
  await t('M2.6 nenhum "calçou" marcado → experimentação e fechamento "falta dado"', () => {
    const ctx = { de: '2027-03-01', ate: '2027-03-31', hoje: '2027-03-31' };
    const out = m.calcular({ registros: { GestaoAtendimento: [] }, compras: [], vendasDetalhe: [{ dia: '2027-03-05' }], contagens: [{ data: '2027-03-05', horaInicio: '10:00', horaFim: '12:00', passantes: 100, entradas: 20 }] }, ctx);
    const kvExp = out.itens.experimentar[0].linhas.find((l) => l.rot === 'Experimentação');
    const kvFech = out.itens.comprar[0].linhas.find((l) => l.rot.startsWith('Fechamento'));
    assert.strictEqual(kvExp.v.v, null); assert.strictEqual(kvFech.v.v, null);
    assert.strictEqual(out.resumo.experimentar, null);
  });
};
