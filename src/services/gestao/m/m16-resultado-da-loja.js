// Mecanismo 16 — Resultado da loja (seção 16).
// Se cada loja se paga sozinha, quanto sobra depois do escritório e quanto falta para a meta.
'use strict';

const { has, div, pct, somaObrig, V } = require('../base/num');
const dados = require('../base/dados');
const tabelas = require('../base/tabelas');
const { FOLHA_MENSAL, PERDA, custoPessoal } = require('./compartilhadas');
const { DEFAULT_PARAMS } = require('../../premissaCalc');

const IBI = 'https://ibinterviewquestions.com/guides/consumer-retail-investment-banking/four-wall-ebitda-new-unit-returns-and-payback';
const RMATH = 'https://www.shopify.com/retail/retail-math';
const META_LOJA_PADRAO = 111000; // seção 16, mecanismo 16, item 6 (dado pelo dono)
const PREMISSA_PADRAO = 125000000; // seção 13: R$ 125 milhões de lucro líquido por ano
const FORA_DA_REDE = DEFAULT_PARAMS.lojasForaDaRede || ['LOJA01'];

const DRE_TEXTO = 'Lançamento mensal, nesta ordem: Venda bruta (tudo o que passou no caixa); (−) Impostos sobre a venda (ICMS líquido de crédito, PIS/COFINS); = Receita líquida; (−) Custo da mercadoria (custo do que foi vendido); = Lucro bruto; (−) Cartão e comissões (taxa do cartão, comissão de venda); = Margem de contribuição; (−) Ocupação (aluguel, condomínio, fundo de promoção); (−) Pessoal (salários, encargos, benefícios); (−) Funcionamento (energia, água, internet, sistemas, manutenção); (−) Perdas (do mecanismo Perdas); = Resultado quatro paredes; (−) Rateio do escritório (compras, marketing, TenisCash, administração); = Resultado da loja. Venda, ocupação, pessoal e perdas vêm dos outros mecanismos quando já lançados.';

const itens = [
  {
    id: 'dre', nome: 'DRE da loja',
    oQueE: 'o resultado do mês da loja, linha por linha.',
    estudo: [{ frase: 'Referência do setor: no 3T26, a Centauro teve margem bruta de 49%, 0,8 ponto abaixo do ano anterior, por remarcação e mais venda digital.', fonte: 'https://maquinadoesporte.com.br/mercado/grupo-sbf-amplia-receita-para-r-2-bilhoes-no-3o-trimestre-mas-ve-lucro-e-rentabilidade-recuarem/' }],
    dadoDaLoja: DRE_TEXTO,
  },
  {
    id: 'margem-contribuicao', nome: 'Margem de contribuição',
    oQueE: 'quanto cada real vendido deixa para pagar os custos fixos.',
    estudo: [{ frase: 'Ponto de equilíbrio = custos fixos ÷ (margem de contribuição ÷ preço de venda).', fonte: RMATH }],
    dadoDaLoja: 'Linhas da DRE.',
  },
  {
    id: 'equilibrio', nome: 'Ponto de equilíbrio',
    oQueE: 'quanto a loja precisa vender no mês para não ter prejuízo.',
    estudo: [{ frase: 'Mesma fonte do item 2.', fonte: RMATH }],
    dadoDaLoja: 'Custo fixo da loja (ocupação + pessoal + funcionamento + rateio) e margem de contribuição %.',
  },
  {
    id: 'quatro-paredes', nome: 'Resultado quatro paredes',
    oQueE: 'o resultado da loja antes de pagar o escritório.',
    estudo: [
      { frase: 'O resultado "quatro paredes" é sempre maior que o resultado da empresa, que ainda paga compras, marketing, tecnologia e direção.', fonte: IBI },
      { frase: 'Olhar só as quatro paredes engana: a Sears manteve centenas de lojas abertas com resultado positivo nas quatro paredes enquanto a empresa perdia dinheiro.', fonte: 'https://seekingalpha.com/article/4288795-investors-in-retailing-should-avoid-focus-on-4-wall-profitability' },
    ],
    dadoDaLoja: 'Linhas da DRE.',
  },
  {
    id: 'rateio', nome: 'Rateio do escritório',
    oQueE: 'a parte dos custos do escritório que cabe a cada loja.',
    estudo: [{ frase: 'Mesma fonte do item 4: o escritório paga compras, marketing, tecnologia e direção.', fonte: IBI }],
    dadoDaLoja: 'Custo mensal do escritório e o critério de rateio (por venda, padrão inicial, editável pelo admin). Baratão (LOJA01) é outra empresa e não entra no rateio.',
  },
  {
    id: 'meta', nome: 'Meta',
    oQueE: 'a distância entre o resultado e a meta.',
    estudo: [{ nota: 'O estudo não traz número para esta parte. As metas são da Sports & Tennis.' }],
    dadoDaLoja: 'Meta de venda por loja (R$ 111 mil) e premissa da rede (R$ 125 milhões de lucro líquido por ano, da seção 13), editáveis pelo admin.',
  },
];

