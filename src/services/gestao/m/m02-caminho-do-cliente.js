// Mecanismo 2 — Caminho do cliente (seção 16).
// Itens 1 a 5: a pessoa é consumidor. Item 6: já é cliente.
'use strict';

const { has, n, pct, V } = require('../base/num');
const dados = require('../base/dados');
const { semana } = require('../avaliacaoPontoCalc');
const pontoCalc = require('../avaliacaoPontoCalc');
const { ORIGENS, rotulo } = require('../vendaCampos');

const MCK = 'https://www.mckinsey.com/capabilities/growth-marketing-and-sales/our-insights/the-consumer-decision-journey';
const MCK2 = 'https://mckinsey.com/~/media/McKinsey/Business%20Functions/Marketing%20and%20Sales/Our%20Insights/The%20new%20battleground%20for%20marketing%20led%20growth/The-new-battleground-for-marketing-led-growth.ashx';
const CSA = 'https://chainstoreage.com/news/study-points-importance-human-touch-shopping-journey';
const CSN = 'https://csnews.com/study-reveals-front-line-staff-major-factor-customer-dissatisfaction';

const itens = [
  {
    id: 'saber', nome: 'Saber',
    oQueE: 'o consumidor fica sabendo que a loja existe e passa a lembrar dela quando surge a necessidade.',
    estudo: [{ frase: 'Quando começa a decidir, o consumidor já tem um grupo pequeno de opções na cabeça. A marca que está nesse grupo inicial pode ter até três vezes mais chance de ser comprada do que a que não está.', fonte: MCK }],
    dadoDaLoja: 'Clientes novos por semana (primeira compra registrada no TenisCash), por loja. Vem sozinho das vendas.',
  },
  {
    id: 'querer', nome: 'Querer',
    oQueE: 'o consumidor passa a querer comprar na loja.',
    estudo: [
      { frase: 'Na fase de avaliação, as opções entram e saem da lista até a hora da compra.', fonte: MCK2 },
      { frase: 'Dois terços dos contatos que pesam nessa fase vêm do próprio consumidor indo atrás: avaliações na internet e indicação de amigos e família.', fonte: MCK },
    ],
    dadoDaLoja: 'Em cada venda, o campo "Por quem você veio", marcado no PDV.',
  },
  {
    id: 'entrar', nome: 'Entrar',
    oQueE: 'o consumidor que passa na frente entra na loja.',
    estudo: [{ frase: 'É a captura: de quem passa, quantos entram. Exemplo do estudo: 1.000 passam, 80 entram, captura de 8%.', fonte: 'https://www.getdor.com/blog/2026/08/25/retail-capture-rate/' }],
    dadoDaLoja: 'Vem da contagem da Avaliação de ponto (passantes e entradas).',
  },
  {
    id: 'experimentar', nome: 'Experimentar',
    oQueE: 'o consumidor toca, calça ou veste o produto.',
    estudo: [
      { frase: 'Só de tocar um objeto, a pessoa passa a sentir que ele é mais dela.', fonte: 'https://academic.oup.com/jcr/article-abstract/36/3/434/2900262' },
      { frase: 'Quem tocou aceitou pagar mais pelo produto.', fonte: 'https://content.time.com/time/quotes/0,26174,1889081,00.html' },
      { frase: 'Se o produto não é agradável ao toque, o efeito se inverte.', fonte: 'https://www.eurekalert.org/news-releases/505886' },
      { frase: '91% de quem procura artigo esportivo fala com vendedor.', fonte: 'https://www.pymnts.com/?p=235148' },
    ],
    dadoDaLoja: 'No registro de atendimento do vendedor, o botão "calçou / experimentou" (sim ou não).',
  },
  {
    id: 'comprar', nome: 'Comprar',
    oQueE: 'o consumidor fecha a compra.',
    estudo: [
      { frase: '40% compraram depois de uma boa conversa com o vendedor, contra 28% sem conversa; o valor da compra subiu 81%.', fonte: CSA },
      { frase: 'Entre os consumidores que tiveram algum problema na compra, 33% não acharam vendedor para ajudar; por falta de ajuda, o varejo perde 6% dos consumidores.', fonte: CSN },
      { frase: 'Um em cada três consumidores conta o problema para outras pessoas, e cada um conta, em média, para quatro.', fonte: CSN },
    ],
    dadoDaLoja: 'Vendas do TenisCash e entradas da contagem.',
  },
  {
    id: 'voltar', nome: 'Voltar',
    oQueE: 'o cliente compra de novo.',
    estudo: [
      { frase: 'O cliente pode voltar direto na mesma loja, sem procurar outras: é o ciclo de fidelidade.', fonte: MCK2 },
      { frase: 'Uma boa conversa com o vendedor elevou de 57% para 64% os que voltam à loja.', fonte: CSA },
      { frase: 'Aumentar a retenção em 5% elevou o lucro entre 25% e 95%.', fonte: 'https://www.cio.com/article/270943/it-organization-customer-relations-how-to-build-customer-loyalty-in-an-internet-world.html' },
      { frase: 'Retenção de referência: calçados 22,2%; esporte 27,8%.', fonte: 'https://www.shopify.com/il/blog/average-customer-retention-rate-by-industry' },
      { frase: 'Retenção = (clientes no fim do período − clientes novos) ÷ clientes no início × 100.', fonte: 'https://www.shopify.com/ae/enterprise/blog/ecommerce-customer-retention' },
    ],
    dadoDaLoja: 'Compras dos clientes no TenisCash. Cliente ativo = comprou na loja nos 12 meses anteriores à data.',
  },
];

