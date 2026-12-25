'use strict';

// Premissa da empresa bilionária (seção 13) — contas puras, sem banco.
// Regra: falta dado nunca vira zero. Toda métrica é { v, falta, est, nota }:
//   v      número (ou null quando falta)
//   falta  lista de dados que faltam (vazia = conta fechada)
//   est    true quando é estimativa (coorte imatura, mês anualizado, cobertura < 100%)

const ok = (v, extra) => ({ v, falta: [], est: false, ...(extra || {}) });
const falta = (...motivos) => ({ v: null, falta: [...new Set(motivos.flat().filter(Boolean))], est: false });
const has = (m) => m && m.v != null && (!m.falta || m.falta.length === 0);

// Junta os motivos de falta das entradas; se alguma falta, o resultado falta também.
function combine(inputs, fn, extra) {
  const miss = [];
  let est = false;
  for (const m of inputs) {
    if (!m || m.v == null || (m.falta && m.falta.length)) miss.push(...((m && m.falta && m.falta.length) ? m.falta : ['dado']));
    if (m && m.est) est = true;
  }
  if (miss.length) return falta(miss);
  const v = fn(...inputs.map((m) => m.v));
  if (v == null || Number.isNaN(v)) return falta('conta indefinida');
  return { v, falta: [], est, ...(extra || {}) };
}

const DEFAULT_PARAMS = {
  metaValor: 1000000000,
  multiplo: 8,
  icmsVenda: 20, // % sobre venda
  pisCofins: 9.25, // % sobre venda, com crédito sobre compra (lucro real)
  pisCofinsExcluiIcms: false, // base sem ICMS: a confirmar com a contadora
  creditoPorFornecedor: {}, // { cnpj: 4 | 7 | 12 } — vence o crédito lido da NF-e
  taxaCartao: {}, // { forma: % } — forma sem taxa usa taxaCartaoPadrao
  taxaCartaoPadrao: 5,
  prazoRecebimento: {}, // { forma: dias } — forma sem prazo = falta dado
  prazoPagamentoFornecedor: null, // dias (média); null = falta dado
  coberturaMinima: 90, // % do faturamento com custo e crédito conhecidos para a margem valer
  lojasForaDaRede: ['LOJA01'], // Baratão é outra empresa
  farol: {
    ltvCacVerde: 3, ltvCacAmarelo: 1,
    paybackCacVerde: 3, paybackCacAmarelo: 12,
    paybackLojaVerde: 4, paybackLojaAmarelo: 6,
    aluguelVerde: 10, aluguelAmarelo: 12,
    cicloVerde: 0, cicloAmarelo: 45,
    giroQuedaMeses: 3,
  },
};

function mergeParams(p) {
  const base = JSON.parse(JSON.stringify(DEFAULT_PARAMS));
  const src = p || {};
  for (const k of Object.keys(src)) {
    if (k === 'farol') base.farol = { ...base.farol, ...(src.farol || {}) };
    else if (src[k] !== undefined) base[k] = src[k];
  }
  return base;
}

const metaLucro = (p) => p.metaValor / p.multiplo;

// Lucro de contribuição de um item (ou de uma compra média).
// price = valor de venda, cost = custo, creditoIcms = % de crédito do fornecedor,
// cartao = % da forma de pagamento, comissao = R$.
function itemContribution({ price, cost, creditoIcms, cartao, comissao = 0 }, params) {
  const p = mergeParams(params);
  const icmsDebito = price * p.icmsVenda / 100;
  const icmsCredito = cost * creditoIcms / 100;
  const icmsLiquido = icmsDebito - icmsCredito;
  const baseVenda = p.pisCofinsExcluiIcms ? price - icmsDebito : price;
  const baseCompra = p.pisCofinsExcluiIcms ? cost - icmsCredito : cost;
  const pisCofinsLiquido = (baseVenda - baseCompra) * p.pisCofins / 100;
  const taxaCartao = price * cartao / 100;
  const lucro = price - cost - icmsLiquido - pisCofinsLiquido - taxaCartao - comissao;
  return { lucro, margem: price ? lucro / price : null, icmsLiquido, pisCofinsLiquido, taxaCartao };
}

