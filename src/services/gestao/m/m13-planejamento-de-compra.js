// Mecanismo 13 — Planejamento de compra (seção 16).
'use strict';

const { has, pct, variacao, r, V } = require('../base/num');
const dados = require('../base/dados');
const tabelas = require('../base/tabelas');
const { PEDIDO, CATEGORIA } = require('./compartilhadas');

const SHOPIFY_OTB = 'https://www.shopify.com/retail/open-to-buy-plans';

const itens = [
  {
    id: 'plano', nome: 'Plano de venda',
    oQueE: 'quanto se espera vender por mês, categoria e loja.',
    estudo: [{ frase: 'As primeiras semanas de venda, ajustadas por preço e disponibilidade, preveem bem a venda total do produto; mesmo assim, a maioria das redes estudadas não usava esse dado.', fonte: 'https://www.library.hbs.edu/working-knowledge/rocket-science-retailing' }],
    dadoDaLoja: 'Venda planejada por mês, categoria e loja, a preço de venda. A venda real vem das vendas do TenisCash (categoria pela regra do Mix por categoria).',
  },
  {
    id: 'estoque-final', nome: 'Estoque final desejado',
    oQueE: 'com quanto estoque a loja quer terminar cada mês.',
    estudo: [{ frase: 'O plano está bom quando o estoque real do fim do mês fica a menos de 5% do previsto.', fonte: SHOPIFY_OTB }],
    dadoDaLoja: 'Estoque final desejado e estoque real do fim do mês, por mês, categoria e loja, a preço de venda (no plano de compra).',
  },
  {
    id: 'verba', nome: 'Verba aberta',
    oQueE: 'quanto ainda se pode comprar no mês.',
    estudo: [
      { frase: 'Verba aberta = venda planejada + remarcação planejada + estoque final desejado − estoque inicial.', fonte: 'https://www.shopify.com/au/blog/open-to-buy-plans' },
      { frase: 'Do resultado, descontar os pedidos já feitos que ainda não chegaram.', fonte: 'https://vidyamitra.inflibnet.ac.in/data-server/eacharya-documents/56b0853a8ae36ca7bfe81449_INFIEP_79/50/ET/79-50-ET-V1-S1__unit_4.pdf' },
    ],
    dadoDaLoja: 'Remarcação planejada do mês e estoque inicial (no plano de compra); pedidos a chegar (do item Entrega). Tudo a preço de venda.',
  },
  {
    id: 'primeiras-semanas', nome: 'Primeiras semanas',
    oQueE: 'o sinal de venda das primeiras semanas de cada modelo novo.',
    estudo: [{ frase: 'Comprar parte da estação depois de ver as primeiras vendas reduziu o custo da incerteza a ponto de quadruplicar o lucro numa empresa de moda.', fonte: 'https://academicnewsletter.sufe.edu.cn/info/385628' }],
    dadoDaLoja: 'O TenisCash não guarda a data de chegada de cada modelo: a conta é por pedido. Pares vendidos da mesma marca (e categoria, se o pedido tiver) nas 4 semanas depois da chegada ÷ pares recebidos no pedido.',
  },
  {
    id: 'entrega', nome: 'Entrega',
    oQueE: 'o pedido chegando na data combinada.',
    estudo: [
      { frase: 'Uma coleção leva de 6 a 9 meses para ser desenvolvida.', fonte: 'https://mercadoeconsumo.com.br/04/03/2026/artigos/o-fim-da-colecao-como-unidade-de-negocio/' },
      { frase: 'Quando o lojista não enxerga o cronograma de entrega do pedido programado, o resultado é falta, excesso e desconto forçado.', fonte: 'https://mercadoeconsumo.com.br/01/10/2025/artigos/sell-in-para-o-sell-out-o-jogo-da-moda-nao-termina-no-pedido-comeca-na-performance-em-loja/' },
    ],
    dadoDaLoja: 'Cada pedido: fornecedor, loja, valor a preço de venda e a custo, pares pedidos, data prevista, data de chegada, pares recebidos.',
  },
  {
    id: 'revisao', nome: 'Revisão do plano',
    oQueE: 'comparar todo mês o real com o plano e refazer os meses seguintes.',
    estudo: [{ frase: 'Mesma fonte do item 2: estoque real a menos de 5% do previsto.', fonte: SHOPIFY_OTB }],
    dadoDaLoja: 'Data da revisão e quem revisou.',
  },
];

