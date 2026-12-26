// Mecanismo 15 — Perdas (seção 16).
// Quanto do estoque some sem virar venda, por qual motivo e em qual loja.
'use strict';

const { has, pct, V } = require('../base/num');
const dados = require('../base/dados');
const tabelas = require('../base/tabelas');
const { PERDA, INVENTARIO, TROCA, PEDIDO, CAUSAS_PERDA } = require('./compartilhadas');

const NOTA = 'O estudo não traz um número de referência para esta conta. A medida é da própria loja.';

const itens = [
  {
    id: 'conhecida', nome: 'Perda conhecida',
    oQueE: 'perda que se sabe de onde veio: avaria, defeito sem reposição, produto danificado.',
    estudo: [{ frase: 'Cerca de 70% das perdas do varejo brasileiro vieram de quebra operacional, furto interno e externo e erro de inventário.', fonte: 'https://centraldovarejo.com.br/fraude-no-varejo-o-que-e-tipos-e-como-prevenir/' }],
    dadoDaLoja: 'Cada perda: data, modelo, número, quantidade, valor a custo, causa.',
  },
  {
    id: 'inventario', nome: 'Diferença de inventário',
    oQueE: 'a diferença entre o estoque do sistema e o contado, sem causa conhecida.',
    estudo: [
      { frase: 'O varejo brasileiro perdeu R$ 42,1 bilhões em 2025, e o índice médio de perdas subiu de 1,51% para 1,65% do faturamento.', fonte: 'https://gironews.com/negocios/varejo-brasileiro-registra-r-421-bilhoes-em-perdas-no-ano-de-2025/' },
      { frase: 'Nos EUA, a perda média foi de 1,6% da venda em 2022.', fonte: 'https://nrf.com/media-center/press-releases/shrink-accounted-over-112-billion-industry-losses-2022-according-nrf' },
    ],
    dadoDaLoja: 'Inventário geral: data, estoque do sistema a custo, estoque contado a custo, venda do período.',
  },
  {
    id: 'causa', nome: 'Perda por causa',
    oQueE: 'de onde vem cada parte da perda.',
    estudo: [{ frase: 'Nos EUA, em 2022, a perda se dividiu em 36% furto externo, 29% furto interno e 27% falha de processo.', fonte: 'https://www.retaildive.com/news/retail-shrink-theft-changed-little-in-2022/694844/' }],
    dadoDaLoja: 'Causa registrada nos itens 1, 2 e 4 a 6.',
  },
  {
    id: 'recebimento', nome: 'Recebimento',
    oQueE: 'o que chegou bate com a nota do fornecedor.',
    estudo: [{ nota: NOTA }],
    dadoDaLoja: 'Em cada recebimento, pares da nota e pares conferidos (dos pedidos do mecanismo Planejamento de compra).',
  },
  {
    id: 'desconto', nome: 'Desconto e cancelamento',
    oQueE: 'descontos e cancelamentos feitos fora da regra.',
    estudo: [{ nota: NOTA }],
    dadoDaLoja: 'Descontos com motivo (mecanismo Preço, margem e remarcação) e cancelamentos de venda com motivo e usuário. Vem sozinho das vendas do TenisCash.',
  },
  {
    id: 'troca', nome: 'Troca sem retorno',
    oQueE: 'troca registrada sem o produto voltar ao estoque.',
    estudo: [{ nota: NOTA }],
    dadoDaLoja: 'Cada troca: data, produto devolvido, produto entregue, produto devolvido voltou ao estoque (sim ou não).',
  },
];

const tabelasM15 = [PERDA, INVENTARIO, TROCA];

// ---------------------------------------------------------------- contas puras (testadas)
// índice de perda = (sistema − contado) ÷ venda do período × 100
const indicePerda = (sistema, contado, venda) => (has(sistema) && has(contado) ? pct(sistema - contado, venda) : null);
// divergência do recebimento = (pares da nota − conferidos) ÷ pares da nota × 100
const divergencia = (nota, conferidos) => (has(nota) && has(conferidos) ? pct(nota - conferidos, nota) : null);
const trocaSemRetorno = (semRetorno, trocas) => pct(semRetorno, trocas);
function somaPeriodo(lista, campo, de, ate, chaveData = 'data') {
  return lista.filter((r) => r[chaveData] && r[chaveData] >= de && r[chaveData] <= ate && has(r[campo])).reduce((s, r) => s + r[campo], 0);
}
const rotCausa = (k) => { const o = CAUSAS_PERDA.find((x) => x[0] === k); return o ? o[1] : k; };

