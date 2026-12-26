// Mecanismo 7 — Mix por categoria (seção 16).
'use strict';

const { has, div, pct, V } = require('../base/num');
const dados = require('../base/dados');
const { CATEGORIA, CATEGORIA_MENSAL } = require('./compartilhadas');

const UMB = 'https://umbrex.com/?p=388378';

const NOTA = { nota: 'O estudo não traz um número de referência para esta conta. A medida é da própria loja.' };
const PAPEIS = [['destino', 'Destino'], ['rotina', 'Rotina'], ['sazonal', 'Sazonal ou ocasional'], ['conveniencia', 'Conveniência']];

const itens = [
  {
    id: 'categorias', nome: 'Categorias',
    oQueE: 'a divisão dos produtos pelo jeito que o cliente decide (corrida, casual, futebol, academia, infantil, meias e acessórios).',
    estudo: [{ frase: 'A gestão por categoria começa por dar a cada categoria um papel, uma estratégia e táticas.', fonte: UMB }],
    dadoDaLoja: 'Lista de categorias editável pelo admin; cada produto ligado a uma categoria pelos valores do cadastro.',
  },
  {
    id: 'papel', nome: 'Papel da categoria',
    oQueE: 'a função de cada categoria na loja.',
    estudo: [
      { frase: 'Os quatro papéis clássicos são: destino (faz o cliente escolher a loja), rotina (necessidade recorrente), sazonal ou ocasional, e conveniência (completa a compra).', fonte: UMB },
      { frase: 'O papel é do varejista, não da categoria: muda conforme a loja e não é permanente.', fonte: 'https://umbrex.com/?p=402608' },
    ],
    dadoDaLoja: 'Papel de cada categoria, por loja (destino, rotina, sazonal, conveniência), com data da última revisão.',
  },
  {
    id: 'espaco', nome: 'Espaço e venda',
    oQueE: 'se o espaço de cada categoria combina com a venda dela.',
    estudo: [NOTA],
    dadoDaLoja: 'Percentual do espaço de exposição ocupado por categoria.',
  },
  {
    id: 'margem', nome: 'Margem e retorno',
    oQueE: 'quanto cada categoria deixa de lucro e quanto rende o dinheiro parado no estoque dela.',
    estudo: [
      { frase: 'Retorno do estoque (GMROI) = lucro bruto ÷ estoque médio a custo. Lojas de calçados: 1,86.', fonte: 'https://www.opensend.com/post/gross-margin-return-on-investmenti-statistics-ecommerce' },
      { frase: 'Artigos esportivos: 2,10.', fonte: 'https://www.shopify.com/retail/gmroi' },
      { frase: 'O retorno total da loja esconde diferenças: num exemplo, a loja rende 2,70 por real em estoque e a categoria de camisetas rende 0,92.', fonte: 'https://www.shopify.com/au/blog/gmroi' },
    ],
    dadoDaLoja: 'Venda, custo da venda e estoque médio a custo por categoria (do TenisCash ou lançamento mensal).',
  },
  {
    id: 'corte', nome: 'Corte de itens',
    oQueE: 'tirar modelos que vendem pouco.',
    estudo: [
      { frase: 'Numa rede holandesa, cortar 25% dos itens de uma categoria causou perda forte no curto prazo, efeito negativo fraco no longo prazo e atraiu compradores novos.', fonte: 'https://repub.eur.nl/pub/56606' },
      { frase: 'Num varejista online, o corte de sortimento reduziu a venda total, com perda maior nas categorias compradas com menos frequência.', fonte: 'https://msbfile03.usc.edu/digitalmeasures/jnunes/intellcont/Effect%20of%20Assortment%20Reduction%20on%20Retention-1.pdf' },
    ],
    dadoDaLoja: 'Lista de modelos candidatos ao corte, com venda dos últimos 90 dias, data da decisão e motivo.',
  },
  {
    id: 'venda-casada', nome: 'Venda casada',
    oQueE: 'vender o complemento junto com o produto principal (meia, palmilha, acessório com o tênis).',
    estudo: [{ frase: 'Itens complementares dependem uns dos outros: tirar um acessório pode derrubar a venda do produto principal.', fonte: 'https://umbrex.com/resources/industry-analyses/how-to-analyze-a-retail-company/stock-keeping-unit-sku-rationalization-and-retail-product-assortment-optimization/' }],
    dadoDaLoja: 'Itens de cada venda no TenisCash.',
  },
];