const tabelas = [
  {
    nome: 'GestaoAtendimento', titulo: 'Atendimento do vendedor', item: 'experimentar', ordem: '"data" DESC, "createdAt" DESC',
    ajuda: 'Um registro por atendimento. Para lançar vários de uma vez, use a quantidade.',
    campos: [
      { k: 'data', t: 'date', rot: 'Data', obrig: true },
      { k: 'vendedor', t: 'vendedor', rot: 'Vendedor' },
      { k: 'calcou', t: 'bool', rot: 'Calçou / experimentou', obrig: true },
      { k: 'quantidade', t: 'int', rot: 'Quantidade de atendimentos', obrig: true, min: 1, max: 1000, padrao: 1 },
    ],
  },
];

// ---------------------------------------------------------------- contas puras (testadas)
const experimentacao = (calcou, entradas) => pct(calcou, entradas);
const fechamento = (vendas, calcou) => pct(vendas, calcou);
const conversao = (vendas, entradas) => pct(vendas, entradas);
const retencao = (fim, novos, inicio) => (has(fim) && has(novos) ? pct(fim - novos, inicio) : null);
function recompra60(compras, de, ate) {
  // compras: [{cliente, dia}] ordenadas; quem comprou no período e comprou de novo em até 60 dias depois dessa compra
  const porCliente = new Map();
  for (const c of compras) { if (!porCliente.has(c.cliente)) porCliente.set(c.cliente, []); porCliente.get(c.cliente).push(c.dia); }
  let base = 0; let voltaram = 0;
  for (const dias of porCliente.values()) {
    dias.sort();
    const i = dias.findIndex((d) => d >= de && d <= ate);
    if (i < 0) continue;
    base += 1;
    const limite = dados.somaDias(dias[i], 60);
    if (dias.slice(i + 1).some((d) => d <= limite)) voltaram += 1;
  }
  return { base, voltaram, pct: base ? pct(voltaram, base) : null };
}
function participacaoOrigem(vendas) {
  const com = vendas.filter((v) => v.origem);
  if (!com.length) return null;
  const cont = {};
  for (const v of com) cont[v.origem] = (cont[v.origem] || 0) + 1;
  return ORIGENS.map(([k, rot]) => ({ origem: k, rotulo: rot, vendas: cont[k] || 0, pct: pct(cont[k] || 0, com.length) }))
    .filter((x) => x.vendas > 0).sort((a, b) => b.vendas - a.vendas).map((x) => Object.assign(x, { total: com.length }));
}
// base de clientes ativos numa data (comprou nos 365 dias até ela)
function ativos(compras, data) {
  const ini = dados.somaDias(data, -364);
  const s = new Set();
  for (const c of compras) if (c.dia >= ini && c.dia <= data) s.add(c.cliente);
  return s.size;
}