function porCausa({ perdas, inventarios, trocas, descontoOutro }) {
  const m = {};
  const add = (k, v) => { if (has(v) && v > 0) m[k] = (m[k] || 0) + v; };
  for (const p of perdas) add(rotCausa(p.causa), p.valorCusto);
  for (const i of inventarios) if (has(i.estoqueSistemaCusto) && has(i.estoqueContadoCusto)) add(i.causa ? rotCausa(i.causa) : 'Diferença de inventário sem causa conhecida', i.estoqueSistemaCusto - i.estoqueContadoCusto);
  for (const t of trocas) if (t.voltouEstoque === false) add('Troca sem retorno', t.valorCusto);
  add('Desconto fora da regra (motivo "outro")', descontoOutro);
  const total = Object.values(m).reduce((s, x) => s + x, 0);
  if (!total) return null;
  return { total, linhas: Object.keys(m).map((k) => ({ causa: k, valor: m[k], pct: pct(m[k], total) })).sort((a, b) => b.valor - a.valor) };
}

function calcular(raw, ctx) {
  const { registros = {}, pedidos = [], vendasDetalhe = [], cancelamentos = [], vendaPeriodo = null, vendedores = [] } = raw;
  const perdas = registros.GestaoPerda || [];
  const invs = registros.GestaoInventario || [];
  const trocas = registros.GestaoTroca || [];
  const out = {}; const resumo = {};
  const mes = ctx.ate.slice(0, 7);
  const noPer = (r) => r.data >= ctx.de && r.data <= ctx.ate;

  // 1 Perda conhecida
  if (perdas.length) {
    const doMes = perdas.filter((p) => p.data.slice(0, 7) === mes).reduce((s, p) => s + p.valorCusto, 0);
    const doPer = somaPeriodo(perdas, 'valorCusto', ctx.de, ctx.ate);
    out.conhecida = [{ t: 'kv', linhas: [{ rot: 'Perda conhecida no mês ' + mes, v: V('brl', doMes) }, { rot: 'Perda conhecida no período', v: V('brl', doPer) }] }];
    resumo.conhecida = V('brl', doMes, { sufixo: 'no mês' });
  }

  // 2 Diferença de inventário (último inventário)
  if (invs.length) {
    const ult = invs.slice().sort((a, b) => (a.data < b.data ? 1 : -1))[0];
    const ind = indicePerda(ult.estoqueSistemaCusto, ult.estoqueContadoCusto, ult.vendaPeriodo);
    const dif = has(ult.estoqueSistemaCusto) && has(ult.estoqueContadoCusto) ? ult.estoqueSistemaCusto - ult.estoqueContadoCusto : null;
    out.inventario = [{ t: 'kv', linhas: [
      { rot: 'Índice de perda (inventário de ' + ult.data.split('-').reverse().join('/') + ')', v: V('pct', ind) },
      { rot: 'Diferença (sistema − contado)', v: V('brl', dif) },
      { rot: 'Venda do período', v: V('brl', ult.vendaPeriodo) },
    ] }, { t: 'texto', v: 'Referência: varejo brasileiro 1,65%.' }];
    if (invs.length > 1) {
      out.inventario.push({ t: 'tabela', cols: [{ rot: 'Inventário' }, { rot: 'Diferença', n: true }, { rot: 'Índice', n: true }],
        linhas: invs.map((i) => [V('data', i.data), V('brl', has(i.estoqueSistemaCusto) && has(i.estoqueContadoCusto) ? i.estoqueSistemaCusto - i.estoqueContadoCusto : null), V('pct', indicePerda(i.estoqueSistemaCusto, i.estoqueContadoCusto, i.vendaPeriodo))]) });
    }
    resumo.inventario = ind == null ? null : V('pct', ind);
  }

  // 5 Desconto e cancelamento (usado também na causa)
  const descOutro = vendasDetalhe.filter((v) => v.motivoDesconto === 'outro');
  const valorDescOutro = descOutro.length ? descOutro.reduce((s, v) => s + v.desconto, 0) : null;

  // 3 Perda por causa (no período)
  const pc = porCausa({ perdas: perdas.filter(noPer), inventarios: invs.filter(noPer), trocas: trocas.filter(noPer), descontoOutro: valorDescOutro });
  if (pc) {
    out.causa = [{ t: 'tabela', cols: [{ rot: 'Causa' }, { rot: 'Valor', n: true }, { rot: 'Parte da perda', n: true }], linhas: pc.linhas.map((l) => [{ tipo: 'texto', v: l.causa }, V('brl', l.valor), V('pct', l.pct)]) },
      { t: 'texto', v: 'Perda total do período: R$ ' + pc.total.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '. A divergência de recebimento (item 4) é em pares e não entra em reais.' }];
    resumo.causa = V('pct', pc.linhas[0].pct, { prefixo: pc.linhas[0].causa });
  }

  // 4 Recebimento
  const comDois = pedidos.filter((p) => has(p.paresNota) && has(p.paresConferidos));
  if (comDois.length) {
    const doPer = comDois.filter((p) => { const d = p.dataChegada || p.dataPrevista; return d && d >= ctx.de && d <= ctx.ate; });
    const base = doPer.length ? doPer : comDois;
    const nota = base.reduce((s, p) => s + p.paresNota, 0); const conf = base.reduce((s, p) => s + p.paresConferidos, 0);
    const dv = divergencia(nota, conf);
    out.recebimento = [{ t: 'kv', linhas: [
      { rot: 'Divergência' + (doPer.length ? ' no período' : ' (todos os recebimentos)'), v: V('pct', dv) },
      { rot: 'Pares da nota', v: V('int', nota) }, { rot: 'Pares conferidos', v: V('int', conf) },
    ] }, { t: 'tabela', cols: [{ rot: 'Fornecedor' }, { rot: 'Chegada' }, { rot: 'Nota', n: true }, { rot: 'Conferidos', n: true }, { rot: 'Divergência', n: true }],
      linhas: base.map((p) => [{ tipo: 'texto', v: p.fornecedor }, V('data', p.dataChegada || p.dataPrevista), V('int', p.paresNota), V('int', p.paresConferidos), V('pct', divergencia(p.paresNota, p.paresConferidos))]) }];
    resumo.recebimento = V('pct', dv);
  }

  // 5 Desconto e cancelamento
  if (has(vendaPeriodo) || cancelamentos.length) {
    const nome = (id) => { const v = vendedores.find((x) => x.id === id); return v ? v.nome : (id ? 'usuário ' + String(id).slice(0, 8) : 'sem usuário'); };
    const valorCanc = cancelamentos.length ? cancelamentos.reduce((s, c) => s + c.valor, 0) : 0;
    const pd = valorDescOutro == null ? (has(vendaPeriodo) ? 0 : null) : valorDescOutro;
    const indDesc = pct(pd, vendaPeriodo);
    const indCanc = pct(valorCanc, vendaPeriodo);
    out.desconto = [{ t: 'kv', linhas: [
      { rot: 'Descontos com motivo "outro" ÷ venda', v: V('pct', indDesc), nota: pd != null ? 'R$ ' + pd.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : null },
      { rot: 'Cancelamentos ÷ venda', v: V('pct', indCanc), nota: cancelamentos.length + ' venda(s) cancelada(s)' },
      { rot: 'Venda do período', v: V('brl', vendaPeriodo) },
    ] }];
    const usu = {};
    for (const v of descOutro) { const k = v.vendedor || ''; usu[k] = usu[k] || { desc: 0, canc: 0 }; usu[k].desc += v.desconto; }
    for (const c of cancelamentos) { const k = c.usuario || ''; usu[k] = usu[k] || { desc: 0, canc: 0 }; usu[k].canc += c.valor; }
    const ks = Object.keys(usu);
    if (ks.length) {
      out.desconto.push({ t: 'tabela', titulo: 'Por usuário', cols: [{ rot: 'Usuário' }, { rot: 'Desconto "outro"', n: true }, { rot: 'Cancelado', n: true }, { rot: '% da venda', n: true }],
        linhas: ks.map((k) => [{ tipo: 'texto', v: nome(k) }, V('brl', usu[k].desc), V('brl', usu[k].canc), V('pct', pct(usu[k].desc + usu[k].canc, vendaPeriodo))]) });
    }
    if (cancelamentos.length) {
      out.desconto.push({ t: 'tabela', titulo: 'Cancelamentos', cols: [{ rot: 'Data' }, { rot: 'Valor', n: true }, { rot: 'Usuário' }, { rot: 'Motivo' }],
        linhas: cancelamentos.map((c) => [V('data', c.dia), V('brl', c.valor), { tipo: 'texto', v: nome(c.usuario) }, { tipo: 'texto', v: c.motivo || 'sem motivo' }]) });
      out.desconto.push({ t: 'texto', v: 'O motivo do cancelamento é escrito livre pelo vendedor no PDV (não há lista com "outro"); por isso o cancelamento aparece à parte, com o motivo escrito.' });
    }
    resumo.desconto = indDesc == null ? null : V('pct', indDesc, { prefixo: 'desconto "outro"' });
  }

  // 6 Troca sem retorno
  const tPer = trocas.filter(noPer);
  if (tPer.length) {
    const sem = tPer.filter((t) => t.voltouEstoque === false).length;
    const p = trocaSemRetorno(sem, tPer.length);
    out.troca = [{ t: 'kv', linhas: [{ rot: 'Trocas sem retorno', v: V('pct', p), nota: sem + ' de ' + tPer.length + ' trocas no período' }] }];
    resumo.troca = V('pct', p);
  }

  return { itens: out, resumo };
}

