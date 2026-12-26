// Mecanismo 5 — Omnicanal (seção 16).
'use strict';

const { has, pct, V } = require('../base/num');
const dados = require('../base/dados');
const { TRANSFERENCIA } = require('./compartilhadas');
const { CANAIS, rotulo } = require('../vendaCampos');

const SBF = 'https://br.linkedin.com/in/ediomarleao';

const itens = [
  {
    id: 'estoque-visivel', nome: 'Estoque visível',
    oQueE: 'o consumidor consegue ver qual loja tem o modelo e o número.',
    estudo: [
      { frase: 'No Grupo SBF, os canais digitais chegaram a 37,3% das vendas brutas no 3T26, contra 33,5% um ano antes.', fonte: SBF },
      { frase: 'No mesmo trimestre, o fluxo e a conversão das lojas físicas pioraram.', fonte: 'https://quartr.com/events/grupo-sbf-s-a-sbfg3-q3-2026_F3PFEwPY' },
    ],
    dadoDaLoja: 'Estoque por modelo, número e loja, do TenisCash. Visível = produto ativo no cadastro, que é o que a consulta do QR da etiqueta mostra.',
  },
  {
    id: 'whatsapp', nome: 'WhatsApp da loja',
    oQueE: 'o atendimento da loja pelo WhatsApp.',
    estudo: [{ frase: '42% das empresas vendem pelo WhatsApp, e 60% das transações ainda acontecem na loja física.', fonte: 'https://mercadoeconsumo.com.br/28/07/2026/artigos/a-loja-nao-fecha-quando-a-porta-baixa-como-vender-mais-pelo-whatsapp-no-varejo-fisico/amp/' }],
    dadoDaLoja: 'Cada conversa: data e hora de chegada, hora da 1ª resposta, virou venda (sim ou não), vendedor.',
  },
  {
    id: 'reserva', nome: 'Reserva e retirada',
    oQueE: 'o consumidor reserva e busca na loja.',
    estudo: [{ frase: '85% dos consumidores americanos que retiram pedido na loja já compraram algo a mais na visita.', fonte: 'https://www.retaildive.com/news/most-bopis-shoppers-make-additional-purchases-in-store/549068' }],
    dadoDaLoja: 'Cada reserva: data, prazo de retirada, retirou (sim ou não), comprou item a mais (sim ou não).',
  },
  {
    id: 'transferencia', nome: 'Transferência entre lojas',
    oQueE: 'levar o par de uma loja para outra para atender o consumidor.',
    estudo: [{ nota: 'O estudo não traz um número de referência para esta conta. A medida é da própria loja.' }],
    dadoDaLoja: 'As transferências do PDV recebidas nesta loja entram sozinhas; virou venda = algum item vendido nesta loja em até 30 dias depois do recebimento. Transferência fora do sistema entra no formulário.',
  },
  {
    id: 'carteira', nome: 'Carteira do vendedor',
    oQueE: 'o vendedor procura os clientes que já compraram com ele.',
    estudo: [{ frase: 'Cerca de 5 a cada 100 contatos com a carteira viraram venda; conversas de relacionamento converteram mais que conversas de oferta.', fonte: 'https://www.ecommercebrasil.com.br/artigos/o-caso-do-varejista-que-decidiu-correr-o-risco-de-vender' }],
    dadoDaLoja: 'Cada contato: data, vendedor, cliente, tipo (relacionamento ou oferta), virou venda em 7 dias (sim ou não).',
  },
  {
    id: 'canal', nome: 'Venda por canal',
    oQueE: 'quanto da venda começou fora da loja.',
    estudo: [{ frase: 'Grupo SBF: 37,3% das vendas brutas pelos canais digitais no 3T26.', fonte: SBF }],
    dadoDaLoja: 'Em cada venda, o canal onde ela começou (campo "Onde a venda começou" do PDV) e o vendedor. Venda sem canal não entra na conta.',
  },
];

