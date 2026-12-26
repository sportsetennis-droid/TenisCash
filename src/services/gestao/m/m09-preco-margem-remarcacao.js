// Mecanismo 9 — Preço, margem e remarcação (seção 16).
'use strict';

const { has, div, pct, r, V } = require('../base/num');
const dados = require('../base/dados');
const tabelas = require('../base/tabelas');
const { PARAMETRO_FISCAL, parametrosFiscais, lucroPorPar, PEDIDO } = require('./compartilhadas');
const { MOTIVOS_DESCONTO, rotulo } = require('../vendaCampos');

const MCK_MD = 'https://www.mckinsey.com/industries/retail/our-insights/hitting-the-mark-why-markdowns-matter-more-than-ever';
const NOTA_SEM = { nota: 'O estudo não traz um número de referência para esta conta. A medida é da própria loja.' };

const itens = [
  {
    id: 'formacao', nome: 'Formação do preço',
    oQueE: 'como o preço de venda é montado a partir do custo.',
    estudo: [
      { frase: 'Subir o preço em 1% eleva o lucro operacional em 8%; baixar 1% tira os mesmos 8% (média das empresas do S&P 1500).', fonte: 'https://www.mckinsey.com/business-functions/growth-marketing-and-sales/our-insights/the-power-of-pricing' },
      { frase: 'Markup não é margem: markup de 100% dá margem bruta de 50%.', fonte: 'https://miniwebtool.com/br/calculadora-de-marca%C3%A7%C3%A3o/' },
      { frase: 'Muita gente esquece de descontar impostos, cartão e comissão.', fonte: 'https://comerciosaopaulo.com.br/voce-vende-com-lucro-ou-paga-para-trabalhar-a-diferenca-vital-entre-margem-e-markup/' },
    ],
    dadoDaLoja: 'Custo e preço de cada modelo em estoque na loja (cadastro do produto no TenisCash).',
  },
  {
    id: 'lucro-par', nome: 'Lucro por par',
    oQueE: 'o que sobra de cada par depois de custo, impostos e cartão.',
    estudo: [{ nota: 'Conta da Seção 13 com os parâmetros fiscais da regra 15 deste prompt (não é número de estudo).' }],
    formula: 'Lucro por par = preço − custo − (20% × preço − 4% × custo) − 9,25% × (preço − custo) − 5% × preço.',
    dadoDaLoja: 'Custo e preço do modelo; parâmetros fiscais da configuração (valem para a rede toda).',
  },
  {
    id: 'regra', nome: 'Regra de remarcação',
    oQueE: 'quando e quanto remarcar cada modelo.',
    estudo: [
      { frase: 'Remarcar com método melhora a margem entre 400 e 800 pontos-base. Os erros mais comuns: remarcar o que ainda vende a preço cheio, dar desconto maior que o necessário e não rever a remarcação depois.', fonte: MCK_MD },
      { frase: 'O varejo entrega de 5% a 10% de margem a mais que o necessário nas liquidações.', fonte: 'https://www.deloitte.com/uk/en/products/markdownedge' },
    ],
    dadoDaLoja: 'Regra por categoria (a partir de quantas semanas, com qual percentual de venda, em quantos degraus e com qual desconto em cada degrau) e cada remarcação feita. O percentual de venda de cada modelo = pares vendidos nas semanas da regra ÷ (vendidos + estoque atual).',
  },
  {
    id: 'preco-cheio', nome: 'Venda a preço cheio',
    oQueE: 'quanto do que chegou foi vendido sem desconto.',
    estudo: [{ frase: 'Remarcar o que ainda vende a preço cheio é um dos erros mais comuns.', fonte: MCK_MD }],
    dadoDaLoja: 'Pares vendidos sem desconto (TenisCash) e pares recebidos (pedidos lançados no Planejamento de compra, pela data de chegada).',
  },
  {
    id: 'desconto-balcao', nome: 'Desconto de balcão',
    oQueE: 'o desconto dado pelo vendedor no caixa, fora da regra.',
    estudo: [NOTA_SEM],
    dadoDaLoja: 'Em cada venda com desconto, o motivo é obrigatório no PDV (regra de remarcação, campanha, negociação, defeito, outro).',
  },
  {
    id: 'margem-realizada', nome: 'Margem realizada',
    oQueE: 'a margem que de fato entrou no caixa, não a da tabela.',
    estudo: [NOTA_SEM],
    dadoDaLoja: 'Venda real e custo do que foi vendido (custo gravado em cada item no momento da venda).',
  },
];