const PLANO = {
  nome: 'GestaoPlanoCompra', titulo: 'Plano de compra do mês', item: 'plano', unico: ['mes', 'categoria'], ordem: '"mes" DESC, "categoria"',
  ajuda: 'Categoria vazia = loja toda. A categoria tem que ter o mesmo nome do Mix por categoria. Valores a preço de venda.',
  campos: [
    { k: 'mes', t: 'month', rot: 'Mês', obrig: true },
    { k: 'categoria', t: 'text', rot: 'Categoria' },
    { k: 'vendaPlanejada', t: 'brl', rot: 'Venda planejada', min: 0 },
    { k: 'remarcacaoPlanejada', t: 'brl', rot: 'Remarcação planejada', min: 0 },
    { k: 'estoqueFinalDesejado', t: 'brl', rot: 'Estoque final desejado', min: 0 },
    { k: 'estoqueInicial', t: 'brl', rot: 'Estoque inicial', min: 0 },
    { k: 'estoqueReal', t: 'brl', rot: 'Estoque real no fim do mês', min: 0 },
    { k: 'margemBrutaMedia', t: 'pct', rot: 'Margem bruta média da categoria (%)', min: 0, max: 100 },
  ],
};
const REVISAO = {
  nome: 'GestaoRevisaoPlano', titulo: 'Revisão do plano', item: 'revisao', ordem: '"mes" DESC, "data" DESC',
  campos: [
    { k: 'mes', t: 'month', rot: 'Mês revisado', obrig: true },
    { k: 'data', t: 'date', rot: 'Data da revisão', obrig: true },
    { k: 'revisadoPor', t: 'text', rot: 'Quem revisou', obrig: true },
  ],
};

// ---------------------------------------------------------------- contas puras (testadas)
const sem = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

// o item vendido entra na categoria do Mix se a categoria, a subcategoria ou o nome bater com um dos valores
function naCategoria(item, cat) {
  if (!cat) return false;
  const vals = (cat.valores && cat.valores.length ? cat.valores : [cat.nome]).map(sem).filter(Boolean);
  const c = sem(item.categoria); const g = sem(item.genero); const nome = ' ' + sem(item.produto) + ' ';
  return vals.some((v) => v === c || v === g || nome.includes(' ' + v + ' '));
}

const realizacao = (real, planejada) => pct(real, planejada);
function acertoEstoque(real, desejado) {
  const x = variacao(real, desejado);
  if (x == null) return null;
  const v = r(x, 1);
  return { v, cor: Math.abs(v) <= 5 ? 'verde' : 'vermelho' };
}
function verbaAberta({ vendaPlanejada, remarcacaoPlanejada, estoqueFinalDesejado, estoqueInicial }, pedidosAChegar) {
  if (![vendaPlanejada, remarcacaoPlanejada, estoqueFinalDesejado, estoqueInicial].every(has)) return null;
  return vendaPlanejada + remarcacaoPlanejada + estoqueFinalDesejado - estoqueInicial - (pedidosAChegar || 0);
}
const verbaCusto = (verba, margem) => (has(verba) && has(margem) ? verba * (1 - margem / 100) : null);
const primeirasSemanas = (vendidos, recebidos) => pct(vendidos, recebidos);
function entregaNaData(pedidos, hoje) {
  const devidos = pedidos.filter((p) => p.dataPrevista <= hoje);
  if (!devidos.length) return null;
  const naData = devidos.filter((p) => p.dataChegada && p.dataChegada <= p.dataPrevista).length;
  return { naData, total: devidos.length, pct: pct(naData, devidos.length) };
}

const mesDe = (d) => String(d).slice(0, 7);
const mesBR = (m) => m.slice(5, 7) + '/' + m.slice(0, 4);

