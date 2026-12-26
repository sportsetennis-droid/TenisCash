// Mecanismo 8 — Grade de numeração (seção 16).
// Categoria = a do mecanismo 7 quando cadastrada; senão a categoria do cadastro do produto.
'use strict';

const { pct, V } = require('../base/num');
const dados = require('../base/dados');
const tabelas = require('../base/tabelas');
const { semana } = require('../avaliacaoPontoCalc');
const { CATEGORIA } = require('./compartilhadas');
const m7 = require('./m07-mix-por-categoria');

const { norm } = m7.contas;
const UCL = 'https://discovery.ucl.ac.uk/id/eprint/10220174/1/Akchen_Caro_On-Size-Substitution.pdf';

const itens = [
  {
    id: 'curva', nome: 'Curva de numeração',
    oQueE: 'quanto cada número vende dentro da categoria.',
    estudo: [
      { frase: 'A curva tem forma de sino: 60% a 70% dos pares ficam em 4 ou 5 números centrais.', fonte: 'https://eightx.co/blog/footwear-brand-inventory-planning' },
      { frase: 'Comprar a grade errada pode custar até 20% do lucro.', fonte: 'https://www.kearney.com/service/digital-analytics/article/when-sizes-styles-and-seasons-multiply-why-footwear-and-apparel-planning-breaks-at-scale' },
    ],
    dadoDaLoja: 'Venda e estoque por número, categoria e gênero (TenisCash). O admin marca quais são os números centrais de cada categoria.',
  },
  {
    id: 'grade-completa', nome: 'Grade completa',
    oQueE: 'o modelo tem todos os números centrais em estoque.',
    estudo: [{ frase: 'Quando faltam vários números ao mesmo tempo, a troca para o número vizinho cai e a venda perdida aumenta muito.', fonte: 'https://pubsonline.informs.org/doi/fpi/10.1287/msom.2022.1135' }],
    dadoDaLoja: 'Estoque por modelo e número (TenisCash).',
  },
  {
    id: 'falta-numero', nome: 'Falta de número',
    oQueE: 'o consumidor procurou um número que a loja não tinha.',
    estudo: [{ frase: 'Em 217 lojas e 503 modelos de calçado masculino, cerca de 28% da procura de um item em falta virou venda perdida.', fonte: 'https://ideas.repec.org/a/inm/ormsom/v25y2023i2p468-488.html' }],
    dadoDaLoja: 'Botão do vendedor "não tinha o número", com modelo, número pedido e se comprou outro número (sim ou não).',
  },
  {
    id: 'numero-vizinho', nome: 'Número vizinho',
    oQueE: 'o consumidor sem o número dele leva o número ao lado.',
    estudo: [
      { frase: 'Quase 25% da procura não atendida por falta de número passa para o número vizinho.', fonte: UCL },
      { frase: 'Essa troca pesa mais quando a procura pelo modelo é baixa.', fonte: 'https://discovery.ucl.ac.uk/id/eprint/10220174' },
    ],
    dadoDaLoja: 'O mesmo registro do item 3.',
  },
  {
    id: 'orfaos', nome: 'Pares órfãos',
    oQueE: 'pares de modelos que ficaram com poucos números.',
    estudo: [{ frase: 'No fim da vida do modelo, juntar os números soltos num só lugar e remarcar.', fonte: 'https://o9solutions.com/articles/advanced-size-curve-analysis' }],
    dadoDaLoja: 'Estoque por modelo e número (TenisCash).',
  },
];

const tabelasM8 = [
  {
    nome: 'GestaoNumeroCentral', titulo: 'Números centrais', item: 'curva', unico: ['categoria', 'genero'], ordem: '"categoria", "genero"',
    ajuda: 'Categoria como aparece na curva. Gênero como no cadastro do produto (ex.: Homem, Mulher); "todos" vale para qualquer gênero.',
    campos: [
      { k: 'categoria', t: 'text', rot: 'Categoria', obrig: true },
      { k: 'genero', t: 'text', rot: 'Gênero', obrig: true, padrao: 'todos' },
      { k: 'numeros', t: 'list', rot: 'Números centrais (separe por vírgula)' },
    ],
    validar: (r) => (r.numeros.length ? null : 'Números centrais: obrigatório'),
  },
  {
    nome: 'GestaoFaltaNumero', titulo: 'Não tinha o número', item: 'falta-numero', ordem: '"data" DESC, "createdAt" DESC',
    campos: [
      { k: 'data', t: 'date', rot: 'Data', obrig: true },
      { k: 'modelo', t: 'text', rot: 'Modelo', obrig: true },
      { k: 'numero', t: 'text', rot: 'Número pedido', obrig: true },
      { k: 'comprouOutro', t: 'bool', rot: 'Comprou outro número', obrig: true },
    ],
  },
];