const tabelas = [
  CATEGORIA,
  {
    nome: 'GestaoPapelCategoria', titulo: 'Papel da categoria', item: 'papel', unico: ['categoria'], ordem: '"categoria"',
    campos: [
      { k: 'categoria', t: 'text', rot: 'Categoria', obrig: true },
      { k: 'papel', t: 'enum', rot: 'Papel', obrig: true, ops: PAPEIS },
      { k: 'revisadoEm', t: 'date', rot: 'Última revisão' },
    ],
  },
  {
    nome: 'GestaoEspacoCategoria', titulo: 'Espaço de exposição', item: 'espaco', unico: ['categoria'], ordem: '"categoria"',
    campos: [
      { k: 'categoria', t: 'text', rot: 'Categoria', obrig: true },
      { k: 'pctEspaco', t: 'pct', rot: '% do espaço de exposição', obrig: true, min: 0, max: 100 },
    ],
  },
  CATEGORIA_MENSAL,
  {
    nome: 'GestaoCorteItem', titulo: 'Corte de item', item: 'corte', ordem: '"dataDecisao" DESC NULLS LAST, "createdAt" DESC',
    campos: [
      { k: 'modelo', t: 'text', rot: 'Modelo', obrig: true },
      { k: 'categoria', t: 'text', rot: 'Categoria' },
      { k: 'venda90', t: 'brl', rot: 'Venda dos últimos 90 dias', min: 0 },
      { k: 'dataDecisao', t: 'date', rot: 'Data da decisão' },
      { k: 'motivo', t: 'text', rot: 'Motivo' },
    ],
  },
];

// ---------------------------------------------------------------- categorias
const norm = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const SEM = 'sem categoria';
// produto entra na categoria se categoria, subcategoria ou o nome baterem com um dos valores
function categoriaDe(prod, categorias) {
  const c = norm(prod.categoria); const g = norm(prod.genero); const nome = ' ' + norm(prod.produto).replace(/[^a-z0-9]+/g, ' ') + ' ';
  for (const cat of categorias || []) {
    for (const v0 of cat.valores || []) {
      const v = norm(v0); if (!v) continue;
      if (v === c || v === g || nome.includes(' ' + v.replace(/[^a-z0-9]+/g, ' ').trim() + ' ')) return cat.nome;
    }
  }
  return SEM;
}