const brl = (k, rot) => ({ k, t: 'brl', rot, min: 0 });
const DRE_MENSAL = {
  nome: 'GestaoDreMensal', titulo: 'DRE do mês (correção manual)', item: 'dre', unico: ['mes'], ordem: '"mes" DESC',
  ajuda: 'Linha vazia usa o que o TenisCash já tem: venda (vendas), custo (custo dos itens vendidos), ocupação (Avaliação de ponto), pessoal (Equipe) e perdas (Perdas). Impostos, cartão e comissões e funcionamento são só lançados aqui.',
  campos: [
    { k: 'mes', t: 'month', rot: 'Mês', obrig: true },
    brl('vendaBruta', 'Venda bruta'), brl('impostos', 'Impostos sobre a venda'), brl('custo', 'Custo da mercadoria'),
    brl('cartaoComissoes', 'Cartão e comissões'), brl('ocupacao', 'Ocupação'), brl('pessoal', 'Pessoal'),
    brl('funcionamento', 'Funcionamento'), brl('perdas', 'Perdas'),
  ],
};
const CUSTO_ESCRITORIO = {
  nome: 'GestaoCustoEscritorio', titulo: 'Custo mensal do escritório', item: 'rateio', unico: ['mes'], rede: true, ordem: '"mes" DESC',
  campos: [
    { k: 'mes', t: 'month', rot: 'Mês', obrig: true },
    brl('compras', 'Compras'), brl('marketing', 'Marketing'), brl('teniscash', 'TenisCash'), brl('administracao', 'Administração'),
    { k: 'criterio', t: 'enum', rot: 'Critério de rateio', ops: [['venda', 'Por venda'], ['igual', 'Igual por loja']], padrao: 'venda' },
  ],
};
const META = {
  nome: 'GestaoMeta', titulo: 'Meta de venda da loja', item: 'meta', unico: ['chave'],
  ajuda: 'Vazio usa a meta da seção 16: R$ 111.000 por mês.',
  campos: [
    { k: 'chave', t: 'enum', rot: 'Meta', obrig: true, ops: [['loja', 'Venda do mês da loja']], padrao: 'loja' },
    brl('vendaMes', 'Meta de venda do mês'),
  ],
};
const META_REDE = {
  nome: 'GestaoMetaRede', titulo: 'Premissa da rede', item: 'meta', unico: ['chave'], rede: true,
  ajuda: 'Vazio usa a premissa da seção 13: R$ 125 milhões de lucro líquido por ano.',
  campos: [
    { k: 'chave', t: 'enum', rot: 'Premissa', obrig: true, ops: [['rede', 'Lucro líquido da rede por ano']], padrao: 'rede' },
    brl('lucroLiquidoAno', 'Lucro líquido por ano'),
  ],
};
const tabelasM16 = [DRE_MENSAL, CUSTO_ESCRITORIO, META, META_REDE];

// ---------------------------------------------------------------- contas puras (testadas)
const pick = (manual, auto) => (has(manual) ? Number(manual) : (has(auto) ? Number(auto) : null));
const sub = (a, ...b) => { const v = somaObrig([a].concat(b)); return v == null ? null : a - (v - a); };