function calcular(raw, ctx) {
  const { registros = {}, vendaMes = {}, itens: vendidos = [], categorias = [] } = raw;
  const planos = registros.GestaoPlanoCompra || [];
  const pedidos = registros.GestaoPedido || [];
  const revisoes = registros.GestaoRevisaoPlano || [];
  const out = {}; const resumo = {};
  const mesAtual = mesDe(ctx.hoje);
  const catPorNome = new Map(categorias.map((c) => [sem(c.nome), c]));

  // venda real do mês (loja toda = vendas; categoria = itens que caem na categoria do Mix)
  function vendaReal(p) {
    if (!p.categoria) return vendaMes[p.mes] == null ? null : vendaMes[p.mes];
    const cat = catPorNome.get(sem(p.categoria));
    if (!cat) return null;
    const its = vendidos.filter((i) => mesDe(i.dia) === p.mes && naCategoria(i, cat));
    return its.length ? its.reduce((s, i) => s + i.valor, 0) : null;
  }
  const aChegar = (p) => pedidos.filter((x) => !x.dataChegada && x.dataPrevista && mesDe(x.dataPrevista) === p.mes &&
    (!p.categoria || sem(x.categoria) === sem(p.categoria)) && has(x.valorVenda)).reduce((s, x) => s + x.valorVenda, 0);
  const rotPlano = (p) => mesBR(p.mes) + (p.categoria ? ' · ' + p.categoria : ' · loja toda');
  const ordenados = planos.slice().sort((a, b) => (a.mes < b.mes ? 1 : a.mes > b.mes ? -1 : 0));
  const atual = ordenados.filter((p) => p.mes <= mesAtual);
  const doResumo = (lista) => lista.find((p) => p.mes === mesAtual && !p.categoria) || lista.find((p) => p.mes === mesAtual) || lista[0];

  // 1 Plano de venda
  if (planos.length) {
    const linhas = ordenados.map((p) => { const real = vendaReal(p); return [V('texto', rotPlano(p)), V('brl', p.vendaPlanejada), V('brl', real), V('pct', realizacao(real, p.vendaPlanejada))]; });
    out.plano = [{ t: 'tabela', cols: [{ rot: 'Mês e categoria' }, { rot: 'Planejada', n: true }, { rot: 'Real', n: true }, { rot: 'Real ÷ planejada', n: true }], linhas }];
    const p0 = doResumo(atual);
    const v0 = p0 ? realizacao(vendaReal(p0), p0.vendaPlanejada) : null;
    resumo.plano = v0 == null ? null : V('pct', v0, { prefixo: rotPlano(p0) });
  }

  // 2 Estoque final desejado
  const comEst = ordenados.filter((p) => acertoEstoque(p.estoqueReal, p.estoqueFinalDesejado));
  if (planos.some((p) => has(p.estoqueFinalDesejado))) {
    out['estoque-final'] = [{ t: 'tabela', cols: [{ rot: 'Mês e categoria' }, { rot: 'Desejado', n: true }, { rot: 'Real', n: true }, { rot: 'Acerto', n: true }],
      linhas: ordenados.filter((p) => has(p.estoqueFinalDesejado)).map((p) => { const a = acertoEstoque(p.estoqueReal, p.estoqueFinalDesejado);
        return [V('texto', rotPlano(p)), V('brl', p.estoqueFinalDesejado), V('brl', p.estoqueReal), V('pct', a ? a.v : null, a ? { cor: a.cor, sinal: true } : null)]; }) },
    { t: 'texto', v: 'Verde: estoque real a até 5% do desejado. Vermelho: fora disso.' }];
    if (comEst.length) { const a = acertoEstoque(comEst[0].estoqueReal, comEst[0].estoqueFinalDesejado); resumo['estoque-final'] = V('pct', a.v, { cor: a.cor, sinal: true, prefixo: rotPlano(comEst[0]) }); }
  }

  // 3 Verba aberta
  if (planos.length) {
    const linhas = ordenados.map((p) => {
      const ch = aChegar(p); const vb = verbaAberta(p, ch); const vc = verbaCusto(vb, p.margemBrutaMedia);
      const neg = has(vb) && vb < 0;
      return [V('texto', rotPlano(p)), V('brl', ch), V('brl', vb, neg ? { cor: 'vermelho', rotuloCor: 'sem verba para comprar' } : null), V('brl', vc, has(vc) && vc < 0 ? { cor: 'vermelho' } : null)];
    });
    out.verba = [{ t: 'tabela', cols: [{ rot: 'Mês e categoria' }, { rot: 'Pedidos a chegar', n: true }, { rot: 'Verba a preço de venda', n: true }, { rot: 'Verba a custo', n: true }], linhas }];
    const p0 = doResumo(ordenados.filter((p) => p.mes >= mesAtual).reverse()) || doResumo(atual);
    const vb0 = p0 ? verbaAberta(p0, aChegar(p0)) : null;
    if (vb0 != null) resumo.verba = V('brl', vb0, vb0 < 0 ? { cor: 'vermelho', rotuloCor: 'sem verba para comprar', prefixo: rotPlano(p0) } : { prefixo: rotPlano(p0) });
  }

  // 4 Primeiras semanas (por pedido)
  const chegados = pedidos.filter((p) => p.dataChegada && has(p.paresRecebidos) && p.paresRecebidos > 0);
  if (chegados.length) {
    const linhas = chegados.map((p) => {
      const fim = dados.somaDias(p.dataChegada, 27);
      const cat = p.categoria ? catPorNome.get(sem(p.categoria)) : null;
      const semCat = p.categoria && !cat;
      const vend = !p.marca || semCat || fim > ctx.hoje ? null : vendidos.filter((i) => i.dia >= p.dataChegada && i.dia <= fim && sem(i.marca) === sem(p.marca) && (!cat || naCategoria(i, cat))).reduce((s, i) => s + i.qtd, 0);
      return { p, vend, v: primeirasSemanas(vend, p.paresRecebidos), aberto: fim > ctx.hoje };
    });
    out['primeiras-semanas'] = [{ t: 'tabela', cols: [{ rot: 'Pedido' }, { rot: 'Chegada' }, { rot: 'Recebidos', n: true }, { rot: 'Vendidos em 4 semanas', n: true }, { rot: '% vendido', n: true }],
      linhas: linhas.map((x) => [V('texto', [x.p.fornecedor, x.p.marca, x.p.categoria, x.p.numeroPedido].filter(Boolean).join(' · ') + (x.aberto ? ' (4 semanas ainda não fecharam)' : '') + (!x.p.marca ? ' (pedido sem marca)' : '')), V('data', x.p.dataChegada), V('int', x.p.paresRecebidos), V('int', x.vend), V('pct', x.v)]) }];
    const ult = linhas.find((x) => x.v != null);
    if (ult) resumo['primeiras-semanas'] = V('pct', ult.v, { prefixo: [ult.p.marca, ult.p.categoria].filter(Boolean).join(' · ') });
  }

  // 5 Entrega
  if (pedidos.length) {
    const e = entregaNaData(pedidos.filter((p) => p.dataPrevista >= ctx.de && p.dataPrevista <= ctx.ate), ctx.hoje);
    const pend = {};
    for (const p of pedidos) if (!p.dataChegada && p.dataPrevista) { const k = mesDe(p.dataPrevista); pend[k] = pend[k] || { n: 0, v: 0, temValor: false }; pend[k].n += 1; if (has(p.valorVenda)) { pend[k].v += p.valorVenda; pend[k].temValor = true; } }
    out.entrega = [{ t: 'kv', linhas: [{ rot: 'Pedidos entregues na data', v: V('pct', e ? e.pct : null), nota: e ? e.naData + ' de ' + e.total + ' pedidos com data prevista no período' : 'Nenhum pedido com data prevista no período' }] }];
    const ks = Object.keys(pend).sort();
    if (ks.length) out.entrega.push({ t: 'tabela', titulo: 'Pedidos a chegar por mês', cols: [{ rot: 'Mês' }, { rot: 'Pedidos', n: true }, { rot: 'Valor a preço de venda', n: true }], linhas: ks.map((k) => [V('texto', mesBR(k)), V('int', pend[k].n), V('brl', pend[k].temValor ? pend[k].v : null)]) });
    if (e) resumo.entrega = V('pct', e.pct);
  }

  // 6 Revisão do plano
  if (planos.length) {
    const meses = [...new Set(planos.map((p) => p.mes))].filter((m) => m <= mesAtual).sort().reverse();
    const revMes = new Map();
    for (const rv of revisoes) if (!revMes.has(rv.mes)) revMes.set(rv.mes, rv);
    const semRev = meses.filter((m) => !revMes.has(m));
    out.revisao = [{ t: 'tabela', cols: [{ rot: 'Mês' }, { rot: 'Revisão' }], linhas: meses.map((m) => { const rv = revMes.get(m);
      return [V('texto', mesBR(m)), rv ? V('texto', rv.data.split('-').reverse().join('/') + ' · ' + rv.revisadoPor) : V('texto', 'sem revisão', { cor: 'vermelho' })]; }) }];
    if (meses.length) resumo.revisao = V('int', semRev.length, semRev.length ? { cor: 'vermelho', sufixo: semRev.length === 1 ? 'mês sem revisão' : 'meses sem revisão' } : { sufixo: 'meses sem revisão' });
  }

  return { itens: out, resumo };
}

