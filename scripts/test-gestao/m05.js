// Testes do mecanismo 5 — Omnicanal (seção 16)
'use strict';

module.exports = async function (t, assert, h) {
  const m = require('../../src/services/gestao/m/m05-omnicanal');
  const c = m.contas;
  const r1 = (x) => h.r(x, 1);
  const ctx = { hoje: '2027-03-31', de: '2027-03-01', ate: '2027-03-31' };

  await t('M5.1 120 vendas iniciadas fora da loja em 800 → 15,0%', () => {
    const v = []; for (let i = 0; i < 800; i += 1) v.push({ canal: i < 120 ? 'whatsapp' : 'loja' });
    assert.strictEqual(r1(c.vendaPorCanal(v).pct), 15);
  });
  await t('M5.2 200 contatos de carteira, 10 vendas → 5,0%', () => {
    const l = []; for (let i = 0; i < 200; i += 1) l.push({ data: '2027-03-05', tipo: 'oferta', virouVenda: i < 10 });
    const out = m.calcular({ registros: { GestaoContatoCarteira: l } }, ctx);
    assert.strictEqual(out.resumo.carteira.v, 5);
  });
  await t('M5.3 50 reservas, 42 retiradas → 84,0%', () => {
    const l = []; for (let i = 0; i < 50; i += 1) l.push({ data: '2027-03-05', retirou: i < 42 });
    const out = m.calcular({ registros: { GestaoReserva: l } }, ctx);
    assert.strictEqual(out.resumo.reserva.v, 84);
  });
  await t('M5.4 1ª resposta em 5, 10 e 30 minutos → tempo médio 15 minutos', () => {
    const l = [['10:00', '10:05'], ['11:00', '11:10'], ['12:00', '12:30']].map(([a, b]) => ({ chegada: '2027-03-05T' + a, primeiraResposta: '2027-03-05T' + b }));
    assert.strictEqual(c.tempoMedioResposta(l), 15);
  });
  await t('M5.5 venda sem canal registrado não entra na conta do item 6', () => {
    const v = [{ canal: 'site' }, { canal: 'loja' }, { canal: null }, { canal: null }];
    const r = c.vendaPorCanal(v); assert.strictEqual(r.total, 2); assert.strictEqual(r1(r.pct), 50);
    assert.strictEqual(c.vendaPorCanal([{ canal: null }]), null);
  });
  await t('M5 transferência: PDV + fora do sistema', () => {
    const out = m.calcular({ registros: { GestaoTransferencia: [{ data: '2027-03-02', virouVenda: true }, { data: '2027-03-03', virouVenda: null }] }, transfSistema: [{ dia: '2027-03-04', virou: false }, { dia: '2027-03-05', virou: true }, { dia: '2027-03-06', virou: true }] }, ctx);
    assert.strictEqual(out.resumo.transferencia.v, 75);
  });
  await t('M5 loja vazia → todos os itens "falta dado"', async () => {
    const p = await h.engine.painel(h.dbVazio(), m, 's1', {}, new Date('2027-06-15T15:00:00Z'));
    for (const r of p.resumo) assert.strictEqual(r.valor, null, r.nome);
  });
};