// DRE do mês: manual vence o automático; linha faltando deixa em falta dado tudo o que depende dela
function dre(manual = {}, auto = {}, rateio = null) {
  const L = {};
  for (const k of ['vendaBruta', 'impostos', 'custo', 'cartaoComissoes', 'ocupacao', 'pessoal', 'funcionamento', 'perdas']) L[k] = pick(manual[k], auto[k]);
  L.receitaLiquida = sub(L.vendaBruta, L.impostos);
  L.lucroBruto = sub(L.receitaLiquida, L.custo);
  L.margemContribuicao = sub(L.lucroBruto, L.cartaoComissoes);
  L.quatroParedes = sub(L.margemContribuicao, L.ocupacao, L.pessoal, L.funcionamento, L.perdas);
  L.rateio = has(rateio) ? rateio : null;
  L.resultado = sub(L.quatroParedes, L.rateio);
  L.margemBrutaPct = pct(L.lucroBruto, L.receitaLiquida);
  L.mcPct = pct(L.margemContribuicao, L.vendaBruta);
  L.custoFixo = somaObrig([L.ocupacao, L.pessoal, L.funcionamento, L.rateio]);
  return L;
}
// ponto de equilíbrio = custo fixo ÷ margem de contribuição (fração da venda)
const pontoEquilibrio = (custoFixo, mcFracao) => (has(mcFracao) && mcFracao > 0 ? div(custoFixo, mcFracao) : null);
const comprasParaEquilibrio = (equilibrio, ticket) => { const q = div(equilibrio, ticket); return q == null ? null : Math.ceil(q - 1e-9); };
const vendaSobreMeta = (venda, meta) => pct(venda, meta);
// rateio de um mês para a loja
function rateioLoja({ escritorio, criterio, vendaLoja, vendaRede, nLojas, naRede }) {
  if (!naRede || !has(escritorio)) return null;
  if (criterio === 'igual') return nLojas ? escritorio / nLojas : null;
  const q = div(vendaLoja, vendaRede);
  return q == null ? null : escritorio * q;
}
function custoEscritorio(r) {
  if (!r) return null;
  const v = ['compras', 'marketing', 'teniscash', 'administracao'].map((k) => r[k]).filter(has);
  return v.length ? v.reduce((s, x) => s + x, 0) : null;
}
function mesAnterior(mes, n = 1) { const [a, m] = mes.split('-').map(Number); return new Date(Date.UTC(a, m - 1 - n, 1)).toISOString().slice(0, 7); }
function fimDoMes(mes) { const [a, m] = mes.split('-').map(Number); return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10); }

// ---------------------------------------------------------------- montagem
const LINHAS = [
  ['vendaBruta', 'Venda bruta'], ['impostos', '(−) Impostos sobre a venda'], ['receitaLiquida', '= Receita líquida'], ['custo', '(−) Custo da mercadoria'],
  ['lucroBruto', '= Lucro bruto'], ['cartaoComissoes', '(−) Cartão e comissões'], ['margemContribuicao', '= Margem de contribuição'],
  ['ocupacao', '(−) Ocupação'], ['pessoal', '(−) Pessoal'], ['funcionamento', '(−) Funcionamento'], ['perdas', '(−) Perdas'],
  ['quatroParedes', '= Resultado quatro paredes'], ['rateio', '(−) Rateio do escritório'], ['resultado', '= Resultado da loja'],
];

// DRE de uma loja num mês a partir do que foi carregado
function dreDaLoja(lojaId, mes, raw) {
  const manual = (raw.dreManual[lojaId] || {})[mes] || {};
  const auto = (raw.auto[lojaId] || {})[mes] || {};
  const naRede = raw.rede.some((l) => l.id === lojaId);
  const venda = (id) => pick(((raw.dreManual[id] || {})[mes] || {}).vendaBruta, ((raw.auto[id] || {})[mes] || {}).vendaBruta);
  const vendaRede = raw.rede.map((l) => venda(l.id)).filter(has).reduce((s, x) => s + x, 0) || null;
  const esc = raw.escritorio[mes] || null;
  const rateio = rateioLoja({ escritorio: custoEscritorio(esc), criterio: (esc && esc.criterio) || 'venda', vendaLoja: venda(lojaId), vendaRede, nLojas: raw.rede.length, naRede });
  return Object.assign(dre(manual, auto, rateio), { naRede, nVendas: auto.nVendas || null, coberturaCusto: auto.coberturaCusto, escritorio: custoEscritorio(esc) });
}

