// Mecanismo 6 — Diagnóstico de loja (seção 16). Não cria tabela:
// usa vendas, itens, a contagem da seção 15, os atendimentos do mecanismo 2 e a data de abertura.
'use strict';

const { has, div, pct, variacao, V } = require('../base/num');
const dados = require('../base/dados');
const tabelas = require('../base/tabelas');

const SENS = 'https://www.sensormatic.com/resources/ar/2022/deconstruct-store-performance-blog';
const SITOO = 'https://sitoo.com/resources/3-in-store-metrics-retailers-should-measure-to-maximize-performance';

const itens = [
  {
    id: 'fluxo', nome: 'Fluxo',
    oQueE: 'quantas pessoas entram na loja.',
    estudo: [{ frase: 'O fluxo vem, na maior parte, de fora da loja; o que a loja controla é o que acontece depois da entrada.', fonte: SENS }],
    dadoDaLoja: 'Contagem da Avaliação de ponto (seção 15).',
  },
  {
    id: 'conversao', nome: 'Conversão',
    oQueE: 'de quem entrou, quantos compraram.',
    estudo: [
      { frase: 'Varejo especializado: conversão de 15% a 30%.', fonte: 'https://www.shopify.in/retail/retail-conversion-rate' },
      { frase: 'Vestuário: conversão de 15% a 25%.', fonte: 'https://www.getdor.com/blog/2026/04/28/what-is-a-retail-conversion-rate-the-complete-guide-for-store-owners/' },
      { frase: 'Conversão caindo com fluxo estável indica problema de layout, equipe ou exposição.', fonte: 'https://www.shopify.com/id/blog/store-performance' },
    ],
    dadoDaLoja: 'Vendas do TenisCash e entradas da contagem.',
  },
  {
    id: 'tiquete', nome: 'Tíquete médio',
    oQueE: 'quanto vale, em média, cada venda.',
    estudo: [{ frase: 'Tíquete médio = itens por venda × preço médio por item.', fonte: SITOO }],
    dadoDaLoja: 'Vendas e itens vendidos do TenisCash.',
  },
  {
    id: 'venda-por-pessoa', nome: 'Venda por pessoa que entrou',
    oQueE: 'quanto a loja vende para cada pessoa que entrou.',
    estudo: [{ frase: 'Esse número separa o que a loja controla do fluxo, que vem de fora.', fonte: SENS }],
    dadoDaLoja: 'Venda do TenisCash e entradas da contagem.',
  },
  {
    id: 'mesmas-lojas', nome: 'Vendas mesmas lojas',
    oQueE: 'a venda comparada com o mesmo período do ano anterior, só em lojas com mais de 12 meses abertas.',
    estudo: [
      { frase: 'Vendas mesmas lojas consideram só lojas com mais de 12 meses, no mesmo período.', fonte: 'https://www.serasaexperian.com.br/conteudos/sss-same-store-sales/' },
      { frase: 'A Centauro registrou vendas mesmas lojas de +23,6% no 2T26, com a Copa.', fonte: 'https://investidor10.com.br/acoes/link_comunicado/SBFG3/47303/' },
    ],
    dadoDaLoja: 'Data de abertura da loja e venda mensal.',
  },
];

// ---------------------------------------------------------------- contas puras (testadas)
const conversao = (vendas, entradas) => pct(vendas, entradas);
const ticket = (valor, vendas) => div(valor, vendas);
const itensPorVenda = (itens, vendas) => div(itens, vendas);
const precoMedio = (valor, itens) => div(valor, itens);
const vendaPorPessoa = (valor, entradas) => div(valor, entradas);
// fluxo × conversão (%) × tíquete
const vendaPelaArvore = (entradas, conv, tkt) => (has(entradas) && has(conv) && has(tkt) ? entradas * (conv / 100) * tkt : null);
// vendas mesmas lojas: loja com 12 meses ou menos não entra
function mesmasLojas(mesesAberta, venda, vendaAnoAnterior) {
  if (!has(mesesAberta)) return { pct: null, texto: null };
  if (mesesAberta <= 12) return { pct: null, texto: 'loja com menos de 12 meses' };
  return { pct: variacao(venda, vendaAnoAnterior), texto: null };
}