// Ponto de equilíbrio a partir da margem real, do lucro por compra e da frequência.
function breakEven({ custoFixoMes, margem, lucroPorCompra, frequencia }) {
  const faturamento = combine([custoFixoMes, margem], (f, m) => (m > 0 ? f / m : null));
  const compras = combine([custoFixoMes, lucroPorCompra], (f, l) => (l > 0 ? Math.ceil(f / l - 1e-9) : null));
  const clientes = combine([compras, frequencia], (c, fr) => (fr > 0 ? Math.ceil(c * 12 / fr - 1e-9) : null));
  if (has(margem) && margem.v <= 0) faturamento.nota = 'margem ≤ 0: não há equilíbrio';
  return { faturamento, compras, clientes };
}

function ltvEstimado({ lucroPorCompra, frequencia }) {
  const r = combine([lucroPorCompra, frequencia], (l, f) => l * f);
  if (has(r)) { r.est = true; r.nota = 'estimado (valor médio × frequência × margem)'; }
  return r;
}

// Coortes: [{ mes, novos, lucro (soma M..M+11), meses (observados) }]
function ltvCoortes(coortes) {
  const maduras = coortes.filter((c) => c.meses >= 12 && c.novos > 0 && c.lucro != null);
  if (!maduras.length) return null;
  const novos = maduras.reduce((s, c) => s + c.novos, 0);
  const lucro = maduras.reduce((s, c) => s + c.lucro, 0);
  return ok(lucro / novos, { nota: maduras.length + ' coorte(s) madura(s)' });
}
const coorteStatus = (meses) => (meses >= 12 ? 'madura' : 'em formação (' + Math.max(0, meses) + '/12)');

const cacMaximo = (ltv, alvo = 3) => combine([ltv], (l) => l / alvo);
const ltvSobreCac = (ltv, cac) => combine([ltv, cac], (l, c) => (c > 0 ? l / c : null));
const paybackCac = (ltv, cac) => combine([ltv, cac], (l, c) => (l > 0 ? c / (l / 12) : null));

function paybackLoja(investimento, quatroParedes12m) {
  if (!has(investimento) || !has(quatroParedes12m)) return falta([...(investimento?.falta || ['investimento de abertura']), ...(quatroParedes12m?.falta || [])]);
  if (quatroParedes12m.v <= 0) return { v: null, falta: [], est: quatroParedes12m.est, naoRecupera: true, nota: 'não recupera' };
  return { v: investimento.v / quatroParedes12m.v, falta: [], est: quatroParedes12m.est || investimento.est };
}

function rede({ quatroParedes, custoCentral, juros, ir, depreciacao, params }) {
  const p = mergeParams(params);
  const soma = quatroParedes.length
    ? combine(quatroParedes, (...xs) => xs.reduce((s, x) => s + x, 0))
    : falta('nenhuma loja');
  const lucroLiquido = combine([soma, custoCentral, juros, ir, depreciacao], (s, c, j, i, d) => s - c - j - i - d);
  const valor = combine([lucroLiquido], (l) => l * p.multiplo);
  const meta = metaLucro(p);
  const distancia = combine([lucroLiquido], (l) => meta - l);
  const media = quatroParedes.length ? combine(quatroParedes, (...xs) => xs.reduce((s, x) => s + x, 0) / xs.length) : falta('nenhuma loja');
  let lojasNecessarias;
  if (!has(media)) lojasNecessarias = { ...falta(media.falta) };
  else if (media.v <= 0) lojasNecessarias = { v: null, falta: [], est: media.est, aviso: 'a loja média não gera lucro — multiplicar aumenta o prejuízo' };
  else lojasNecessarias = { v: Math.ceil(meta / media.v - 1e-9), falta: [], est: media.est };
  return { metaLucro: meta, somaQuatroParedes: soma, lucroLiquido, valor, distancia, mediaQuatroParedes: media, lojasNecessarias };
}