// motivo do cancelamento fica no note da venda: "CANCELADA (motivo) | ..."
function motivoDoNote(note) { const m = /^CANCELADA \((.*?)\)(?: \| |$)/.exec(String(note || '')); return m ? m[1] : null; }

async function carregar(db, lojaId, ctx) {
  const [pedidos, vendasDetalhe, venda, canc] = await Promise.all([
    tabelas.listar(db, PEDIDO, lojaId).catch(() => []),
    dados.vendasDetalhe(db, lojaId, ctx.de, ctx.ate),
    dados.vendas(db, lojaId, ctx.de, ctx.ate),
    db.$queryRawUnsafe(
      `SELECT ${dados.DIA('s."createdAt"')} dia, s."totalAmount" valor, s."sellerId", s."note",
         (SELECT m."metadata"->>'canceledBy' FROM "StoreStockMovement" m WHERE m."saleId" = s.id AND m."type" = 'sale_cancel' LIMIT 1) "canceladoPor"
       FROM "Sale" s WHERE s."status" IN ('canceled', 'cancelled') AND s."storeId" = $1 AND ${dados.DIA('s."createdAt"')} BETWEEN $2::date AND $3::date`,
      lojaId, ctx.de, ctx.ate).catch(() => []),
  ]);
  const cancelamentos = canc.map((c) => ({ dia: dados.iso(c.dia), valor: Number(c.valor), usuario: c.canceladoPor || c.sellerId, motivo: motivoDoNote(c.note) }));
  // nomes de quem deu desconto ou cancelou (pode ser admin, não só vendedor)
  const ids = [...new Set(vendasDetalhe.filter((v) => v.motivoDesconto === 'outro').map((v) => v.vendedor).concat(cancelamentos.map((c) => c.usuario)).filter(Boolean))];
  const vendedores = ids.length ? await db.$queryRawUnsafe(`SELECT id, name FROM "User" WHERE id = ANY($1::text[])`, ids).catch(() => []) : [];
  const vs = vendedores.map((v) => ({ id: v.id, nome: v.name }));
  return { pedidos, vendasDetalhe, cancelamentos, vendaPeriodo: venda.valor, vendedores: vs.concat(ctx.vendedores || []) };
}

module.exports = {
  slug: 'perdas', titulo: 'Perdas',
  definicao: 'Quanto do estoque some sem virar venda, por qual motivo e em qual loja.',
  itens, tabelas: tabelasM15, carregar, calcular,
  contas: { indicePerda, divergencia, trocaSemRetorno, porCausa, motivoDoNote },
};