// ---------------------------------------------------------------- contas puras (testadas)
const margemBruta = (venda, custo) => (has(venda) && has(custo) ? pct(venda - custo, venda) : null);
const retornoEstoque = (lucroBruto12, estoqueMedio) => div(lucroBruto12, estoqueMedio);
const espacoVenda = (pesoVenda, pesoEspaco) => div(pesoVenda, pesoEspaco);
const ehCalcado = (it) => /tenis|chuteira|calcado|sapatenis|bota/.test(norm(it.categoria) + ' ' + norm(it.produto).split(' ')[0]);
const ehComplemento = (it) => /acessorio|meia/.test(norm(it.categoria)) || /\b(meia|meiao|palmilha)\b/.test(norm(it.produto));
// vendas de calçado com meia ou acessório ÷ vendas de calçado
function vendaCasada(itensVend) {
  const porVenda = new Map();
  for (const it of itensVend) { if (!porVenda.has(it.saleId)) porVenda.set(it.saleId, []); porVenda.get(it.saleId).push(it); }
  let calc = 0; let casadas = 0;
  for (const lista of porVenda.values()) {
    if (!lista.some(ehCalcado)) continue;
    calc += 1;
    if (lista.some((x) => !ehCalcado(x) && ehComplemento(x))) casadas += 1;
  }
  return { calcado: calc, casadas, pct: calc ? pct(casadas, calc) : null };
}
// estoque médio a custo da categoria: média dos meses lançados nos 12 meses
function estoqueMedio(mensal, nome, mesIni, mesFim) {
  const v = (mensal || []).filter((r) => r.tipo === 'categoria' && norm(r.nome) === norm(nome) && r.mes >= mesIni && r.mes <= mesFim && r.estoqueMedioCusto != null).map((r) => r.estoqueMedioCusto);
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
}
// venda e custo por mês da categoria; mês com correção manual (venda e custo) vence o automático
function vendaCusto12(itens12, nome, categorias, mensal, mesIni, mesFim, tipo = 'categoria', chave = (it) => categoriaDe(it, categorias)) {
  const meses = {};
  for (const it of itens12) {
    if (chave(it) !== nome) continue;
    const m = it.dia.slice(0, 7);
    const x = meses[m] || (meses[m] = { venda: 0, vendaComCusto: 0, custo: 0 });
    x.venda += it.valor;
    if (it.custo != null) { x.vendaComCusto += it.valor; x.custo += it.custo * it.qtd; }
  }
  for (const r of mensal || []) {
    if (r.tipo !== tipo || norm(r.nome) !== norm(nome) || r.mes < mesIni || r.mes > mesFim) continue;
    if (r.venda != null && r.custo != null) meses[r.mes] = { venda: r.venda, vendaComCusto: r.venda, custo: r.custo, manual: true };
  }
  let venda = 0; let vcc = 0; let custo = 0; let tem = false;
  for (const x of Object.values(meses)) { tem = true; venda += x.venda; vcc += x.vendaComCusto; custo += x.custo; }
  if (!tem) return null;
  return { venda, vendaComCusto: vcc, custo, cobertura: pct(vcc, venda), lucroBruto: vcc ? vcc - custo : null };
}

