// Testes do mecanismo 11 — Equipe (seção 16)
'use strict';

module.exports = async function (t, assert, h) {
  const m = require('../../src/services/gestao/m/m11-equipe');
  const c = m.contas; const r1 = (x) => h.r(x, 1); const r2 = (x) => h.r(x, 2);

  await t('M11.1 R$ 30.000 em 300 horas → R$ 100,00 por hora', () => assert.strictEqual(r2(c.vendaPorHora(30000, 300)), 100));
  await t('M11.2 2 no salão com 3 necessários → cobertura 66,7%', () => {
    assert.strictEqual(r1(c.coberturaPico(2, 3)), 66.7);
    const ctx = { de: '2027-03-01', ate: '2027-03-31', hoje: '2027-03-31' };
    const out = m.calcular({ registros: {
      GestaoEscala: [{ id: 'a', data: '2027-03-10', vendedor: 'v1', horaInicio: '13:00', horaFim: '17:00' }, { id: 'b', data: '2027-03-10', vendedor: 'v2', horaInicio: '12:00', horaFim: '18:00' }],
      GestaoNecessidadeVendedor: [{ faixa: 'tarde', diaSemana: 'todos', necessarios: 3 }] } }, ctx);
    assert.strictEqual(out.resumo.pico.v, 66.7);
  });
  await t('M11.3 4 desligamentos em 12 meses, média de 8 → 50,0%', () => {
    assert.strictEqual(r1(c.rotatividade(4, 8)), 50);
    const f = []; for (let i = 0; i < 8; i++) f.push({ entrada: '2020-01-01', equipeVenda: true });
    const ctx = { de: '2027-03-01', ate: '2027-03-31', hoje: '2027-03-31' };
    assert.strictEqual(c.mediaAtivos(f, ctx.hoje), 8);
  });
  await t('M11.4 160 ações em 200 atendimentos → 80,0%', () => {
    assert.strictEqual(r1(c.pctAcoes(160, 200)), 80);
    const ctx = { de: '2027-03-01', ate: '2027-03-31', hoje: '2027-03-31' };
    const out = m.calcular({ registros: {}, escola: [{ sellerId: 'v1', acoes: 160 }], atendimentos: [{ vendedor: 'v1', quantidade: 200, data: '2027-03-10' }] }, ctx);
    assert.strictEqual(out.resumo.treinamento.v, 80);
  });
  await t('M11.5 R$ 12.000 de pessoal e R$ 100.000 de venda → 12,0%', () => {
    assert.strictEqual(r1(c.pesoFolha(12000, 100000)), 12);
    const ctx = { de: '2027-03-01', ate: '2027-03-31', hoje: '2027-03-31' };
    const out = m.calcular({ registros: { GestaoFolhaMensal: [{ mes: '2027-02', salarios: 9000, encargos: 2000, beneficios: 1000 }] }, vendasMes: { '2027-02': 100000 } }, ctx);
    assert.strictEqual(out.resumo.folha.v, 12);
  });
  await t('M11.6 loja vazia → resumo todo null', async () => {
    const pn = await h.engine.painel(h.dbVazio(), m, 's1', {}, new Date('2027-06-15T15:00:00Z'));
    assert.ok(pn.resumo.every((x) => x.valor === null));
  });
};