const tabelas = [
  {
    nome: 'GestaoConversa', titulo: 'Conversa no WhatsApp', item: 'whatsapp', ordem: '"chegada" DESC',
    campos: [
      { k: 'chegada', t: 'datetime', rot: 'Chegada (data e hora)', obrig: true },
      { k: 'primeiraResposta', t: 'datetime', rot: '1ª resposta (data e hora)' },
      { k: 'virouVenda', t: 'bool', rot: 'Virou venda' },
      { k: 'vendedor', t: 'vendedor', rot: 'Vendedor' },
    ],
    validar: (r) => (r.primeiraResposta && r.primeiraResposta < r.chegada ? 'A resposta não pode ser antes da chegada.' : null),
  },
  {
    nome: 'GestaoReserva', titulo: 'Reserva', item: 'reserva', ordem: '"data" DESC',
    campos: [
      { k: 'data', t: 'date', rot: 'Data', obrig: true },
      { k: 'prazoRetirada', t: 'date', rot: 'Prazo de retirada' },
      { k: 'retirou', t: 'bool', rot: 'Retirou' },
      { k: 'comprouAMais', t: 'bool', rot: 'Comprou item a mais' },
    ],
  },
  TRANSFERENCIA,
  {
    nome: 'GestaoContatoCarteira', titulo: 'Contato com a carteira', item: 'carteira', ordem: '"data" DESC',
    campos: [
      { k: 'data', t: 'date', rot: 'Data', obrig: true },
      { k: 'vendedor', t: 'vendedor', rot: 'Vendedor' },
      { k: 'cliente', t: 'text', rot: 'Cliente' },
      { k: 'tipo', t: 'enum', rot: 'Tipo', obrig: true, ops: [['relacionamento', 'Relacionamento'], ['oferta', 'Oferta']] },
      { k: 'virouVenda', t: 'bool', rot: 'Virou venda em 7 dias' },
    ],
  },
];

// ---------------------------------------------------------------- contas puras
const taxa = (a, b) => (b ? pct(a, b) : null);
const minutosEntre = (a, b) => (a && b ? (Date.parse(b.replace(' ', 'T') + ':00Z') - Date.parse(a.replace(' ', 'T') + ':00Z')) / 60000 : null);
function tempoMedioResposta(conversas) {
  const m = conversas.map((c) => minutosEntre(c.chegada, c.primeiraResposta)).filter((x) => x != null && x >= 0);
  return m.length ? m.reduce((s, x) => s + x, 0) / m.length : null;
}
function vendaPorCanal(vendas) {
  const com = vendas.filter((v) => v.canal);
  if (!com.length) return null;
  const fora = com.filter((v) => v.canal !== 'loja').length;
  const cont = {};
  for (const v of com) cont[v.canal] = (cont[v.canal] || 0) + 1;
  return { total: com.length, fora, pct: pct(fora, com.length), porCanal: CANAIS.filter(([k]) => cont[k]).map(([k, rot]) => ({ canal: k, rotulo: rot, vendas: cont[k], pct: pct(cont[k], com.length) })) };
}
function estoqueVisivel(estoque) {
  const modelos = new Map();
  for (const e of estoque) modelos.set(e.productId, modelos.get(e.productId) || e.ativo);
  if (!modelos.size) return null;
  const vis = [...modelos.values()].filter(Boolean).length;
  return { modelos: modelos.size, visiveis: vis, pct: pct(vis, modelos.size) };
}