const tabelasM9 = [
  PARAMETRO_FISCAL,
  {
    nome: 'GestaoRegraRemarcacao', titulo: 'Regra de remarcação', item: 'regra', unico: ['categoria'], ordem: '"categoria"',
    campos: [
      { k: 'categoria', t: 'text', rot: 'Categoria (como no cadastro do produto)', obrig: true },
      { k: 'semanasMin', t: 'int', rot: 'A partir de quantas semanas', min: 1, max: 104 },
      { k: 'pctVendaMax', t: 'pct', rot: 'Com venda de até (%)', min: 0, max: 100 },
      { k: 'degraus', t: 'int', rot: 'Degraus', min: 1, max: 10 },
      { k: 'descontos', t: 'text', rot: 'Desconto de cada degrau (ex.: 20, 30, 40)' },
    ],
  },
  {
    nome: 'GestaoRemarcacao', titulo: 'Remarcação feita', item: 'regra', ordem: '"data" DESC',
    campos: [
      { k: 'modelo', t: 'text', rot: 'Modelo', obrig: true },
      { k: 'data', t: 'date', rot: 'Data', obrig: true },
      { k: 'desconto', t: 'pct', rot: 'Desconto (%)', obrig: true, min: 0, max: 100 },
      { k: 'revisadoEm', t: 'date', rot: 'Revisada em' },
    ],
  },
];

// ---------------------------------------------------------------- contas puras
const markup = (preco, custo) => div(preco, custo);
const margemBruta = (preco, custo) => (has(preco) && has(custo) ? pct(preco - custo, preco) : null);
// desconto em % sobre o preço; pares para empatar = lucro atual ÷ lucro com desconto
function simular(preco, custo, desconto, p) {
  const atual = lucroPorPar(preco, custo, p);
  if (atual == null) return { lucroAtual: null, lucroComDesconto: null, paresParaEmpatar: null };
  const precoDesc = has(desconto) ? Number(preco) * (1 - Number(desconto) / 100) : Number(preco);
  const comDesc = lucroPorPar(precoDesc, custo, p);
  return { lucroAtual: atual, lucroComDesconto: comDesc, paresParaEmpatar: comDesc > 0 && atual > 0 ? atual / comDesc : null, precoComDesconto: precoDesc };
}
const vendaPrecoCheio = (vendidosSemDesconto, recebidos) => pct(vendidosSemDesconto, recebidos);
const descontoMedio = (descontos, vendaTabela) => pct(descontos, vendaTabela);
const margemRealizada = (venda, custo) => (has(venda) && has(custo) ? pct(venda - custo, venda) : null);

// agrupa o estoque por modelo (mesmo preço/custo do cadastro)
function modelos(estoque) {
  const m = new Map();
  for (const e of estoque) {
    if (!m.has(e.productId)) m.set(e.productId, { productId: e.productId, produto: e.produto, categoria: e.categoria, preco: e.preco, custo: e.custo, pares: 0 });
    m.get(e.productId).pares += e.qtd;
  }
  return [...m.values()];
}
const ordNull = (k) => (a, b) => (a[k] == null) - (b[k] == null) || (a[k] - b[k]);