// dias com contagem de entradas dentro do período: as contas de entrada usam só esses dias
function diasComEntrada(contagens, de, ate) {
  const m = {};
  for (const c of contagens) if (c.data >= de && c.data <= ate && has(c.entradas)) m[c.data] = (m[c.data] || 0) + c.entradas;
  return m;
}

function calcular(raw, ctx) {
  const { registros = {}, compras = [], vendasDetalhe = [], contagens = [] } = raw;
  const atend = (registros.GestaoAtendimento || []).filter((a) => a.data >= ctx.de && a.data <= ctx.ate);
  const out = {}; const resumo = {};

  // 1 Saber — clientes novos por semana
  const primeira = new Map();
  for (const c of compras) if (!primeira.has(c.cliente)) primeira.set(c.cliente, c.dia);
  if (compras.length) {
    const semanas = [];
    let d = ctx.ate;
    for (let i = 0; i < 5; i += 1) { semanas.push(semana(d)); d = dados.somaDias(d, -7); }
    const cont = {};
    for (const dia of primeira.values()) { const s = semana(dia); cont[s] = (cont[s] || 0) + 1; }
    out.saber = [{ t: 'tabela', cols: [{ rot: 'Semana' }, { rot: 'Clientes novos', n: true }], linhas: semanas.map((s, i) => [{ tipo: 'texto', v: s + (i === 0 ? ' (semana atual)' : '') }, V('int', cont[s] || 0)]) }];
    resumo.saber = V('int', cont[semanas[0]] || 0, { sufixo: 'clientes novos na semana' });
  }

  // 2 Querer — origem das vendas
  const orig = participacaoOrigem(vendasDetalhe);
  if (orig) {
    out.querer = [{ t: 'tabela', cols: [{ rot: 'Por quem você veio' }, { rot: 'Vendas', n: true }, { rot: 'Participação', n: true }], linhas: orig.map((o) => [{ tipo: 'texto', v: o.rotulo }, V('int', o.vendas), V('pct', o.pct)]) },
      { t: 'texto', v: orig[0].total + ' vendas com origem registrada no período.' }];
    resumo.querer = V('pct', orig[0].pct, { prefixo: orig[0].rotulo });
  }

  // 3 Entrar — captura da semana (contagem da seção 15)
  const cap = pontoCalc.captura(contagens);
  if (cap && cap.ultimaSemana) {
    out.entrar = [{ t: 'kv', linhas: [{ rot: 'Captura da semana ' + cap.ultimaSemana.semana, v: V('pct', cap.ultimaSemana.pct) }] },
      { t: 'tabela', cols: [{ rot: 'Semana' }, { rot: 'Passantes', n: true }, { rot: 'Entradas', n: true }, { rot: 'Captura', n: true }], linhas: cap.porSemana.map((s) => [{ tipo: 'texto', v: s.semana }, V('int', s.passantes), V('int', s.entradas), V('pct', s.pct)]) }];
    resumo.entrar = V('pct', cap.ultimaSemana.pct);
  }

  // 4 e 5 — só nos dias que têm contagem de entradas
  const ent = diasComEntrada(contagens, ctx.de, ctx.ate);
  const diasC = Object.keys(ent);
  const entradas = diasC.length ? diasC.reduce((s, k) => s + ent[k], 0) : null;
  const naJanela = (dia) => !!ent[dia];
  const calcouN = atend.length ? atend.filter((a) => a.calcou && naJanela(a.data)).reduce((s, a) => s + (a.quantidade || 1), 0) : null;
  const vendasN = diasC.length ? vendasDetalhe.filter((v) => naJanela(v.dia)).length : null;
  const nota = diasC.length ? { t: 'texto', v: 'Conta feita só nos dias com contagem de entradas (' + diasC.length + ' dia' + (diasC.length > 1 ? 's' : '') + ' no período).' } : null;
  const exp = atend.length ? experimentacao(calcouN, entradas) : null;
  out.experimentar = [{ t: 'kv', linhas: [
    { rot: 'Experimentação', v: V('pct', exp) },
    { rot: 'Atendimentos com "calçou"', v: V('int', calcouN) },
    { rot: 'Entradas', v: V('int', entradas) },
  ] }].concat(nota ? [nota] : []);
  resumo.experimentar = exp == null ? null : V('pct', exp);

  const fech = atend.length && calcouN ? fechamento(vendasN, calcouN) : null;
  const conv = conversao(vendasN, entradas);
  out.comprar = [{ t: 'kv', linhas: [
    { rot: 'Fechamento (vendas ÷ "calçou")', v: V('pct', fech) },
    { rot: 'Conversão (vendas ÷ entradas)', v: V('pct', conv) },
    { rot: 'Vendas', v: V('int', vendasN) },
  ] }].concat(nota ? [nota] : []);
  resumo.comprar = conv == null ? null : V('pct', conv, { prefixo: 'conversão' });

  // 6 Voltar — recompra em 60 dias e retenção
  if (compras.length) {
    const rc = recompra60(compras, ctx.de, ctx.ate);
    let novos = 0;
    for (const dia of primeira.values()) if (dia >= ctx.de && dia <= ctx.ate) novos += 1;
    const inicio = ativos(compras, dados.somaDias(ctx.de, -1));
    const fim = ativos(compras, ctx.ate);
    const ret = retencao(fim, novos, inicio);
    out.voltar = [{ t: 'kv', linhas: [
      { rot: 'Recompra em 60 dias', v: V('pct', rc.pct), nota: rc.base ? rc.voltaram + ' de ' + rc.base + ' clientes que compraram no período' : null },
      { rot: 'Retenção do período', v: V('pct', ret) },
      { rot: 'Clientes ativos no início', v: V('int', inicio) },
      { rot: 'Clientes ativos no fim', v: V('int', fim) },
      { rot: 'Clientes novos no período', v: V('int', novos) },
    ] }, { t: 'texto', v: 'Referência do estudo: retenção em calçados 22,2%; em esporte 27,8%.' }];
    resumo.voltar = rc.pct == null ? null : V('pct', rc.pct, { prefixo: 'recompra em 60 dias' });
  }

  return { itens: out, resumo };
}

async function carregar(db, lojaId, ctx) {
  const [compras, vendasDetalhe, contagens] = await Promise.all([
    dados.comprasClientes(db, lojaId, ctx.hoje),
    dados.vendasDetalhe(db, lojaId, ctx.de, ctx.ate),
    dados.contagens(db, lojaId),
  ]);
  return { compras, vendasDetalhe, contagens };
}

module.exports = {
  slug: 'caminho-do-cliente', titulo: 'Caminho do cliente',
  definicao: 'O caminho que a pessoa faz desde não conhecer a loja até voltar a comprar.',
  abertura: [
    { frase: 'A decisão de compra é um caminho circular, com quatro fases: consideração inicial, avaliação ativa (quando a pessoa pesquisa), fechamento (quando compra) e pós-compra (quando usa o produto).', fonte: MCK },
    { frase: 'Nos itens 1 a 5 a pessoa é consumidor; no item 6 ela já é cliente.' },
  ],
  itens, tabelas, carregar, calcular,
  contas: { experimentacao, fechamento, conversao, retencao, recompra60, participacaoOrigem, rotuloOrigem: (v) => rotulo(ORIGENS, v), n },
};