// ---------------------------------------------------------------- contas puras (testadas)
const normNum = (s) => String(s == null ? '' : s).trim().replace(',', '.').toUpperCase();
const generoDe = (x) => (x.genero ? String(x.genero) : 'sem gênero');
function catDe(x, categorias) {
  if (categorias && categorias.length) { const c = m7.contas.categoriaDe(x, categorias); if (c !== m7.contas.SEM) return c; }
  return x.categoria ? String(x.categoria) : 'sem categoria';
}
function centraisDe(cat, gen, centrais) {
  const daCat = (centrais || []).filter((c) => norm(c.categoria) === norm(cat));
  const r = daCat.find((c) => norm(c.genero) === norm(gen)) || daCat.find((c) => norm(c.genero) === 'todos');
  return r ? r.numeros.map(normNum) : null;
}
// curva de um grupo: venda e estoque por número, diferença em pontos e concentração nos centrais
function curva(vendaPorNum, estPorNum, centrais) {
  const nums = [...new Set(Object.keys(vendaPorNum).concat(Object.keys(estPorNum)))].sort((a, b) => (Number(a) - Number(b)) || a.localeCompare(b));
  const tv = Object.values(vendaPorNum).reduce((s, x) => s + x, 0);
  const te = Object.values(estPorNum).reduce((s, x) => s + x, 0);
  const linhas = nums.map((n) => {
    const pv = tv ? pct(vendaPorNum[n] || 0, tv) : null;
    const pe = te ? pct(estPorNum[n] || 0, te) : null;
    return { numero: n, pctVenda: pv, pctEstoque: pe, diferenca: pv != null && pe != null ? pe - pv : null };
  });
  const concentracao = centrais && tv ? pct(centrais.reduce((s, n) => s + (vendaPorNum[n] || 0), 0), tv) : null;
  return { linhas, concentracao, paresVendidos: tv, paresEstoque: te };
}
const diferenca = (pctEstoque, pctVenda) => (pctEstoque != null && pctVenda != null ? pctEstoque - pctVenda : null);
const gradeCompleta = (completos, ativos) => pct(completos, ativos);
// pares em modelos com 2 números ou menos ÷ total de pares
function orfaos(estoque) {
  const mod = new Map();
  for (const e of estoque) {
    if (!(e.qtd > 0)) continue;
    const x = mod.get(e.productId) || { produto: e.produto, nums: new Set(), pares: 0 };
    x.nums.add(normNum(e.numero)); x.pares += e.qtd; mod.set(e.productId, x);
  }
  let total = 0; let orf = 0; const lista = [];
  for (const [id, x] of mod) { total += x.pares; if (x.nums.size <= 2) { orf += x.pares; lista.push({ productId: id, produto: x.produto, numeros: [...x.nums], pares: x.pares }); } }
  return { total, orfaos: orf, pct: total ? pct(orf, total) : null, lista: lista.sort((a, b) => b.pares - a.pares) };
}
const vizinho = (comprouOutro, procuras) => pct(comprouOutro, procuras);

