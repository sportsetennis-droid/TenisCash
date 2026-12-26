// Testes do mecanismo 3 — Comunidade e serviço (seção 16)
'use strict';

module.exports = async function (t, assert, h) {
  const m = require('../../src/services/gestao/m/m03-comunidade-e-servico');
  const c = m.contas;
  const r1 = (x) => h.r(x, 1); const r2 = (x) => h.r(x, 2);
  const ctx = { hoje: '2027-03-31', de: '2027-03-01', ate: '2027-03-31' };

  await t('M3.1 40 participantes, 6 compraram em 30 dias → 15,0%', () => {
    assert.strictEqual(r1(c.conversaoEvento(6, 40)), 15);
    const parts = []; const compras = {};
    for (let i = 0; i < 40; i += 1) { const f = '8399900' + String(1000 + i); parts.push({ dataEncontro: '2027-03-10', telefone: f }); if (i < 6) compras[f] = ['2027-03-25']; else if (i < 9) compras[f] = ['2027-04-20']; }
    const out = m.calcular({ registros: { GestaoEncontro: [{ data: '2027-03-10', tipo: 'Corrida', custo: 600 }], GestaoEncontroParticipante: parts }, comprasPorFone: compras }, ctx);
    assert.strictEqual(out.resumo.participacao.v, 15);
  });
  await t('M3.2 custo R$ 600 e 40 participantes → R$ 15,00', () => assert.strictEqual(r2(c.custoPorParticipante(600, 40)), 15));
  await t('M3.3 25 vendas com código de parceiro em 500 → 5,0%', () => {
    assert.strictEqual(r1(c.participacaoParceiro(25, 500)), 5);
    const out = m.calcular({ registros: {}, vendasPeriodo: { vendas: 500 }, parceiros: [{ codigo: 'RUN', nome: 'Assessoria', vendas: 25 }] }, ctx);
    assert.strictEqual(out.resumo.parcerias.v, 5);
  });
  await t('M3.4 encontro sem lista de participantes → conversão do evento "falta dado"', () => {
    const out = m.calcular({ registros: { GestaoEncontro: [{ data: '2027-03-10', tipo: 'Corrida', custo: 600 }], GestaoEncontroParticipante: [] }, comprasPorFone: {} }, ctx);
    assert.strictEqual(out.resumo.participacao, null);
    const linha = out.itens.participacao[0].linhas[0];
    assert.strictEqual(linha[3].v, null); assert.strictEqual(linha[4].v, null);
  });
  await t('M3 loja vazia → todos os itens "falta dado"', async () => {
    const p = await h.engine.painel(h.dbVazio(), m, 's1', {}, new Date('2027-06-15T15:00:00Z'));
    for (const r of p.resumo) assert.strictEqual(r.valor, null, r.nome);
  });
};