function calcular(raw, ctx) {
  const { registros = {} } = raw;
  const lojaId = raw.lojaId;
  if (!lojaId || !raw.auto) return { itens: {}, resumo: {} };
  const out = {}; const resumo = {};
  const mesCorrente = ctx.ate.slice(0, 7);
  const mes = mesAnterior(mesCorrente); // último mês fechado
  const meses = [0, 1, 2, 3, 4, 5, 6].map((i) => mesAnterior(mes, i));
  const D = {};
  for (const m of meses) D[m] = dreDaLoja(lojaId, m, raw);
  const d = D[mes];
  const pv = (v) => V('pct', pct(v, d.vendaBruta));

  // 1 DRE
  if (has(d.vendaBruta) || Object.keys((raw.dreManual[lojaId] || {})[mes] || {}).length) {
    out.dre = [{ t: 'tabela', titulo: 'DRE de ' + mes, cols: [{ rot: 'Linha' }, { rot: 'R$', n: true }, { rot: '% da venda bruta', n: true }],
      linhas: LINHAS.map(([k, rot]) => [{ tipo: 'texto', v: rot }, V('brl', d[k]), pv(d[k])]) },
    { t: 'kv', linhas: [{ rot: 'Margem bruta (% da receita líquida)', v: V('pct', d.margemBrutaPct) }] }];
    if (d.coberturaCusto != null && d.coberturaCusto < 100 && !has(((raw.dreManual[lojaId] || {})[mes] || {}).custo)) {
      out.dre.push({ t: 'aviso', v: 'Custo da mercadoria em falta dado: só ' + d.coberturaCusto.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '% dos itens vendidos no mês têm custo registrado. Lance o custo do mês na correção manual.' });
    }
    if (!d.naRede) out.dre.push({ t: 'texto', v: 'Loja fora da rede (outra empresa): não entra no rateio do escritório.' });
    out.dre.push({ t: 'tabela', titulo: 'Meses anteriores', cols: [{ rot: 'Mês' }, { rot: 'Venda bruta', n: true }, { rot: 'Margem de contribuição', n: true }, { rot: 'Quatro paredes', n: true }, { rot: 'Resultado da loja', n: true }],
      linhas: meses.map((m) => [{ tipo: 'texto', v: m }, V('brl', D[m].vendaBruta), V('brl', D[m].margemContribuicao), V('brl', D[m].quatroParedes), V('brl', D[m].resultado)]) });
    resumo.dre = d.resultado == null ? null : V('brl', d.resultado, { prefixo: 'resultado de ' + mes });
  }

  // 2 Margem de contribuição
  if (has(d.margemContribuicao)) {
    out['margem-contribuicao'] = [{ t: 'kv', linhas: [{ rot: 'Margem de contribuição de ' + mes, v: V('brl', d.margemContribuicao) }, { rot: '% da venda bruta', v: V('pct', d.mcPct) }] }];
    resumo['margem-contribuicao'] = V('pct', d.mcPct);
  }

  // 3 Ponto de equilíbrio
  const eqDe = (x) => pontoEquilibrio(x.custoFixo, x.mcPct == null ? null : x.mcPct / 100);
  const eq = eqDe(d);
  if (eq != null) {
    const ticket = div(d.vendaBruta, d.nVendas);
    let abaixo = 0;
    for (const m of meses) { const e = eqDe(D[m]); if (e == null || !has(D[m].vendaBruta) || D[m].vendaBruta >= e) break; abaixo += 1; }
    out.equilibrio = [{ t: 'kv', linhas: [
      { rot: 'Ponto de equilíbrio de ' + mes, v: V('brl', eq) },
      { rot: 'Custo fixo (ocupação + pessoal + funcionamento + rateio)', v: V('brl', d.custoFixo) },
      { rot: 'Compras para chegar lá', v: V('int', comprasParaEquilibrio(eq, ticket)), nota: ticket != null ? 'tíquete médio do mês R$ ' + ticket.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : 'sem tíquete médio do mês' },
      { rot: 'Meses seguidos abaixo do ponto de equilíbrio', v: V('int', abaixo) },
    ] }];
    resumo.equilibrio = V('brl', eq);
  }

  // 4 Quatro paredes
  if (has(d.quatroParedes)) {
    out['quatro-paredes'] = [{ t: 'kv', linhas: [{ rot: 'Resultado quatro paredes de ' + mes, v: V('brl', d.quatroParedes) }, { rot: '% da venda bruta', v: pv(d.quatroParedes) }] }];
    resumo['quatro-paredes'] = V('brl', d.quatroParedes);
  }

  // 5 Rateio
  if (has(d.escritorio)) {
    const esc = raw.escritorio[mes] || {};
    out.rateio = [{ t: 'kv', linhas: [
      { rot: 'Custo do escritório em ' + mes + ' (rede toda)', v: V('brl', d.escritorio) },
      { rot: 'Critério', v: { tipo: 'texto', v: esc.criterio === 'igual' ? 'Igual por loja' : 'Por venda' } },
      { rot: 'Rateio desta loja', v: V('brl', d.rateio) },
      { rot: 'Resultado da loja depois do rateio', v: V('brl', d.resultado) },
    ] }, { t: 'texto', v: 'Referência: Grupo SBF, margem EBITDA ajustada de 7,1% no 3T26.' }];
    if (!d.naRede) out.rateio.push({ t: 'texto', v: 'Loja fora da rede (outra empresa): sem rateio.' });
    resumo.rateio = d.rateio == null ? null : V('brl', d.rateio);
  }

  // 6 Meta
  const metaReg = (registros.GestaoMeta || [])[0];
  const meta = metaReg && has(metaReg.vendaMes) ? metaReg.vendaMes : META_LOJA_PADRAO;
  const metaPadrao = !(metaReg && has(metaReg.vendaMes));
  const premReg = (registros.GestaoMetaRede || [])[0];
  const premissa = premReg && has(premReg.lucroLiquidoAno) ? premReg.lucroLiquidoAno : PREMISSA_PADRAO;
  const premPadrao = !(premReg && has(premReg.lucroLiquidoAno));
  const vendaCorrente = raw.vendaMesCorrente;
  if (has(vendaCorrente) || has(d.vendaBruta)) {
    const pc = vendaSobreMeta(vendaCorrente, meta);
    const pf = vendaSobreMeta(d.vendaBruta, meta);
    // resultado da rede no mês fechado = soma dos resultados das lojas da rede (o rateio já tira o escritório)
    const faltam = []; let somaRede = 0;
    for (const l of raw.rede) {
      const x = l.id === lojaId ? d : dreDaLoja(l.id, mes, raw);
      if (x.resultado == null) faltam.push(l.code || l.name); else somaRede += x.resultado;
    }
    const redeOk = raw.rede.length && !faltam.length;
    const metaMensalRede = premissa / 12;
    out.meta = [{ t: 'kv', linhas: [
      { rot: 'Meta de venda do mês' + (metaPadrao ? ' (padrão da seção 16)' : ''), v: V('brl', meta) },
      { rot: 'Venda de ' + mesCorrente + ' até ' + ctx.ate.split('-').reverse().join('/') + ' ÷ meta', v: V('pct', pc) },
      { rot: 'Venda de ' + mes + ' ÷ meta', v: V('pct', pf) },
      { rot: 'Premissa da rede: lucro líquido por ano' + (premPadrao ? ' (padrão da seção 13)' : ''), v: V('brl', premissa) },
      { rot: 'Premissa por mês (÷ 12)', v: V('brl', metaMensalRede) },
      { rot: 'Resultado das lojas da rede em ' + mes + ' (quatro paredes − escritório)', v: V('brl', redeOk ? somaRede : null), nota: faltam.length ? 'falta a DRE completa de: ' + faltam.join(', ') : null },
      { rot: 'Resultado da rede ÷ premissa do mês', v: V('pct', redeOk ? pct(somaRede, metaMensalRede) : null) },
    ] }, { t: 'texto', v: 'O resultado da loja vem antes do imposto de renda; a premissa é de lucro líquido.' }];
    resumo.meta = pc == null ? (pf == null ? null : V('pct', pf, { prefixo: 'venda de ' + mes + ' ÷ meta' })) : V('pct', pc, { prefixo: 'venda do mês ÷ meta' });
  }

  return { itens: out, resumo };
}