function calcular(raw, ctx) {
  const { registros = {}, estoque = [], vendasDetalhe = [], transfSistema = [] } = raw;
  const noP = (d) => d && d.slice(0, 10) >= ctx.de && d.slice(0, 10) <= ctx.ate;
  const out = {}; const resumo = {};

  const ev = estoqueVisivel(estoque);
  if (ev) {
    out['estoque-visivel'] = [{ t: 'kv', linhas: [{ rot: 'Modelos com estoque visível', v: V('pct', ev.pct), nota: ev.visiveis + ' de ' + ev.modelos + ' modelos em estoque na loja' }] }];
    resumo['estoque-visivel'] = V('pct', ev.pct);
  }

  const conv = (registros.GestaoConversa || []).filter((c) => noP(c.chegada));
  if (conv.length) {
    const tm = tempoMedioResposta(conv);
    const cv = taxa(conv.filter((c) => c.virouVenda === true).length, conv.length);
    out.whatsapp = [{ t: 'kv', linhas: [
      { rot: 'Tempo de resposta (média até a 1ª resposta)', v: V('minutos', tm) },
      { rot: 'Conversão da conversa', v: V('pct', cv) },
      { rot: 'Conversas no período', v: V('int', conv.length) },
    ] }];
    resumo.whatsapp = tm == null ? null : V('minutos', tm, { prefixo: 'tempo de resposta' });
  }

  const res = (registros.GestaoReserva || []).filter((r) => noP(r.data));
  if (res.length) {
    const ret = res.filter((r) => r.retirou === true);
    const cumprida = taxa(ret.length, res.length);
    out.reserva = [{ t: 'kv', linhas: [
      { rot: 'Retirada cumprida', v: V('pct', cumprida), nota: ret.length + ' de ' + res.length + ' reservas' },
      { rot: 'Compra a mais na retirada', v: V('pct', taxa(ret.filter((r) => r.comprouAMais === true).length, ret.length)) },
    ] }];
    resumo.reserva = V('pct', cumprida, { prefixo: 'retirada cumprida' });
  }

  const man = (registros.GestaoTransferencia || []).filter((r) => noP(r.data) && r.virouVenda != null);
  const sis = transfSistema.filter((x) => noP(x.dia));
  const totT = man.length + sis.length;
  if (totT) {
    const vir = man.filter((r) => r.virouVenda).length + sis.filter((x) => x.virou).length;
    const p = taxa(vir, totT);
    out.transferencia = [{ t: 'kv', linhas: [
      { rot: 'Transferências que viraram venda', v: V('pct', p), nota: vir + ' de ' + totT + ' (' + sis.length + ' do PDV, ' + man.length + ' fora do sistema)' },
    ] }];
    resumo.transferencia = V('pct', p);
  }

  const cont = (registros.GestaoContatoCarteira || []).filter((c) => noP(c.data) && c.virouVenda != null);
  if (cont.length) {
    const por = (tipo) => { const l = tipo ? cont.filter((c) => c.tipo === tipo) : cont; return taxa(l.filter((c) => c.virouVenda).length, l.length); };
    out.carteira = [{ t: 'kv', linhas: [
      { rot: 'Conversão da carteira', v: V('pct', por(null)), nota: cont.length + ' contatos' },
      { rot: 'Relacionamento', v: V('pct', por('relacionamento')) },
      { rot: 'Oferta', v: V('pct', por('oferta')) },
    ] }, { t: 'texto', v: 'Referência do estudo: cerca de 5%.' }];
    resumo.carteira = V('pct', por(null));
  }

  const vc = vendaPorCanal(vendasDetalhe);
  if (vc) {
    out.canal = [{ t: 'kv', linhas: [{ rot: 'Vendas iniciadas fora da loja', v: V('pct', vc.pct), nota: vc.fora + ' de ' + vc.total + ' vendas com canal registrado' }] },
      { t: 'tabela', cols: [{ rot: 'Canal' }, { rot: 'Vendas', n: true }, { rot: 'Participação', n: true }], linhas: vc.porCanal.map((c) => [V('texto', c.rotulo), V('int', c.vendas), V('pct', c.pct)]) }];
    resumo.canal = V('pct', vc.pct);
  }
  return { itens: out, resumo };
}

async function carregar(db, lojaId, ctx) {
  const [estoque, vendasDetalhe, ts] = await Promise.all([
    dados.estoque(db, lojaId),
    dados.vendasDetalhe(db, lojaId, ctx.de, ctx.ate),
    db.$queryRawUnsafe(
      `SELECT t.id, ${dados.DIA('t."receivedAt"')} dia,
         EXISTS (SELECT 1 FROM "StockTransferItem" ti JOIN "SaleItem" si ON si."productSizeId" = ti."productSizeId" JOIN "Sale" s ON s.id = si."saleId"
           WHERE ti."transferId" = t.id AND s."status" = 'completed' AND s."storeId" = t."toStoreId"
             AND s."createdAt" >= t."receivedAt" AND s."createdAt" <= t."receivedAt" + INTERVAL '30 days') virou
       FROM "StockTransfer" t WHERE t."toStoreId" = $1 AND t."status" = 'received' AND t."receivedAt" IS NOT NULL
         AND ${dados.DIA('t."receivedAt"')} BETWEEN $2::date AND $3::date`, lojaId, ctx.de, ctx.ate).catch(() => []),
  ]);
  return { estoque, vendasDetalhe, transfSistema: ts.map((r) => ({ id: r.id, dia: dados.iso(r.dia), virou: !!r.virou })) };
}

module.exports = {
  slug: 'omnicanal', titulo: 'Omnicanal',
  definicao: 'Vender o estoque das lojas por todos os canais que o consumidor e o cliente já usam.',
  itens, tabelas, carregar, calcular,
  contas: { taxa, minutosEntre, tempoMedioResposta, vendaPorCanal, estoqueVisivel, rotuloCanal: (v) => rotulo(CANAIS, v), has },
};