function calcular(raw, ctx) {
  const { registros = {}, estoque = [], itensRegra = [], itensPeriodo = [], vendasDetalhe = [], pedidos = [], vendedores = [] } = raw;
  const p = parametrosFiscais(registros.GestaoParametroFiscal);
  const out = {}; const resumo = {};
  const mods = modelos(estoque);

  // 1 Formação do preço
  if (mods.length) {
    const linhas = mods.map((x) => ({ x, mk: markup(x.preco, x.custo), mg: margemBruta(x.preco, x.custo) })).sort(ordNull('mg'));
    const com = mods.filter((x) => has(x.custo) && has(x.preco) && x.preco > 0);
    const somaP = com.reduce((s, x) => s + x.preco * x.pares, 0); const somaC = com.reduce((s, x) => s + x.custo * x.pares, 0);
    const mgMedia = com.length ? pct(somaP - somaC, somaP) : null;
    out.formacao = [
      { t: 'kv', linhas: [{ rot: 'Margem bruta média do estoque (ponderada por par)', v: V('pct', mgMedia) }, { rot: 'Modelos em estoque', v: V('int', mods.length) }, { rot: 'Modelos sem custo cadastrado', v: V('int', mods.length - com.length) }] },
      { t: 'tabela', titulo: 'Menor margem primeiro', cols: [{ rot: 'Modelo' }, { rot: 'Preço', n: true }, { rot: 'Custo', n: true }, { rot: 'Markup', n: true }, { rot: 'Margem bruta', n: true }],
        linhas: linhas.slice(0, 50).map(({ x, mk, mg }) => [V('texto', x.produto), V('brl', x.preco), V('brl', x.custo), V('num2', mk), V('pct', mg)]) },
    ];
    resumo.formacao = mgMedia == null ? null : V('pct', mgMedia, { prefixo: 'margem bruta média' });
  }

  // 2 Lucro por par
  if (mods.length) {
    const l = mods.map((x) => ({ x, lucro: has(x.custo) && has(x.preco) ? lucroPorPar(x.preco, x.custo, p) : null })).sort(ordNull('lucro'));
    const com = l.filter((y) => y.lucro != null);
    const medio = com.length ? com.reduce((s, y) => s + y.lucro, 0) / com.length : null;
    const pior = com[0];
    out['lucro-par'] = [
      { t: 'kv', linhas: [
        { rot: 'Lucro médio por par (modelos com custo)', v: V('brl', medio) },
        { rot: 'Parâmetros em uso', v: V('texto', 'ICMS ' + r(p.icmsVenda, 2) + '% · crédito ' + r(p.creditoIcms, 2) + '% · PIS/COFINS ' + r(p.pisCofins, 2) + '% · cartão ' + r(p.cartao, 2) + '%') },
      ] },
      { t: 'tabela', titulo: 'Menor lucro primeiro', cols: [{ rot: 'Modelo' }, { rot: 'Preço', n: true }, { rot: 'Custo', n: true }, { rot: 'Lucro por par', n: true }, { rot: 'Margem do lucro', n: true }],
        linhas: l.slice(0, 50).map(({ x, lucro }) => [V('texto', x.produto), V('brl', x.preco), V('brl', x.custo), V('brl', lucro), V('pct', lucro == null ? null : pct(lucro, x.preco))]) },
      Object.assign({ t: 'simulador', url: '/simular' }, pior ? { preco: pior.x.preco, custo: pior.x.custo } : {}),
    ];
    resumo['lucro-par'] = medio == null ? null : V('brl', medio, { prefixo: 'lucro médio por par' });
  } else out['lucro-par'] = [{ t: 'falta', motivo: 'sem modelo em estoque na loja' }, { t: 'simulador', url: '/simular' }];

  // 3 Regra de remarcação
  const regras = registros.GestaoRegraRemarcacao || [];
  const remarc = registros.GestaoRemarcacao || [];
  if (regras.length || remarc.length) {
    const remarcados = new Set(remarc.map((x) => String(x.modelo).trim().toLowerCase()));
    const pend = [];
    for (const rg of regras) {
      if (!has(rg.semanasMin) || !has(rg.pctVendaMax)) continue;
      const desde = dados.somaDias(ctx.hoje, -7 * rg.semanasMin);
      const cat = String(rg.categoria).trim().toLowerCase();
      for (const x of mods.filter((m) => String(m.categoria || '').trim().toLowerCase() === cat)) {
        const vend = itensRegra.filter((i) => i.productId === x.productId && i.dia >= desde).reduce((s, i) => s + i.qtd, 0);
        const pv = pct(vend, vend + x.pares);
        if (pv != null && pv <= rg.pctVendaMax && !remarcados.has(String(x.produto).trim().toLowerCase())) pend.push({ x, pv, rg });
      }
    }
    const limite = dados.somaDias(ctx.hoje, -14);
    const semRev = remarc.filter((x) => (x.revisadoEm || x.data) < limite);
    out.regra = [
      { t: 'kv', linhas: [{ rot: 'Modelos que atingiram a regra e não foram remarcados', v: V('int', regras.length ? pend.length : null) }, { rot: 'Remarcações sem revisão há mais de 2 semanas', v: V('int', semRev.length) }] },
      { t: 'tabela', titulo: 'Atingiram a regra', cols: [{ rot: 'Modelo' }, { rot: 'Categoria' }, { rot: 'Venda nas semanas da regra', n: true }, { rot: 'Estoque', n: true }],
        linhas: pend.slice(0, 50).map((y) => [V('texto', y.x.produto), V('texto', y.rg.categoria), V('pct', y.pv), V('int', y.x.pares)]) },
      { t: 'tabela', titulo: 'Remarcações sem revisão', cols: [{ rot: 'Modelo' }, { rot: 'Data' }, { rot: 'Desconto', n: true }, { rot: 'Revisada em' }],
        linhas: semRev.map((x) => [V('texto', x.modelo), V('data', x.data), V('pct', x.desconto), V('data', x.revisadoEm)]) },
    ];
    resumo.regra = regras.length ? V('int', pend.length, { sufixo: 'modelos para remarcar' }) : null;
  }

  // 4 Venda a preço cheio
  const semDesc = itensPeriodo.filter((i) => !(i.desconto > 0) && has(i.preco) && i.qtd > 0 && i.valor / i.qtd >= i.preco - 0.005);
  const paresCheio = itensPeriodo.length ? semDesc.reduce((s, i) => s + i.qtd, 0) : null;
  const pedPer = pedidos.filter((x) => x.dataChegada && x.dataChegada >= ctx.de && x.dataChegada <= ctx.ate && has(x.paresRecebidos));
  const recebidos = pedPer.length ? pedPer.reduce((s, x) => s + x.paresRecebidos, 0) : null;
  const vpc = vendaPrecoCheio(paresCheio, recebidos);
  out['preco-cheio'] = [{ t: 'kv', linhas: [
    { rot: 'Venda a preço cheio', v: V('pct', vpc) },
    { rot: 'Pares vendidos sem desconto', v: V('int', paresCheio) },
    { rot: 'Pares recebidos no período', v: V('int', recebidos), nota: recebidos == null ? 'lance os pedidos com a data de chegada no Planejamento de compra' : null },
  ] }];
  resumo['preco-cheio'] = vpc == null ? null : V('pct', vpc);

  // 5 Desconto de balcão
  if (vendasDetalhe.length) {
    const nome = new Map(vendedores.map((v) => [v.id, v.nome]));
    const grupo = (lista) => { const d = lista.reduce((s, v) => s + v.desconto, 0); const tab = lista.reduce((s, v) => s + v.valor + v.desconto, 0); return { d, tab, pct: descontoMedio(d, tab) }; };
    const loja = grupo(vendasDetalhe);
    const porV = new Map();
    for (const v of vendasDetalhe) { const k = v.vendedor || '?'; if (!porV.has(k)) porV.set(k, []); porV.get(k).push(v); }
    const porMotivo = {};
    for (const v of vendasDetalhe.filter((x) => x.desconto > 0)) { const k = v.motivoDesconto || 'sem motivo (venda antiga)'; porMotivo[k] = (porMotivo[k] || 0) + v.desconto; }
    out['desconto-balcao'] = [
      { t: 'kv', linhas: [{ rot: 'Desconto médio da loja', v: V('pct', loja.pct) }, { rot: 'Soma dos descontos', v: V('brl', loja.d) }, { rot: 'Venda a preço de tabela', v: V('brl', loja.tab) }] },
      { t: 'tabela', titulo: 'Por vendedor', cols: [{ rot: 'Vendedor' }, { rot: 'Descontos', n: true }, { rot: 'Desconto médio', n: true }],
        linhas: [...porV.entries()].map(([k, l]) => { const g = grupo(l); return [V('texto', nome.get(k) || 'Vendedor ' + String(k).slice(0, 6)), V('brl', g.d), V('pct', g.pct)]; }) },
      { t: 'tabela', titulo: 'Por motivo', cols: [{ rot: 'Motivo' }, { rot: 'Descontos', n: true }],
        linhas: Object.entries(porMotivo).map(([k, v]) => [V('texto', rotulo(MOTIVOS_DESCONTO, k) || k), V('brl', v)]) },
    ];
    resumo['desconto-balcao'] = V('pct', loja.pct);
  }

  // 6 Margem realizada
  if (itensPeriodo.length) {
    const comCusto = itensPeriodo.filter((i) => has(i.custo));
    const vendaTot = itensPeriodo.reduce((s, i) => s + i.valor, 0);
    const vendaC = comCusto.reduce((s, i) => s + i.valor, 0);
    const custoC = comCusto.reduce((s, i) => s + i.custo * i.qtd, 0);
    const mr = comCusto.length ? margemRealizada(vendaC, custoC) : null;
    const vendaDesc = vendasDetalhe.filter((v) => v.desconto > 0).reduce((s, v) => s + v.valor, 0);
    const vendaTotal = vendasDetalhe.reduce((s, v) => s + v.valor, 0);
    const peso = vendasDetalhe.length ? pct(vendaDesc, vendaTotal) : null;
    const cob = pct(vendaC, vendaTot);
    out['margem-realizada'] = [{ t: 'kv', linhas: [
      { rot: 'Margem realizada', v: V('pct', mr), nota: cob == null ? null : 'Itens com custo gravado: ' + r(cob, 1).toLocaleString('pt-BR') + '% da venda.' },
      { rot: 'Venda com custo conhecido', v: V('brl', comCusto.length ? vendaC : null) },
      { rot: 'Custo dessa venda', v: V('brl', comCusto.length ? custoC : null) },
      { rot: 'Peso da remarcação (venda com desconto ÷ venda total)', v: V('pct', peso) },
    ] }];
    resumo['margem-realizada'] = mr == null ? null : V('pct', mr);
  }

  return { itens: out, resumo };
}