// ---------------------------------------------------------------- leitura
async function carregar(db, lojaId, ctx) {
  const mesCorrente = ctx.ate.slice(0, 7);
  const mes = mesAnterior(mesCorrente);
  const ini = mesAnterior(mes, 6) + '-01';
  const fim = fimDoMes(mes);
  const MES = `to_char(${dados.DIA('s."createdAt"')}, 'YYYY-MM')`;
  const q = (sql, ...a) => db.$queryRawUnsafe(sql, ...a).catch(() => []);
  const [lojasAtivas, vendasMes, custos, ocup, folha, perdas, dreRows, escRows, vendaCor] = await Promise.all([
    q(`SELECT id, code, name FROM "Store" WHERE active = true ORDER BY code`),
    q(`SELECT s."storeId" loja, ${MES} mes, COUNT(*)::int n, SUM(s."totalAmount") valor FROM "Sale" s
       WHERE s."status" = 'completed' AND ${dados.DIA('s."createdAt"')} BETWEEN $1::date AND $2::date GROUP BY 1, 2`, ini, fim),
    q(`SELECT ${MES} mes, COUNT(*)::int itens, COUNT(i."unitCost")::int "comCusto", SUM(i."unitCost" * i.quantity) custo
       FROM "SaleItem" i JOIN "Sale" s ON s.id = i."saleId" WHERE s."status" = 'completed' AND s."storeId" = $1
         AND ${dados.DIA('s."createdAt"')} BETWEEN $2::date AND $3::date GROUP BY 1`, lojaId, ini, fim),
    q(`SELECT "lojaId", mes, aluguel, condominio, fundo FROM "PontoOcupacaoMensal" WHERE mes BETWEEN $1 AND $2`, ini.slice(0, 7), mes),
    q(`SELECT * FROM "GestaoFolhaMensal" WHERE mes BETWEEN $1 AND $2`, ini.slice(0, 7), mes),
    q(`SELECT "lojaId", to_char("data", 'YYYY-MM') mes, SUM("valorCusto") valor FROM "GestaoPerda" WHERE "data" BETWEEN $1::date AND $2::date GROUP BY 1, 2`, ini, fim),
    q(`SELECT * FROM "GestaoDreMensal" WHERE mes BETWEEN $1 AND $2`, ini.slice(0, 7), mes),
    tabelas.listar(db, CUSTO_ESCRITORIO, lojaId).catch(() => []),
    dados.vendas(db, lojaId, mesCorrente + '-01', ctx.ate),
  ]);
  const nOrNull = (v) => (v == null ? null : Number(v));
  const auto = {}; const put = (l, m) => { auto[l] = auto[l] || {}; auto[l][m] = auto[l][m] || {}; return auto[l][m]; };
  for (const r of vendasMes) { if (!r.loja) continue; const a = put(r.loja, r.mes); a.vendaBruta = Math.round(Number(r.valor) * 100) / 100; a.nVendas = Number(r.n); }
  for (const r of custos) {
    const a = put(lojaId, r.mes);
    a.coberturaCusto = r.itens ? (Number(r.comCusto) / Number(r.itens)) * 100 : null;
    a.custo = r.itens && Number(r.comCusto) === Number(r.itens) ? Math.round(Number(r.custo) * 100) / 100 : null;
  }
  for (const r of ocup) { const al = nOrNull(r.aluguel); const co = nOrNull(r.condominio); const fu = nOrNull(r.fundo); put(r.lojaId, r.mes).ocupacao = al != null && co != null && fu != null ? al + co + fu : null; }
  const folhaN = folha.map((r) => tabelas.normalizar(FOLHA_MENSAL, r));
  folha.forEach((r, i) => { put(r.lojaId, folhaN[i].mes).pessoal = custoPessoal(folhaN[i]); });
  for (const r of perdas) put(r.lojaId, r.mes).perdas = nOrNull(r.valor);
  // DRE manual de todas as lojas (para o rateio e a soma da rede)
  const dreManual = {};
  for (const r of dreRows) { const n = tabelas.normalizar(DRE_MENSAL, r); dreManual[r.lojaId] = dreManual[r.lojaId] || {}; dreManual[r.lojaId][n.mes] = n; }
  const escritorio = {};
  for (const r of escRows) escritorio[r.mes] = r;
  const rede = lojasAtivas.filter((l) => !FORA_DA_REDE.includes(l.code));
  return { lojaId, auto, dreManual, escritorio, rede, vendaMesCorrente: vendaCor.valor };
}

module.exports = {
  slug: 'resultado-da-loja', titulo: 'Resultado da loja',
  definicao: 'Se cada loja se paga sozinha, quanto sobra depois do escritório e quanto falta para a meta.',
  itens, tabelas: tabelasM16, carregar, calcular,
  contas: { dre, pontoEquilibrio, comprasParaEquilibrio, vendaSobreMeta, rateioLoja, custoEscritorio, mesAnterior, META_LOJA_PADRAO, PREMISSA_PADRAO },
};