function calcular(raw, ctx) {
  const { registros = {}, itensPeriodo = [], itens12 = [], itensLongo = [], estoque = [] } = raw;
  const categorias = registros.GestaoCategoria || [];
  const papeis = registros.GestaoPapelCategoria || [];
  const espacos = registros.GestaoEspacoCategoria || [];
  const mensal = registros.GestaoCategoriaMensal || [];
  const cortes = registros.GestaoCorteItem || [];
  const out = {}; const resumo = {};
  const nomes = categorias.map((c) => c.nome);
  const mesFim = ctx.hoje.slice(0, 7);
  const [a, m] = mesFim.split('-').map(Number);
  const mesIni = new Date(Date.UTC(a, m - 12, 1)).toISOString().slice(0, 7);

  // 1 Categorias — venda e estoque por categoria
  const vendaCat = {}; const estCat = {};
  for (const it of itensPeriodo) { const c = categoriaDe(it, categorias); vendaCat[c] = (vendaCat[c] || 0) + it.valor; }
  for (const e of estoque) { const c = categoriaDe(e, categorias); const x = estCat[c] || (estCat[c] = { pares: 0, custo: 0, semCusto: 0 }); x.pares += e.qtd; if (e.custo != null) x.custo += e.custo * e.qtd; else x.semCusto += e.qtd; }
  const totalVenda = itensPeriodo.length ? itensPeriodo.reduce((s, i) => s + i.valor, 0) : null;
  if (categorias.length) {
    const lista = nomes.concat(vendaCat[SEM] || estCat[SEM] ? [SEM] : []);
    out.categorias = [{ t: 'tabela', cols: [{ rot: 'Categoria' }, { rot: 'Venda no período', n: true }, { rot: 'Peso na venda', n: true }, { rot: 'Pares em estoque', n: true }, { rot: 'Estoque a custo', n: true }],
      linhas: lista.map((c) => [{ tipo: 'texto', v: c }, V('brl', totalVenda == null ? null : vendaCat[c] || 0), V('pct', pct(vendaCat[c] || 0, totalVenda)), V('int', estCat[c] ? estCat[c].pares : (estoque.length ? 0 : null)), V('brl', estCat[c] && !estCat[c].semCusto ? estCat[c].custo : null)]) }];
    if (estoque.some((e) => e.custo == null)) out.categorias.push({ t: 'texto', v: 'Estoque a custo só aparece na categoria em que todos os produtos têm custo no cadastro.' });
    resumo.categorias = V('int', categorias.length, { sufixo: categorias.length === 1 ? 'categoria' : 'categorias' });
  } else out.categorias = [{ t: 'falta', motivo: 'cadastre as categorias' }];

  // 2 Papel
  if (categorias.length) {
    const comPapel = nomes.filter((n) => papeis.some((p) => norm(p.categoria) === norm(n) && p.papel));
    const pp = pct(comPapel.length, nomes.length);
    out.papel = [{ t: 'kv', linhas: [{ rot: 'Categorias com papel definido', v: V('pct', pp), nota: comPapel.length + ' de ' + nomes.length }] },
      { t: 'tabela', cols: [{ rot: 'Categoria' }, { rot: 'Papel' }, { rot: 'Última revisão' }], linhas: nomes.map((n) => { const p = papeis.find((x) => norm(x.categoria) === norm(n)); const o = p && PAPEIS.find((y) => y[0] === p.papel); return [{ tipo: 'texto', v: n }, V('texto', o ? o[1] : null), V('data', p ? p.revisadoEm : null)]; }) }];
    resumo.papel = V('pct', pp);
  }

  // 3 Espaço e venda
  const linhasEsp = [];
  for (const e of espacos) {
    const nome = nomes.find((n) => norm(n) === norm(e.categoria)) || e.categoria;
    const pv = totalVenda == null ? null : pct(vendaCat[nome] || 0, totalVenda);
    linhasEsp.push({ nome, pv, pe: e.pctEspaco, r: espacoVenda(pv, e.pctEspaco) });
  }
  if (linhasEsp.length) {
    out.espaco = [{ t: 'tabela', cols: [{ rot: 'Categoria' }, { rot: 'Peso na venda', n: true }, { rot: 'Peso no espaço', n: true }, { rot: 'Venda ÷ espaço', n: true }], linhas: linhasEsp.map((l) => [{ tipo: 'texto', v: l.nome }, V('pct', l.pv), V('pct', l.pe), V('num2', l.r)]) },
      { t: 'texto', v: 'Acima de 1: a categoria vende mais do que o espaço que ocupa; abaixo de 1: vende menos.' }];
    const com = linhasEsp.filter((l) => l.r != null);
    resumo.espaco = com.length ? V('int', com.length, { sufixo: com.length === 1 ? 'categoria com espaço e venda' : 'categorias com espaço e venda' }) : null;
  }

  // 4 Margem e retorno (últimos 12 meses)
  const nomesM = nomes.length ? nomes.concat([SEM]) : [SEM];
  const linhasM = [];
  for (const nome of nomesM) {
    const vc = vendaCusto12(itens12, nome, categorias, mensal, mesIni, mesFim);
    const est = estoqueMedio(mensal, nome, mesIni, mesFim);
    if (!vc && est == null) continue;
    linhasM.push({ nome, vc, est, mg: vc ? margemBruta(vc.vendaComCusto || null, vc.vendaComCusto ? vc.custo : null) : null, ret: vc ? retornoEstoque(vc.lucroBruto, est) : null });
  }
  if (linhasM.length) {
    out.margem = [{ t: 'tabela', cols: [{ rot: 'Categoria' }, { rot: 'Venda 12 meses', n: true }, { rot: 'Venda com custo', n: true }, { rot: 'Margem bruta', n: true }, { rot: 'Estoque médio a custo', n: true }, { rot: 'Retorno do estoque', n: true }],
      linhas: linhasM.map((l) => [{ tipo: 'texto', v: l.nome }, V('brl', l.vc ? l.vc.venda : null), V('pct', l.vc ? l.vc.cobertura : null), V('pct', l.mg), V('brl', l.est), V('num2', l.ret)]) },
    { t: 'texto', v: 'Referência do estudo: lojas de calçados 1,86; artigos esportivos 2,10.' },
    { t: 'texto', v: 'Margem e lucro bruto usam só a venda que tem custo registrado; a coluna "Venda com custo" diz quanto da venda entrou na conta.' }];
    let vcc = 0; let cus = 0;
    for (const l of linhasM) if (l.vc) { vcc += l.vc.vendaComCusto; cus += l.vc.custo; }
    resumo.margem = vcc ? V('pct', margemBruta(vcc, cus), { prefixo: 'margem bruta' }) : null;
  }

  // 5 Corte de itens: venda da categoria 90 dias antes e depois da decisão
  if (cortes.length) {
    out.corte = [{ t: 'tabela', cols: [{ rot: 'Modelo' }, { rot: 'Categoria' }, { rot: 'Decisão' }, { rot: '90 dias antes', n: true }, { rot: '90 dias depois', n: true }],
      linhas: cortes.map((c) => {
        let antes = null; let depois = null;
        if (c.dataDecisao && c.categoria) {
          const ini = dados.somaDias(c.dataDecisao, -90); const fim = dados.somaDias(c.dataDecisao, 90);
          const nomeC = nomes.find((n) => norm(n) === norm(c.categoria)) || c.categoria;
          const da = itensLongo.filter((it) => categoriaDe(it, categorias) === nomeC);
          antes = da.filter((it) => it.dia >= ini && it.dia < c.dataDecisao).reduce((s, it) => s + it.valor, 0);
          depois = fim <= ctx.hoje ? da.filter((it) => it.dia > c.dataDecisao && it.dia <= fim).reduce((s, it) => s + it.valor, 0) : null;
        }
        return [{ tipo: 'texto', v: c.modelo }, V('texto', c.categoria), V('data', c.dataDecisao), V('brl', antes), V('brl', depois)];
      }) },
    { t: 'texto', v: '"90 dias depois" só aparece quando os 90 dias já passaram.' }];
    resumo.corte = V('int', cortes.length, { sufixo: cortes.length === 1 ? 'corte registrado' : 'cortes registrados' });
  }

  // 6 Venda casada
  const vc = vendaCasada(itensPeriodo);
  if (vc.calcado) {
    out['venda-casada'] = [{ t: 'kv', linhas: [{ rot: 'Vendas de calçado com meia ou acessório', v: V('pct', vc.pct), nota: vc.casadas + ' de ' + vc.calcado + ' vendas de calçado' }] }];
    resumo['venda-casada'] = V('pct', vc.pct);
  }

  return { itens: out, resumo };
}

async function carregar(db, lojaId, ctx, registros) {
  const de12 = dados.somaDias(ctx.hoje, -364);
  const cortes = (registros && registros.GestaoCorteItem) || [];
  const datas = cortes.filter((c) => c.dataDecisao).map((c) => dados.somaDias(c.dataDecisao, -90));
  const deLongo = datas.reduce((m, d) => (d < m ? d : m), de12);
  const [itensPeriodo, itensLongo, estoque] = await Promise.all([
    dados.itensVendidos(db, lojaId, ctx.de, ctx.ate),
    dados.itensVendidos(db, lojaId, deLongo, ctx.hoje),
    dados.estoque(db, lojaId),
  ]);
  return { itensPeriodo, itensLongo, itens12: itensLongo.filter((i) => i.dia >= de12), estoque };
}

module.exports = {
  slug: 'mix-por-categoria', titulo: 'Mix por categoria',
  definicao: 'Cada categoria com um papel claro, e o espaço e o dinheiro em estoque onde está o lucro.',
  itens, tabelas, carregar, calcular,
  contas: { norm, categoriaDe, margemBruta, retornoEstoque, espacoVenda, vendaCasada, estoqueMedio, vendaCusto12, SEM },
};