async function carregar(db, lojaId, ctx, registros) {
  const maxSem = Math.min(104, Math.max(0, ...((registros.GestaoRegraRemarcacao || []).map((x) => x.semanasMin || 0))));
  const [estoque, itensPeriodo, itensRegra, vendasDetalhe, pedidos] = await Promise.all([
    dados.estoque(db, lojaId),
    dados.itensVendidos(db, lojaId, ctx.de, ctx.ate),
    maxSem ? dados.itensVendidos(db, lojaId, dados.somaDias(ctx.hoje, -7 * maxSem), ctx.hoje) : Promise.resolve([]),
    dados.vendasDetalhe(db, lojaId, ctx.de, ctx.ate),
    tabelas.listar(db, PEDIDO, lojaId).catch(() => []),
  ]);
  return { estoque, itensPeriodo, itensRegra, vendasDetalhe, pedidos, vendedores: ctx.vendedores || [] };
}

// simulador de desconto (contrato com a página: blocos prontos para desenhar)
function respostaSimulador(s) {
  const blocos = [{ t: 'kv', linhas: [
    { rot: 'Lucro por par atual', v: V('brl', s.lucroAtual) },
    { rot: 'Lucro por par com desconto', v: V('brl', s.lucroComDesconto) },
    { rot: 'Pares para dar o mesmo lucro', v: V('num2', s.paresParaEmpatar) },
  ] }];
  if (s.lucroComDesconto != null && s.lucroComDesconto <= 0) blocos.push({ t: 'aviso', v: 'Com esse desconto o par não deixa lucro: nenhuma quantidade empata.' });
  return { lucroAtual: V('brl', s.lucroAtual), lucroComDesconto: V('brl', s.lucroComDesconto), paresParaEmpatar: V('num2', s.paresParaEmpatar), blocos };
}
function rotas(router, { db, wrap, prefixo }) {
  router.post(prefixo + '/:lojaId/simular', wrap(async (req) => {
    await dados.loja(db, req.params.lojaId);
    const b = req.body || {};
    const preco = tabelas.lerCampo({ k: 'preco', t: 'brl', rot: 'Preço', obrig: true, min: 0 }, b.preco);
    const custo = tabelas.lerCampo({ k: 'custo', t: 'brl', rot: 'Custo', obrig: true, min: 0 }, b.custo);
    const desconto = tabelas.lerCampo({ k: 'desconto', t: 'pct', rot: 'Desconto', min: 0, max: 100 }, b.desconto);
    const p = parametrosFiscais(await tabelas.listar(db, PARAMETRO_FISCAL, req.params.lojaId).catch(() => []));
    return respostaSimulador(simular(preco, custo, desconto, p));
  }));
}

module.exports = {
  slug: 'preco-margem-remarcacao', titulo: 'Preço, margem e remarcação',
  definicao: 'Cada par deixando lucro depois de imposto e cartão, e a remarcação liberando caixa sem jogar margem fora.',
  itens, tabelas: tabelasM9, carregar, calcular, rotas,
  contas: { markup, margemBruta, lucroPorPar, simular, respostaSimulador, vendaPrecoCheio, descontoMedio, margemRealizada },
};
