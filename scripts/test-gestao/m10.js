// Testes do mecanismo 10 — Exposição e padrão (seção 16)
'use strict';

module.exports = async function (t, assert, h) {
  const m = require('../../src/services/gestao/m/m10-exposicao-e-padrao');
  const c = m.contas; const r1 = (x) => h.r(x, 1);
  const ctx = { de: '2027-03-01', ate: '2027-03-31', hoje: '2027-03-31' };

  await t('M10.1 18 conformes em 20 → nota 90,0%', () => {
    assert.strictEqual(r1(c.notaDoDia(18, 20)), 90);
    const ck = []; for (let i = 0; i < 20; i++) ck.push({ data: '2027-03-10', area: 'torre', conforme: i < 18 });
    ck.push({ data: '2027-03-09', area: 'torre', conforme: false });
    assert.strictEqual(m.calcular({ registros: { GestaoChecklist: ck } }, ctx).resumo.execucao.v, 90);
  });
  await t('M10.2 apontado às 10h do dia 1, corrigido às 16h do dia 2 → 30 horas, acima de 24', () => {
    assert.strictEqual(c.horasEntre('2027-03-01T10:00', '2027-03-02T16:00'), 30);
    const out = m.calcular({ registros: { GestaoApontamento: [{ area: 'vitrine', abertoEm: '2027-03-01T10:00', corrigidoEm: '2027-03-02T16:00' }] } }, ctx);
    const cel = out.itens.execucao[1].linhas[0][3];
    assert.strictEqual(cel.v, 30); assert.ok(/acima do limite de 24/.test(cel.sufixo));
  });
  await t('M10.3 captura de 6,0% antes e 7,5% depois → efeito +25,0%', () => {
    assert.strictEqual(r1(c.efeitoVitrine(6, 7.5)), 25);
    const cont = [{ data: '2027-03-05', passantes: 1000, entradas: 60 }, { data: '2027-03-20', passantes: 1000, entradas: 75 }];
    const out = m.calcular({ registros: { GestaoVitrine: [{ data: '2027-03-15', tema: 'Natal' }] }, contagens: cont }, ctx);
    assert.strictEqual(out.resumo.vitrine.v, 25);
  });
  await t('M10.4 troca sem contagem antes ou depois → efeito "falta dado"', () => {
    const out = m.calcular({ registros: { GestaoVitrine: [{ data: '2027-03-15' }] }, contagens: [{ data: '2027-03-20', passantes: 1000, entradas: 75 }] }, ctx);
    assert.strictEqual(out.resumo.vitrine, null);
    assert.strictEqual(out.itens.vitrine[0].linhas[0][4].v, null);
  });
  await t('M10.5 loja vazia → resumo todo null', async () => {
    const pn = await h.engine.painel(h.dbVazio(), m, 's1', {}, new Date('2027-06-15T15:00:00Z'));
    assert.ok(pn.resumo.every((x) => x.valor === null));
  });
};