// métricas de um intervalo
function metricas({ contagens = [], vendasDetalhe = [], atend = null, res = {} }, de, ate) {
  const ent = {}; let pass = 0; let entCap = 0; let temCap = false;
  for (const c of contagens) {
    if (c.data < de || c.data > ate) continue;
    if (has(c.entradas)) ent[c.data] = (ent[c.data] || 0) + c.entradas;
    if (has(c.passantes) && has(c.entradas) && c.passantes > 0) { pass += c.passantes; entCap += c.entradas; temCap = true; }
  }
  const dias = Object.keys(ent);
  const entradas = dias.length ? dias.reduce((s, k) => s + ent[k], 0) : null;
  const naJanela = (d) => !!ent[d];
  const vj = vendasDetalhe.filter((v) => v.dia >= de && v.dia <= ate && naJanela(v.dia));
  const vendasJ = dias.length ? vj.length : null;
  const valorJ = dias.length ? vj.reduce((s, v) => s + v.valor, 0) : null;
  const at = (atend || []).filter((a) => a.data >= de && a.data <= ate);
  const calcou = at.length ? at.filter((a) => a.calcou && naJanela(a.data)).reduce((s, a) => s + (a.quantidade || 1), 0) : null;
  return {
    dias: dias.length,
    entradas,
    passantes: temCap ? pass : null,
    captura: temCap ? pct(entCap, pass) : null,
    conversao: conversao(vendasJ, entradas),
    experimentacao: at.length ? pct(calcou, entradas) : null,
    fechamento: at.length && calcou ? pct(vendasJ, calcou) : null,
    vendaPorPessoa: vendaPorPessoa(valorJ, entradas),
    venda: res.valor == null ? null : res.valor,
    vendas: res.vendas == null ? null : res.vendas,
    ticket: ticket(res.valor, res.vendas),
    itensPorVenda: itensPorVenda(res.itens, res.vendas),
    precoMedio: precoMedio(res.valor, res.itens),
  };
}

function calcular(raw, ctx) {
  const { contagens = [], vendasDetalhe = [], atend = [], res = {}, resAnt = {}, resAnoAnt = {}, abertura = null } = raw;
  const atendL = atend && atend.length ? atend : null;
  const a = metricas({ contagens, vendasDetalhe, atend: atendL, res }, ctx.de, ctx.ate);
  const b = metricas({ contagens, vendasDetalhe, atend: atendL, res: resAnt }, ctx.deAnt, ctx.ateAnt);
  const vr = (k) => V('pct', variacao(a[k], b[k]), { sinal: true });
  const out = {}; const resumo = {};

  const topo = [{ t: 'texto', v: 'Venda da loja = Fluxo × Conversão × Tíquete médio · Fluxo = Passantes × Captura · Conversão = Experimentação × Fechamento · Tíquete médio = Itens por venda × Preço médio por item' },
    { t: 'arvore', nos: [
      { nivel: 0, rot: 'Venda da loja', v: V('brl', a.venda), variacao: vr('venda') },
      { nivel: 1, rot: 'Fluxo (entradas)', v: V('int', a.entradas), variacao: vr('entradas') },
      { nivel: 2, rot: 'Passantes', v: V('int', a.passantes), variacao: vr('passantes') },
      { nivel: 2, rot: 'Captura', v: V('pct', a.captura), variacao: vr('captura') },
      { nivel: 1, rot: 'Conversão', v: V('pct', a.conversao), variacao: vr('conversao') },
      { nivel: 2, rot: 'Experimentação', v: V('pct', a.experimentacao), variacao: vr('experimentacao') },
      { nivel: 2, rot: 'Fechamento', v: V('pct', a.fechamento), variacao: vr('fechamento') },
      { nivel: 1, rot: 'Tíquete médio', v: V('brl', a.ticket), variacao: vr('ticket') },
      { nivel: 2, rot: 'Itens por venda', v: V('num2', a.itensPorVenda), variacao: vr('itensPorVenda') },
      { nivel: 2, rot: 'Preço médio por item', v: V('brl', a.precoMedio), variacao: vr('precoMedio') },
    ] }];
  const nota = a.dias ? { t: 'texto', v: 'Contas com entradas feitas só nos dias com contagem de entradas (' + a.dias + ' dia' + (a.dias > 1 ? 's' : '') + ' no período).' } : null;
  if (nota) topo.push(nota);

  out.fluxo = [{ t: 'kv', linhas: [
    { rot: 'Entradas no período', v: V('int', a.entradas) },
    { rot: 'Variação contra o período anterior', v: V('pct', variacao(a.entradas, b.entradas), { sinal: true }), nota: b.entradas == null ? null : 'Período anterior: ' + b.entradas + ' entradas' },
  ] }].concat(nota ? [nota] : []);
  resumo.fluxo = a.entradas == null ? null : V('int', a.entradas, { sufixo: 'entradas' });

  out.conversao = [{ t: 'kv', linhas: [{ rot: 'Conversão (vendas ÷ entradas)', v: V('pct', a.conversao) }] },
    { t: 'texto', v: 'Referência do estudo: varejo especializado 15% a 30%; vestuário 15% a 25%.' }].concat(nota ? [nota] : []);
  resumo.conversao = a.conversao == null ? null : V('pct', a.conversao);

  out.tiquete = [{ t: 'kv', linhas: [
    { rot: 'Tíquete médio', v: V('brl', a.ticket) },
    { rot: 'Itens por venda', v: V('num2', a.itensPorVenda) },
    { rot: 'Preço médio por item', v: V('brl', a.precoMedio) },
    { rot: 'Vendas no período', v: V('int', a.vendas) },
  ] }];
  resumo.tiquete = a.ticket == null ? null : V('brl', a.ticket);

  out['venda-por-pessoa'] = [{ t: 'kv', linhas: [{ rot: 'Venda por pessoa que entrou', v: V('brl', a.vendaPorPessoa) }] }].concat(nota ? [nota] : []);
  resumo['venda-por-pessoa'] = a.vendaPorPessoa == null ? null : V('brl', a.vendaPorPessoa);

  const meses = abertura ? dados.mesesEntre(abertura, ctx.ate) : null;
  const ml = mesmasLojas(meses, res.valor, resAnoAnt.valor);
  if (ml.texto) {
    out['mesmas-lojas'] = [{ t: 'kv', linhas: [{ rot: 'Vendas mesmas lojas', v: V('texto', ml.texto), nota: 'Aberta em ' + abertura }] }];
    resumo['mesmas-lojas'] = V('texto', ml.texto);
  } else if (abertura) {
    out['mesmas-lojas'] = [{ t: 'kv', linhas: [
      { rot: 'Venda do período contra o mesmo período do ano anterior', v: V('pct', ml.pct, { sinal: true }) },
      { rot: 'Venda do período', v: V('brl', res.valor) },
      { rot: 'Mesmo período do ano anterior', v: V('brl', resAnoAnt.valor) },
    ] }];
    resumo['mesmas-lojas'] = ml.pct == null ? null : V('pct', ml.pct, { sinal: true });
  } else out['mesmas-lojas'] = [{ t: 'falta', motivo: 'data de abertura da loja' }];

  return { topo, itens: out, resumo };
}

