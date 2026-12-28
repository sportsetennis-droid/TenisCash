// Testes do mecanismo 9 — Preço, margem e remarcação (seção 16)
'use strict';

module.exports = async function (t, assert, h) {
  const m = require('../../src/services/gestao/m/m09-preco-margem-remarcacao');
  const { PARAMETROS_PADRAO } = require('../../src/services/gestao/m/compartilhadas');
  const { lerCamposVenda } = require('../../src/services/gestao/vendaCampos');
  const c = m.contas; const p = PARAMETROS_PADRAO;
  const r1 = (x) => h.r(x, 1); const r2 = (x) => h.r(x, 2);

  await t('M9.1 180/100 → lucro por par R$ 31,60; margem do lucro 17,6%', () => {
    const l = c.lucroPorPar(180, 100, p);
    assert.strictEqual(r2(l), 31.6); assert.strictEqual(r1(l / 180 * 100), 17.6);
  });
  await t('M9.2 162/100 → R$ 19,77; pares para empatar 1,60', () => {
    const s = c.simular(180, 100, 10, p);
    assert.strictEqual(r2(s.lucroComDesconto), 19.77); assert.strictEqual(r2(s.paresParaEmpatar), 1.6);
  });
  await t('M9.3 144/100 → R$ 7,93; pares para empatar 3,98', () => {
    const s = c.simular(180, 100, 20, p);
    assert.strictEqual(r2(s.lucroComDesconto), 7.93); assert.strictEqual(r2(s.paresParaEmpatar), 3.98);
    const resp = c.respostaSimulador(s);
    assert.strictEqual(resp.blocos[0].linhas[2].v.v, 3.98);
  });
  await t('M9.3b desconto que zera o lucro → pares null + aviso', () => {
    const resp = c.respostaSimulador(c.simular(180, 100, 40, p));
    assert.strictEqual(resp.paresParaEmpatar.v, null);
    assert.ok(resp.blocos.some((b) => b.t === 'aviso'));
  });
  await t('M9.4 200 pares recebidos, 90 vendidos sem desconto → 45,0%', () => {
    assert.strictEqual(r1(c.vendaPrecoCheio(90, 200)), 45);
    const ctx = { de: '2027-03-01', ate: '2027-03-31', hoje: '2027-03-31' };
    const itensPeriodo = [{ saleId: 'a', dia: '2027-03-05', qtd: 90, valor: 90 * 300, preco: 300, desconto: 0 }, { saleId: 'b', dia: '2027-03-06', qtd: 10, valor: 10 * 250, preco: 300, desconto: 500 }];
    const out = m.calcular({ registros: {}, itensPeriodo, pedidos: [{ dataChegada: '2027-03-02', paresRecebidos: 200 }] }, ctx);
    assert.strictEqual(out.resumo['preco-cheio'].v, 45);
  });
  await t('M9.5 descontos de R$ 3.000 sobre R$ 60.000 a preço de tabela → 5,0%', () => {
    assert.strictEqual(r1(c.descontoMedio(3000, 60000)), 5);
    const ctx = { de: '2027-03-01', ate: '2027-03-31', hoje: '2027-03-31' };
    const out = m.calcular({ registros: {}, vendasDetalhe: [{ id: 's1', valor: 57000, desconto: 3000, vendedor: 'v1', motivoDesconto: 'negociacao' }] }, ctx);
    assert.strictEqual(out.resumo['desconto-balcao'].v, 5);
  });
  await t('M9.6 venda com desconto sem motivo não salva', () => {
    assert.throws(() => lerCamposVenda({ motivoDesconto: '' }, 10));
    assert.doesNotThrow(() => lerCamposVenda({}, 0));
  });
  await t('M9.7 modelo sem custo → falta dado na linha; loja vazia → resumo todo null', async () => {
    const ctx = { de: '2027-03-01', ate: '2027-03-31', hoje: '2027-03-31' };
    const out = m.calcular({ registros: {}, estoque: [{ productId: 'x', produto: 'X', preco: 200, custo: null, qtd: 3 }] }, ctx);
    assert.strictEqual(out.itens['lucro-par'][1].linhas[0][3].v, null);
    const pn = await h.engine.painel(h.dbVazio(), m, 's1', {}, new Date('2027-06-15T15:00:00Z'));
    assert.ok(pn.resumo.every((x) => x.valor === null));
  });
};
