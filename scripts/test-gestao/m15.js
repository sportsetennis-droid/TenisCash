// Testes do mecanismo 15 — Perdas (seção 16)
'use strict';

module.exports = async function (t, assert, h) {
  const m = require('../../src/services/gestao/m/m15-perdas');
  const c = m.contas;
  const r1 = (x) => h.r(x, 1);
  const ctx = { de: '2027-03-01', ate: '2027-03-31', hoje: '2027-03-31' };

  await t('M15.1 sistema R$ 200.000, contado R$ 197.000, venda R$ 250.000 → índice 1,2%', () => {
    assert.strictEqual(r1(c.indicePerda(200000, 197000, 250000)), 1.2);
    const out = m.calcular({ registros: { GestaoInventario: [{ data: '2027-03-20', estoqueSistemaCusto: 200000, estoqueContadoCusto: 197000, vendaPeriodo: 250000 }] } }, ctx);
    assert.strictEqual(out.resumo.inventario.v, 1.2);
  });
  await t('M15.2 nota com 500 pares, 495 conferidos → divergência 1,0%', () => {
    assert.strictEqual(r1(c.divergencia(500, 495)), 1);
    const out = m.calcular({ registros: {}, pedidos: [{ fornecedor: 'X', dataChegada: '2027-03-10', dataPrevista: '2027-03-10', paresNota: 500, paresConferidos: 495 }] }, ctx);
    assert.strictEqual(out.resumo.recebimento.v, 1);
  });
  await t('M15.3 40 trocas, 2 sem retorno → 5,0%', () => {
    assert.strictEqual(r1(c.trocaSemRetorno(2, 40)), 5);
    const trocas = [];
    for (let i = 0; i < 40; i += 1) trocas.push({ data: '2027-03-05', produtoDevolvido: 'p', voltouEstoque: i >= 2 });
    const out = m.calcular({ registros: { GestaoTroca: trocas } }, ctx);
    assert.strictEqual(out.resumo.troca.v, 5);
  });
  await t('M15.4 inventário sem venda do período → índice "falta dado"', () => {
    assert.strictEqual(c.indicePerda(200000, 197000, null), null);
    const out = m.calcular({ registros: { GestaoInventario: [{ data: '2027-03-20', estoqueSistemaCusto: 200000, estoqueContadoCusto: 197000, vendaPeriodo: null }] } }, ctx);
    assert.strictEqual(out.resumo.inventario, null);
    assert.strictEqual(out.itens.inventario[0].linhas[0].v.v, null);
  });
  await t('M15 perda por causa e motivo do cancelamento', () => {
    const pc = c.porCausa({ perdas: [{ causa: 'avaria', valorCusto: 300 }], inventarios: [{ estoqueSistemaCusto: 1000, estoqueContadoCusto: 900 }], trocas: [{ voltouEstoque: false, valorCusto: 100 }], descontoOutro: null });
    assert.strictEqual(pc.total, 500); assert.strictEqual(r1(pc.linhas[0].pct), 60);
    assert.strictEqual(c.motivoDoNote('CANCELADA (cliente desistiu) | obs'), 'cliente desistiu');
  });
  await t('M15 loja vazia: todos os itens com "falta dado"', async () => {
    const p = await h.engine.painel(h.dbVazio(), m, 's1', {}, new Date('2027-06-15T15:00:00Z'));
    for (const r of p.resumo) assert.strictEqual(r.valor, null, r.nome);
  });
};
