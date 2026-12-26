// Testes do mecanismo 4 — Calendário esportivo (seção 16)
'use strict';

module.exports = async function (t, assert, h) {
  const m = require('../../src/services/gestao/m/m04-calendario-esportivo');
  const c = m.contas;
  const r1 = (x) => h.r(x, 1);

  await t('M4.1 venda R$ 60.000 contra R$ 50.000 no ano anterior → +20,0%', () => assert.strictEqual(r1(c.contraAnoAnterior(60000, 50000)), 20));
  await t('M4.2 semana R$ 40.000, média semanal R$ 25.000 → peso 1,6', () => assert.strictEqual(r1(c.pesoDaData(40000, 25000)), 1.6));
  await t('M4.3 recebido 300 pares, restam 45 → sobra 15,0%', () => assert.strictEqual(r1(c.sobra(45, 300)), 15));
  await t('M4.4 estoque em 02/05/2027, data em 09/05/2027 → antecedência 7 dias', () => {
    assert.strictEqual(c.antecedencia('2027-05-02', '2027-05-09'), 7);
    const out = m.calcular({ registros: { GestaoDataComercial: [{ tipo: 'data_comercial', nome: 'Dia das Mães', dataInicio: '2027-05-09' }], GestaoPreparacaoData: [{ dataInicio: '2027-05-09', chegadaEstoque: '2027-05-02' }] }, porDia: [] }, { hoje: '2027-04-20', de: '2027-03-22', ate: '2027-04-20' });
    assert.strictEqual(out.itens.preparacao[0].linhas[0].v.v, 7);
    assert.strictEqual(out.resumo.datas.v, 19);
  });
  await t('M4.5 ano anterior sem venda registrada → "falta dado"', () => {
    const porDia = [{ dia: '2027-05-09', valor: 60000 }];
    assert.strictEqual(c.somaVendas(porDia, '2026-05-09', '2026-05-09'), null);
    const out = m.calcular({ registros: { GestaoDataComercial: [{ tipo: 'data_comercial', nome: 'Dia das Mães', dataInicio: '2027-05-09' }], GestaoPreparacaoData: [] }, porDia }, { hoje: '2027-05-20', de: '2027-04-21', ate: '2027-05-20' });
    const linha = out.itens.revisao[0].linhas[0];
    assert.strictEqual(linha[1].v, 60000); assert.strictEqual(linha[2].v, null); assert.strictEqual(linha[3].v, null);
    assert.strictEqual(out.resumo.revisao, null);
  });
  await t('M4 semente: 11 datas de 2027, só se a loja não tiver data comercial', async () => {
    assert.strictEqual(m.DATAS_2027.length, 11);
    let sql = null; let args = null;
    await m.semente({ $executeRawUnsafe: async (s, ...a) => { sql = s; args = a; return 0; } }, 's1');
    assert.ok(/WHERE NOT EXISTS/.test(sql)); assert.strictEqual(args.length, 1 + 33); assert.strictEqual(args[0], 's1');
  });
  await t('M4 loja vazia → todos os itens "falta dado"', async () => {
    const p = await h.engine.painel(h.dbVazio(), m, 's1', {}, new Date('2027-06-15T15:00:00Z'));
    for (const r of p.resumo) assert.strictEqual(r.valor, null, r.nome);
  });
};