async function carregar(db, lojaId, ctx) {
  const specAtend = require('./m02-caminho-do-cliente').tabelas[0];
  const [contagens, vendasDetalhe, atend, res, resAnt, resAnoAnt, abertura] = await Promise.all([
    dados.contagens(db, lojaId),
    dados.vendasDetalhe(db, lojaId, ctx.deAnt, ctx.ate),
    tabelas.listar(db, specAtend, lojaId).catch(() => []),
    dados.vendas(db, lojaId, ctx.de, ctx.ate),
    dados.vendas(db, lojaId, ctx.deAnt, ctx.ateAnt),
    dados.vendas(db, lojaId, dados.somaAnos(ctx.de, -1), dados.somaAnos(ctx.ate, -1)),
    dados.dataAbertura(db, lojaId),
  ]);
  return { contagens, vendasDetalhe, atend, res, resAnt, resAnoAnt, abertura };
}

module.exports = {
  slug: 'diagnostico-de-loja', titulo: 'Diagnóstico de loja',
  definicao: 'Por que a venda da loja subiu ou caiu, e qual número atacar primeiro.',
  abertura: [
    { frase: 'A venda é o produto de fluxo, conversão e venda média.', fonte: 'https://storetraffic.com/retailing/what-is-the-retail-equation/' },
    { frase: 'A venda média é itens por venda vezes preço médio por item.', fonte: SITOO },
    { frase: 'Um estudo acadêmico decompôs a venda em fluxo na frente, taxa de entrada, taxa de fechamento e gasto médio.', fonte: 'https://pubsonline.informs.org/doi/fpi/10.1287/mksc.20.2.194.10192' },
  ],
  itens, tabelas: [], carregar, calcular,
  contas: { conversao, ticket, itensPorVenda, precoMedio, vendaPorPessoa, vendaPelaArvore, mesmasLojas, metricas },
};