async function carregar(db, lojaId, ctx, registros) {
  const planos = registros.GestaoPlanoCompra || [];
  const pedidos = registros.GestaoPedido || [];
  const datas = planos.map((p) => p.mes + '-01').concat(pedidos.filter((p) => p.dataChegada).map((p) => p.dataChegada));
  const categorias = await tabelas.listar(db, CATEGORIA, lojaId).catch(() => []);
  if (!datas.length) return { vendaMes: {}, itens: [], categorias };
  const de = datas.sort()[0];
  const ate = ctx.hoje;
  const [dias, itensV] = await Promise.all([dados.vendasPorDia(db, lojaId, de, ate), dados.itensVendidos(db, lojaId, de, ate)]);
  const vendaMes = {};
  for (const d of dias) { const m = mesDe(d.dia); vendaMes[m] = Math.round(((vendaMes[m] || 0) + d.valor) * 100) / 100; }
  return { vendaMes, itens: itensV, categorias };
}

module.exports = {
  slug: 'planejamento-de-compra', titulo: 'Planejamento de compra',
  definicao: 'Quanto comprar, de quê e para quando, sem estourar o caixa nem encher a loja de estoque parado.',
  itens, tabelas: [PLANO, PEDIDO, REVISAO], carregar, calcular,
  contas: { realizacao, acertoEstoque, verbaAberta, verbaCusto, primeirasSemanas, entregaNaData, naCategoria },
};