function calcular(raw, ctx) {
  const { registros = {}, itensPeriodo = [], estoque = [], categorias = [] } = raw;
  const centrais = registros.GestaoNumeroCentral || [];
  const faltas = registros.GestaoFaltaNumero || [];
  const out = {}; const resumo = {};

  // 1 Curva por categoria + gênero
  const grupos = new Map();
  const g = (x) => { const k = catDe(x, categorias) + '|' + generoDe(x); if (!grupos.has(k)) grupos.set(k, { cat: catDe(x, categorias), gen: generoDe(x), venda: {}, est: {} }); return grupos.get(k); };
  for (const it of itensPeriodo) { if (it.numero == null) continue; const x = g(it); const n = normNum(it.numero); x.venda[n] = (x.venda[n] || 0) + it.qtd; }
  for (const e of estoque) { if (e.numero == null) continue; const x = g(e); const n = normNum(e.numero); x.est[n] = (x.est[n] || 0) + e.qtd; }
  const blocosCurva = []; let maior = null;
  for (const x of [...grupos.values()].sort((a, b) => (a.cat + a.gen).localeCompare(b.cat + b.gen))) {
    const cen = centraisDe(x.cat, x.gen, centrais);
    const c = curva(x.venda, x.est, cen);
    if (!maior || c.paresVendidos > maior.c.paresVendidos) maior = { x, c, cen };
    blocosCurva.push({ t: 'tabela', titulo: x.cat + ' · ' + x.gen + (cen ? ' · centrais ' + cen.join(', ') : ''), cols: [{ rot: 'Número' }, { rot: '% da venda', n: true }, { rot: '% do estoque', n: true }, { rot: 'Diferença', n: true }],
      linhas: c.linhas.map((l) => [{ tipo: 'texto', v: l.numero }, V('pct', l.pctVenda), V('pct', l.pctEstoque), V('pontos', l.diferenca)]) });
    blocosCurva.push({ t: 'kv', linhas: [{ rot: 'Concentração da venda nos números centrais', v: V('pct', c.concentracao), nota: cen ? null : 'marque os números centrais desta categoria' }] });
  }
  if (blocosCurva.length) {
    out.curva = blocosCurva.concat([{ t: 'texto', v: 'Diferença negativa: estoque abaixo da venda naquele número. Referência do estudo: 60% a 70% dos pares nos números centrais.' }]);
    resumo.curva = maior && maior.c.concentracao != null ? V('pct', maior.c.concentracao, { prefixo: 'centrais de ' + maior.x.cat + ' · ' + maior.x.gen }) : null;
  }

  // 2 Grade completa: modelos ativos em grupos com números centrais marcados
  const modelos = new Map();
  for (const e of estoque) {
    if (!e.ativo || !(e.qtd > 0)) continue;
    const x = modelos.get(e.productId) || { produto: e.produto, cat: catDe(e, categorias), gen: generoDe(e), nums: new Set() };
    x.nums.add(normNum(e.numero)); modelos.set(e.productId, x);
  }
  let ativos = 0; let completos = 0; const incompletos = [];
  for (const x of modelos.values()) {
    const cen = centraisDe(x.cat, x.gen, centrais);
    if (!cen) continue;
    ativos += 1;
    const faltam = cen.filter((n) => !x.nums.has(n));
    if (!faltam.length) completos += 1; else incompletos.push({ produto: x.produto, faltam });
  }
  if (ativos) {
    const gc = gradeCompleta(completos, ativos);
    out['grade-completa'] = [{ t: 'kv', linhas: [{ rot: 'Modelos ativos com todos os números centrais', v: V('pct', gc), nota: completos + ' de ' + ativos + ' modelos' }] },
      { t: 'tabela', titulo: 'Modelos com número central zerado', cols: [{ rot: 'Modelo' }, { rot: 'Números zerados' }], linhas: incompletos.slice(0, 200).map((i) => [{ tipo: 'texto', v: i.produto }, { tipo: 'texto', v: i.faltam.join(', ') }]) }];
    resumo['grade-completa'] = V('pct', gc);
  } else out['grade-completa'] = [{ t: 'falta', motivo: centrais.length ? 'nenhum modelo em estoque nas categorias com números centrais' : 'marque os números centrais no item 1' }];

  // 3 Falta de número: por semana e por modelo e número (período)
  const fp = faltas.filter((f) => f.data >= ctx.de && f.data <= ctx.ate);
  if (faltas.length) {
    const sem = {}; const mn = {};
    for (const f of fp) { const s = semana(f.data); sem[s] = (sem[s] || 0) + 1; const k = f.modelo + ' · ' + f.numero; mn[k] = (mn[k] || 0) + 1; }
    out['falta-numero'] = [{ t: 'kv', linhas: [{ rot: 'Procuras sem número no período', v: V('int', fp.length) }] },
      { t: 'tabela', titulo: 'Por semana', cols: [{ rot: 'Semana' }, { rot: 'Procuras', n: true }], linhas: Object.keys(sem).sort().reverse().map((s) => [{ tipo: 'texto', v: s }, V('int', sem[s])]) },
      { t: 'tabela', titulo: 'Por modelo e número', cols: [{ rot: 'Modelo · número' }, { rot: 'Procuras', n: true }], linhas: Object.entries(mn).sort((a, b) => b[1] - a[1]).map(([k, v]) => [{ tipo: 'texto', v: k }, V('int', v)]) }];
    resumo['falta-numero'] = V('int', fp.length, { sufixo: 'procuras no período' });
  }

  // 4 Número vizinho
  if (fp.length) {
    const comprou = fp.filter((f) => f.comprouOutro).length;
    const vz = vizinho(comprou, fp.length);
    out['numero-vizinho'] = [{ t: 'kv', linhas: [{ rot: 'Compraram outro número', v: V('pct', vz), nota: comprou + ' de ' + fp.length + ' procuras' }] }, { t: 'texto', v: 'Cerca de 25% na pesquisa.' }];
    resumo['numero-vizinho'] = V('pct', vz);
  }

  // 5 Pares órfãos
  const o = orfaos(estoque);
  if (o.total) {
    out.orfaos = [{ t: 'kv', linhas: [{ rot: 'Pares em modelos com 2 números ou menos', v: V('pct', o.pct), nota: o.orfaos + ' de ' + o.total + ' pares' }] },
      { t: 'tabela', titulo: 'Modelos', cols: [{ rot: 'Modelo' }, { rot: 'Números' }, { rot: 'Pares', n: true }], linhas: o.lista.slice(0, 200).map((l) => [{ tipo: 'texto', v: l.produto }, { tipo: 'texto', v: l.numeros.join(', ') }, V('int', l.pares)]) }];
    resumo.orfaos = V('pct', o.pct);
  }

  return { itens: out, resumo };
}

async function carregar(db, lojaId, ctx) {
  const [itensPeriodo, estoque, categorias] = await Promise.all([
    dados.itensVendidos(db, lojaId, ctx.de, ctx.ate),
    dados.estoque(db, lojaId),
    tabelas.listar(db, CATEGORIA, lojaId).catch(() => []),
  ]);
  return { itensPeriodo, estoque, categorias };
}

module.exports = {
  slug: 'grade-de-numeracao', titulo: 'Grade de numeração',
  definicao: 'Ter o número do cliente nos modelos que vendem, sem acumular pares encalhados nas pontas da grade.',
  itens, tabelas: tabelasM8, carregar, calcular,
  contas: { curva, diferenca, gradeCompleta, orfaos, vizinho, centraisDe, normNum },
};