// ---------- faróis ----------
function farol(nome, m, params) {
  const f = mergeParams(params).farol;
  if (nome === 'paybackLoja') {
    if (m && m.naoRecupera) return 'vermelho';
    if (!has(m)) return null;
    return m.v < f.paybackLojaVerde ? 'verde' : m.v <= f.paybackLojaAmarelo ? 'amarelo' : 'vermelho';
  }
  if (!has(m)) return null;
  const v = m.v;
  switch (nome) {
    case 'ltvCac': return v >= f.ltvCacVerde ? 'verde' : v >= f.ltvCacAmarelo ? 'amarelo' : 'vermelho';
    case 'paybackCac': return v <= f.paybackCacVerde ? 'verde' : v <= f.paybackCacAmarelo ? 'amarelo' : 'vermelho';
    case 'quatroParedes': return v > 0 ? 'verde' : 'vermelho';
    case 'aluguel': return v <= f.aluguelVerde ? 'verde' : v <= f.aluguelAmarelo ? 'amarelo' : 'vermelho';
    case 'ciclo': return v <= f.cicloVerde ? 'verde' : v <= f.cicloAmarelo ? 'amarelo' : 'vermelho';
    default: return null;
  }
}

// Giro: vermelho se caiu N meses seguidos (série mensal, do mais antigo ao mais novo).
function farolGiro(serie, params) {
  const n = mergeParams(params).farol.giroQuedaMeses;
  const xs = serie.filter((x) => x != null);
  if (xs.length < n + 1) return xs.length ? 'verde' : null;
  const tail = xs.slice(-(n + 1));
  for (let i = 1; i < tail.length; i++) if (!(tail[i] < tail[i - 1])) return 'verde';
  return 'vermelho';
}

// Etapa da rede, na ordem de ataque.
function etapa(lojas) {
  if (!lojas.length) return { n: 1, nome: 'Dado', porque: 'nenhuma loja com vendas no período' };
  if (lojas.some((l) => l.faltaPerguntas1a6)) return { n: 1, nome: 'Dado', porque: 'há loja com falta dado nas perguntas 1 a 6' };
  if (lojas.some((l) => has(l.quatroParedes) && l.quatroParedes.v <= 0)) return { n: 2, nome: 'Lucro por cliente', porque: 'há loja com lucro das quatro paredes ≤ 0' };
  if (lojas.some((l) => !has(l.ltvCac) || l.ltvCac.v < 3)) return { n: 3, nome: 'Recompra', porque: 'há loja com LTV ÷ CAC abaixo de 3' };
  return { n: 4, nome: 'Multiplicar', porque: 'tudo verde' };
}

// Quantos cálculos cada dado destrava — ordena a lista "falta dado".
const DESTRAVA = {
  'custo do produto': ['margem real', 'lucro por compra', 'LTV', 'LTV ÷ CAC', 'payback do CAC', 'equilíbrio', 'quatro paredes', 'payback da loja', 'giro', 'ciclo de caixa', 'lucro da rede'],
  'crédito do fornecedor': ['margem real', 'lucro por compra', 'LTV', 'LTV ÷ CAC', 'payback do CAC', 'equilíbrio', 'quatro paredes', 'payback da loja', 'lucro da rede'],
  'custo fixo': ['quatro paredes', 'equilíbrio (faturamento)', 'equilíbrio (compras)', 'clientes necessários', 'payback da loja', 'lucro da rede'],
  'aluguel/condomínio/fundo': ['peso do aluguel'],
  'gasto de aquisição': ['CAC', 'LTV ÷ CAC', 'payback do CAC'],
  'clientes novos identificados': ['CAC', 'LTV ÷ CAC', 'payback do CAC'],
  'clientes identificados': ['frequência', 'LTV', 'clientes necessários'],
  'investimento de abertura': ['payback da loja'],
  'estoque a custo': ['giro', 'dias de estoque', 'ciclo de caixa'],
  'prazo de recebimento': ['ciclo de caixa'],
  'prazo de pagamento ao fornecedor': ['ciclo de caixa'],
  'vendas': ['valor médio', 'frequência', 'margem real'],
};
function ordenarFaltas(faltas) {
  const base = (s) => Object.keys(DESTRAVA).find((k) => String(s).startsWith(k)) || s;
  const uniq = [...new Set(faltas.map(String))];
  return uniq.map((d) => ({ dado: d, destrava: DESTRAVA[base(d)] || [] }))
    .sort((a, b) => b.destrava.length - a.destrava.length || a.dado.localeCompare(b.dado));
}

module.exports = {
  ok, falta, has, combine, DEFAULT_PARAMS, mergeParams, metaLucro, itemContribution, breakEven,
  ltvEstimado, ltvCoortes, coorteStatus, cacMaximo, ltvSobreCac, paybackCac, paybackLoja, rede,
  farol, farolGiro, etapa, ordenarFaltas, DESTRAVA,
};
