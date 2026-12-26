// Mecanismo 14 — Marcas e fornecedores (seção 16).
'use strict';

const { has, pct, div, V } = require('../base/num');
const dados = require('../base/dados');
const tabelas = require('../base/tabelas');
const premissaCalc = require('../../premissaCalc');
const { PEDIDO, TROCA, CATEGORIA_MENSAL, ESTOQUE_MENSAL, estoqueMedioCusto } = require('./compartilhadas');

let m12 = null;
try { m12 = require('./m12-gestao-de-estoque'); } catch (_) { m12 = null; }

const SPS_OTIF = 'https://www.spscommerce.com/community/articles/your-first-vendor-scorecard-reading-fill-rate-otif-and-chargeback-metrics';

const itens = [
  {
    id: 'ficha', nome: 'Ficha do fornecedor',
    oQueE: 'as condições combinadas com cada fornecedor.',
    estudo: [{ nota: 'O estudo não traz um número de referência para esta parte. É o registro das condições.' }],
    dadoDaLoja: 'Prazo de pagamento, pedido mínimo, grade fechada ou aberta, troca de defeito, devolução de encalhe, verba de vitrine e marketing, prazo de entrega, contato. Empresa compradora: Meta Esportes. A ficha vale para a rede toda.',
  },
  {
    id: 'boletim', nome: 'Boletim do fornecedor',
    oQueE: 'a nota de cada fornecedor no trimestre.',
    estudo: [
      { frase: 'O boletim do fornecedor costuma medir entrega no prazo, pedido completo, defeito, nota fiscal correta e devolução.', fonte: 'https://www.spscommerce.com/community/articles/how-to-build-an-effective-supplier-scorecard' },
      { frase: 'Exemplo de pesos: prazo 20%, pedido completo 15%, defeito 15%, custo 15%, nota 10%, comunicação 10%, solução de problema 10%, alinhamento 5%.', fonte: 'https://www.spscommerce.com/?p=766329' },
    ],
    dadoDaLoja: 'Nota de 0 a 100 em cada critério, por trimestre. Prazo, pedido completo e defeito vêm calculados dos pedidos e das trocas quando a nota não é lançada (defeito: 100 menos o % de pares trocados por defeito). Os pesos ficam na linha "__pesos__" e podem ser mudados.',
  },
  {
    id: 'prazo-completo', nome: 'No prazo e completo',
    oQueE: 'o pedido chegou na data e com todos os pares.',
    estudo: [
      { frase: 'No prazo e completo é a multiplicação dos dois: 90% no prazo e 95% completo dão 85,5%.', fonte: SPS_OTIF },
      { frase: 'Acima de 95% é o melhor nível.', fonte: 'https://www.spscommerce.com/resources/guide-to-retail-supply-chain-metrics/' },
    ],
    dadoDaLoja: 'Pedidos lançados no Planejamento de compra.',
  },
  {
    id: 'resultado-marca', nome: 'Resultado por marca',
    oQueE: 'quanto cada marca vende, deixa de margem e rende sobre o estoque.',
    estudo: [{ frase: 'Mesma conta do mecanismo 7 (retorno do estoque = lucro bruto ÷ estoque médio a custo).', fonte: 'https://www.shopify.com/retail/gmroi' }],
    dadoDaLoja: 'Venda e custo dos últimos 12 meses por marca (das vendas do TenisCash, com correção no lançamento mensal do Mix por categoria); estoque médio a custo por marca (lançamento mensal, tipo marca); pares trocados por defeito (trocas).',
  },
  {
    id: 'ciclo-caixa', nome: 'Ciclo de caixa',
    oQueE: 'quantos dias o dinheiro fica preso entre pagar o fornecedor e receber do cliente.',
    estudo: [
      { frase: 'Ciclo de caixa = dias de estoque + dias para receber − dias para pagar o fornecedor.', fonte: 'https://tray.com.br/escola/ciclo-de-caixa/' },
      { frase: 'Venda parcelada sem juros chega fatiada para o lojista e aumenta os dias para receber.', fonte: 'https://bpmoney.com.br/?p=435967' },
    ],
    dadoDaLoja: 'Dias de estoque (365 ÷ giro, da Gestão de estoque); dias para receber pelo prazo de cada forma de pagamento da Premissa, pesado pela venda; prazo de pagamento de cada pedido (ou da ficha do fornecedor).',
  },
  {
    id: 'peso-marca', nome: 'Peso da marca',
    oQueE: 'quanto cada marca representa da venda.',
    estudo: [{ nota: 'O estudo não traz um número de referência para esta conta. A medida é da própria loja.' }],
    dadoDaLoja: 'Venda por marca no período, do TenisCash.',
  },
];

const PESOS_NOME = '__pesos__';
const PESOS_PADRAO = { prazo: 20, completo: 15, defeito: 15, custo: 15, notaFiscal: 10, comunicacao: 10, solucao: 10, alinhamento: 5 };
const CRITERIOS = [['prazo', 'Prazo'], ['completo', 'Pedido completo'], ['defeito', 'Defeito'], ['custo', 'Custo'], ['notaFiscal', 'Nota fiscal'], ['comunicacao', 'Comunicação'], ['solucao', 'Solução de problema'], ['alinhamento', 'Alinhamento']];
const FICHA_CAMPOS = ['prazoPagamentoDias', 'pedidoMinimo', 'grade', 'trocaDefeito', 'devolucaoEncalhe', 'verbaVitrineMarketing', 'prazoEntregaDias', 'contato'];

const FORNECEDOR = {
  nome: 'GestaoFornecedor', titulo: 'Ficha do fornecedor', item: 'ficha', rede: true, unico: ['nome'], ordem: '"nome"',
  campos: [
    { k: 'nome', t: 'text', rot: 'Fornecedor', obrig: true },
    { k: 'prazoPagamentoDias', t: 'int', rot: 'Prazo de pagamento (dias)', min: 0, max: 720 },
    { k: 'pedidoMinimo', t: 'brl', rot: 'Pedido mínimo', min: 0 },
    { k: 'grade', t: 'enum', rot: 'Grade', ops: [['fechada', 'Fechada'], ['aberta', 'Aberta']] },
    { k: 'trocaDefeito', t: 'text', rot: 'Troca de defeito' },
    { k: 'devolucaoEncalhe', t: 'text', rot: 'Devolução de encalhe' },
    { k: 'verbaVitrineMarketing', t: 'text', rot: 'Verba de vitrine e marketing' },
    { k: 'prazoEntregaDias', t: 'int', rot: 'Prazo de entrega (dias)', min: 0, max: 720 },
    { k: 'contato', t: 'text', rot: 'Contato' },
  ],
};
const BOLETIM = {
  nome: 'GestaoBoletimFornecedor', titulo: 'Boletim do fornecedor', item: 'boletim', rede: true, unico: ['fornecedor', 'trimestre'], ordem: '"trimestre" DESC, "fornecedor"',
  ajuda: 'Trimestre no formato AAAA-T1 a AAAA-T4. Para mudar os pesos, lance o fornecedor "__pesos__" com o trimestre "pesos" e o peso de cada critério.',
  campos: [
    { k: 'fornecedor', t: 'text', rot: 'Fornecedor', obrig: true },
    { k: 'trimestre', t: 'text', rot: 'Trimestre (AAAA-T1)', obrig: true },
  ].concat(CRITERIOS.map(([k, rot]) => ({ k, t: 'int', rot, min: 0, max: 100 }))),
  validar(row) {
    if (row.fornecedor === PESOS_NOME) return row.trimestre === 'pesos' ? null : 'Na linha de pesos o trimestre é "pesos".';
    return /^\d{4}-T[1-4]$/.test(String(row.trimestre || '')) ? null : 'Trimestre no formato AAAA-T1 a AAAA-T4.';
  },
};

// ---------------------------------------------------------------- contas puras (testadas)
const sem = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

function otif(noPrazoPct, completoPct) {
  if (!has(noPrazoPct) || !has(completoPct)) return null;
  const v = (noPrazoPct * completoPct) / 100;
  return { v, cor: v >= 95 ? 'verde' : 'amarelo' };
}
const completo = (recebidos, pedidos) => pct(recebidos, pedidos);
function prazoMedioPonderado(lista) { // [{valor, dias}]
  const ok = lista.filter((x) => has(x.valor) && x.valor > 0 && has(x.dias));
  const tot = ok.reduce((s, x) => s + x.valor, 0);
  return tot ? ok.reduce((s, x) => s + x.valor * x.dias, 0) / tot : null;
}
function cicloCaixa(diasEstoque, diasReceber, diasPagar) {
  if (![diasEstoque, diasReceber, diasPagar].every(has)) return null;
  return diasEstoque + diasReceber - diasPagar;
}
const pesoMarca = (vendaMarca, vendaTotal) => pct(vendaMarca, vendaTotal);
function notaBoletim(notas, pesos) {
  const p = Object.assign({}, PESOS_PADRAO, pesos || {});
  const soma = CRITERIOS.reduce((s, [k]) => s + (Number(p[k]) || 0), 0);
  if (!soma) return null;
  if (CRITERIOS.some(([k]) => (Number(p[k]) || 0) > 0 && !has(notas[k]))) return null;
  return CRITERIOS.reduce((s, [k]) => s + (has(notas[k]) ? notas[k] * (Number(p[k]) || 0) : 0), 0) / soma;
}
const fichaCompleta = (f) => FICHA_CAMPOS.every((k) => has(f[k]) && String(f[k]).trim() !== '');
function noPrazo(pedidos, hoje) {
  const devidos = pedidos.filter((p) => p.dataPrevista && p.dataPrevista <= hoje);
  if (!devidos.length) return null;
  return pct(devidos.filter((p) => p.dataChegada && p.dataChegada <= p.dataPrevista).length, devidos.length);
}
function completoDe(pedidos) {
  const ch = pedidos.filter((p) => p.dataChegada && has(p.paresRecebidos) && has(p.paresPedidos));
  if (!ch.length) return null;
  return completo(ch.reduce((s, p) => s + p.paresRecebidos, 0), ch.reduce((s, p) => s + p.paresPedidos, 0));
}
function trimestreDe(dia) { const m = Number(dia.slice(5, 7)); return dia.slice(0, 4) + '-T' + Math.ceil(m / 3); }
function limitesTrimestre(tri) {
  const ano = tri.slice(0, 4); const t = Number(tri.slice(6));
  const mi = String((t - 1) * 3 + 1).padStart(2, '0'); const mf = (t - 1) * 3 + 3;
  const ult = new Date(Date.UTC(Number(ano), mf, 0)).getUTCDate();
  return [ano + '-' + mi + '-01', ano + '-' + String(mf).padStart(2, '0') + '-' + String(ult).padStart(2, '0')];
}

function calcular(raw, ctx) {
  const { registros = {}, pedidos = [], trocas = [], catMensal = [], itens12 = [], estoqueMensal = [], custo12 = null, prazoRec = null } = raw;
  const fichas = registros.GestaoFornecedor || [];
  const boletins = registros.GestaoBoletimFornecedor || [];
  const out = {}; const resumo = {};
  const d365 = dados.somaDias(ctx.hoje, -364);

  // 1 Ficha
  const ativos = new Map();
  for (const f of fichas) ativos.set(sem(f.nome), f.nome);
  for (const p of pedidos) if (p.fornecedor && (p.dataPrevista || '') >= d365) ativos.set(sem(p.fornecedor), ativos.get(sem(p.fornecedor)) || p.fornecedor);
  if (ativos.size) {
    const fichaPor = new Map(fichas.map((f) => [sem(f.nome), f]));
    const linhas = [...ativos.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([k, nome]) => {
      const f = fichaPor.get(k);
      const falta = f ? FICHA_CAMPOS.filter((c) => !has(f[c]) || String(f[c]).trim() === '') : null;
      return [V('texto', nome), V('texto', !f ? 'sem ficha' : falta.length ? 'falta: ' + falta.map((c) => FORNECEDOR.campos.find((x) => x.k === c).rot).join(', ') : 'completa')];
    });
    const completas = fichas.filter(fichaCompleta).length;
    const v = pct(completas, ativos.size);
    out.ficha = [{ t: 'kv', linhas: [{ rot: 'Fornecedores com ficha completa', v: V('pct', v), nota: completas + ' de ' + ativos.size + ' fornecedores ativos (com ficha ou com pedido nos últimos 12 meses)' }] },
      { t: 'tabela', cols: [{ rot: 'Fornecedor' }, { rot: 'Ficha' }], linhas }];
    resumo.ficha = V('pct', v);
  }

  // vendas por marca (para defeito)
  const paresMarca = (marca, de, ate) => itens12.filter((i) => i.dia >= de && i.dia <= ate && sem(i.marca) === sem(marca)).reduce((s, i) => s + i.qtd, 0);
  const defeitoMarca = (marca, de, ate) => trocas.filter((t) => t.motivo === 'defeito' && t.data >= de && t.data <= ate && sem(t.marca) === sem(marca)).length;

  // 2 Boletim
  const pesosRow = boletins.find((b) => b.fornecedor === PESOS_NOME);
  const pesos = {};
  for (const [k] of CRITERIOS) pesos[k] = pesosRow && has(pesosRow[k]) ? pesosRow[k] : PESOS_PADRAO[k];
  const notasReais = boletins.filter((b) => b.fornecedor !== PESOS_NOME);
  if (notasReais.length) {
    const linhas = notasReais.map((b) => {
      const [de, ate] = limitesTrimestre(b.trimestre);
      const ped = pedidos.filter((p) => sem(p.fornecedor) === sem(b.fornecedor) && p.dataPrevista >= de && p.dataPrevista <= ate);
      const notas = Object.assign({}, b); const sugerido = [];
      if (!has(notas.prazo)) { const x = noPrazo(ped, ctx.hoje); if (x != null) { notas.prazo = x; sugerido.push('prazo'); } }
      if (!has(notas.completo)) { const x = completoDe(ped); if (x != null) { notas.completo = Math.min(100, x); sugerido.push('completo'); } }
      if (!has(notas.defeito)) {
        const marcas = [...new Set(ped.map((p) => p.marca).filter(Boolean))];
        const vend = marcas.reduce((s, m) => s + paresMarca(m, de, ate), 0);
        if (marcas.length && vend) { notas.defeito = Math.max(0, 100 - pct(marcas.reduce((s, m) => s + defeitoMarca(m, de, ate), 0), vend)); sugerido.push('defeito'); }
      }
      return { b, nota: notaBoletim(notas, pesos), sugerido };
    });
    out.boletim = [{ t: 'tabela', cols: [{ rot: 'Fornecedor' }, { rot: 'Trimestre' }, { rot: 'Nota', n: true }, { rot: 'Calculado dos pedidos e trocas' }],
      linhas: linhas.map((x) => [V('texto', x.b.fornecedor), V('texto', x.b.trimestre), V('pontos', x.nota), V('texto', x.sugerido.length ? x.sugerido.join(', ') : '—')]) },
    { t: 'texto', v: 'Pesos: ' + CRITERIOS.map(([k, rot]) => rot + ' ' + pesos[k] + '%').join(', ') + '.' }];
    const triAtual = trimestreDe(ctx.hoje);
    const doTri = linhas.filter((x) => x.nota != null && x.b.trimestre === triAtual);
    const base = doTri.length ? doTri : linhas.filter((x) => x.nota != null && x.b.trimestre === (linhas.find((y) => y.nota != null) || {}).b?.trimestre);
    if (base.length) resumo.boletim = V('pontos', base.reduce((s, x) => s + x.nota, 0) / base.length, { prefixo: 'média ' + base[0].b.trimestre });
  }

  // 3 No prazo e completo
  const pedPer = pedidos.filter((p) => p.dataPrevista >= ctx.de && p.dataPrevista <= ctx.ate);
  if (pedPer.length) {
    const np = noPrazo(pedPer, ctx.hoje); const cp = completoDe(pedPer); const o = otif(np, cp);
    out['prazo-completo'] = [{ t: 'kv', linhas: [
      { rot: 'No prazo', v: V('pct', np) },
      { rot: 'Completo', v: V('pct', cp) },
      { rot: 'No prazo e completo', v: V('pct', o ? o.v : null, o ? { cor: o.cor, rotuloCor: o.cor === 'verde' ? 'melhor nível' : null } : null) },
    ] }];
    const porForn = new Map();
    for (const p of pedPer) { const k = p.fornecedor || 'sem fornecedor'; porForn.set(k, (porForn.get(k) || []).concat(p)); }
    out['prazo-completo'].push({ t: 'tabela', titulo: 'Por fornecedor', cols: [{ rot: 'Fornecedor' }, { rot: 'No prazo', n: true }, { rot: 'Completo', n: true }, { rot: 'No prazo e completo', n: true }],
      linhas: [...porForn.entries()].map(([f, ps]) => { const a = noPrazo(ps, ctx.hoje); const b = completoDe(ps); const x = otif(a, b); return [V('texto', f), V('pct', a), V('pct', b), V('pct', x ? x.v : null, x ? { cor: x.cor } : null)]; }) });
    if (o) resumo['prazo-completo'] = V('pct', o.v, { cor: o.cor });
  }

  // 4 Resultado por marca (12 meses)
  const marcas = new Map();
  const mesDe = (d) => d.slice(0, 7);
  const manual = new Map(); // marca|mes -> {venda, custo}
  for (const c of catMensal) if (c.tipo === 'marca') manual.set(sem(c.nome) + '|' + c.mes, c);
  const autoMes = new Map();
  for (const i of itens12) {
    if (!i.marca) continue;
    const k = sem(i.marca) + '|' + mesDe(i.dia);
    const a = autoMes.get(k) || { nome: i.marca, venda: 0, custo: 0, vendaComCusto: 0, pares: 0 };
    a.venda += i.valor; a.pares += i.qtd;
    if (has(i.custo)) { a.custo += i.custo * i.qtd; a.vendaComCusto += i.valor; }
    autoMes.set(k, a);
  }
  const chaves = new Set([...autoMes.keys(), ...[...manual.keys()].filter((k) => k.split('|')[1] >= mesDe(d365))]);
  for (const k of chaves) {
    const [mk] = k.split('|');
    const a = autoMes.get(k); const mm = manual.get(k);
    const m = marcas.get(mk) || { nome: (a && a.nome) || (mm && mm.nome), venda: 0, custo: 0, vendaComCusto: 0, pares: 0 };
    const venda = mm && has(mm.venda) ? mm.venda : a ? a.venda : 0;
    m.venda += venda;
    if (mm && has(mm.custo)) { m.custo += mm.custo; m.vendaComCusto += venda; } else if (a) { m.custo += a.custo; m.vendaComCusto += a.vendaComCusto; }
    if (a) m.pares += a.pares;
    marcas.set(mk, m);
  }
  if (marcas.size) {
    const linhas = [...marcas.entries()].sort((a, b) => b[1].venda - a[1].venda).map(([mk, m]) => {
      const margem = m.vendaComCusto ? pct(m.vendaComCusto - m.custo, m.vendaComCusto) : null;
      const lucro = m.vendaComCusto ? m.vendaComCusto - m.custo : null;
      const est = catMensal.filter((c) => c.tipo === 'marca' && sem(c.nome) === mk && c.mes >= mesDe(d365) && has(c.estoqueMedioCusto));
      const estMedio = est.length ? est.reduce((s, c) => s + c.estoqueMedioCusto, 0) / est.length : null;
      const def = m.pares ? pct(defeitoMarca(m.nome, d365, ctx.hoje), m.pares) : null;
      return [V('texto', m.nome), V('brl', m.venda), V('pct', margem), V('num2', div(lucro, estMedio)), V('pct', def)];
    });
    out['resultado-marca'] = [{ t: 'tabela', titulo: 'Últimos 12 meses', cols: [{ rot: 'Marca' }, { rot: 'Venda', n: true }, { rot: 'Margem bruta', n: true }, { rot: 'Retorno do estoque', n: true }, { rot: 'Defeito', n: true }], linhas },
      { t: 'texto', v: 'Margem só sobre a venda com custo conhecido. Defeito = pares trocados por defeito ÷ pares vendidos.' }];
    const top = linhas[0];
    resumo['resultado-marca'] = top[2].v == null ? null : V('pct', top[2].v, { prefixo: 'margem ' + top[0].v });
  }

  // 5 Ciclo de caixa
  const estMedio = estoqueMedioCusto(estoqueMensal, mesDe(ctx.hoje));
  const giro = custo12 && has(custo12.custo) ? div(custo12.custo, estMedio) : null;
  const diasEstoque = giro ? div(365, giro) : null;
  const fichaPorNome = new Map(fichas.map((f) => [sem(f.nome), f]));
  const pedPag = pedidos.filter((p) => (p.dataPedido || p.dataPrevista || '') >= d365).map((p) => {
    const f = fichaPorNome.get(sem(p.fornecedor));
    return { valor: has(p.valorCusto) ? p.valorCusto : p.valorVenda, dias: has(p.prazoPagamentoDias) ? p.prazoPagamentoDias : f && has(f.prazoPagamentoDias) ? f.prazoPagamentoDias : null };
  });
  const diasPagar = prazoMedioPonderado(pedPag);
  const diasReceber = prazoRec ? prazoRec.dias : null;
  const ciclo = cicloCaixa(diasEstoque, diasReceber, diasPagar);
  if (diasEstoque != null || diasReceber != null || diasPagar != null) {
    out['ciclo-caixa'] = [{ t: 'kv', linhas: [
      { rot: 'Dias de estoque (365 ÷ giro)', v: V('dias', diasEstoque) },
      { rot: 'Dias para receber', v: V('dias', diasReceber), nota: prazoRec && prazoRec.semPrazo.length ? 'Forma de pagamento sem prazo na Premissa: ' + prazoRec.semPrazo.join(', ') : null },
      { rot: 'Prazo médio de pagamento ao fornecedor', v: V('dias', diasPagar) },
      { rot: 'Ciclo de caixa', v: V('dias', ciclo) },
    ] }];
    if (ciclo != null) resumo['ciclo-caixa'] = V('dias', ciclo, { sufixo: 'dias' });
  }

  // 6 Peso da marca (período)
  const per = itens12.filter((i) => i.dia >= ctx.de && i.dia <= ctx.ate);
  if (per.length) {
    const tot = per.reduce((s, i) => s + i.valor, 0);
    const pm = new Map();
    for (const i of per) { const k = i.marca || 'Sem marca'; pm.set(k, (pm.get(k) || 0) + i.valor); }
    const linhas = [...pm.entries()].sort((a, b) => b[1] - a[1]).map(([mk, v]) => [V('texto', mk), V('brl', v), V('pct', pesoMarca(v, tot))]);
    out['peso-marca'] = [{ t: 'tabela', cols: [{ rot: 'Marca' }, { rot: 'Venda', n: true }, { rot: 'Peso', n: true }], linhas }];
    if (tot > 0) resumo['peso-marca'] = V('pct', linhas[0][2].v, { prefixo: linhas[0][0].v });
  }

  return { itens: out, resumo };
}

// dias para receber: prazo de cada forma (Premissa) pesado pela venda dos últimos 12 meses
async function prazoReceber(db, lojaId, hoje) {
  const q = (sql, ...p) => db.$queryRawUnsafe(sql, ...p).catch(() => []);
  const [cfg, formas] = await Promise.all([
    q(`SELECT "params" FROM "PremissaConfig" WHERE "id" = 'main'`),
    q(`SELECT COALESCE(s."paymentMethod", 'sem forma') forma, SUM(s."totalAmount") valor FROM "Sale" s
       WHERE s."status" = 'completed' AND s."storeId" = $1 AND ${dados.DIA('s."createdAt"')} BETWEEN $2::date AND $3::date GROUP BY 1`, lojaId, dados.somaDias(hoje, -364), hoje),
  ]);
  const vals = formas.map((f) => ({ forma: String(f.forma), valor: Number(f.valor) || 0 })).filter((f) => f.valor > 0);
  if (!vals.length || !cfg.length) return null;
  const p = premissaCalc.mergeParams(cfg[0].params);
  const semPrazo = vals.filter((f) => p.prazoRecebimento[f.forma] == null).map((f) => f.forma);
  if (semPrazo.length) return { dias: null, semPrazo };
  return { dias: prazoMedioPonderado(vals.map((f) => ({ valor: f.valor, dias: Number(p.prazoRecebimento[f.forma]) }))), semPrazo };
}

async function carregar(db, lojaId, ctx) {
  const l = (spec) => tabelas.listar(db, spec, lojaId).catch(() => []);
  const de12 = dados.somaDias(ctx.hoje, -364);
  const inicio = de12 < ctx.de ? de12 : ctx.de;
  const [pedidos, trocas, catMensal, estoqueMensal, itens12, custo12, prazoRec] = await Promise.all([
    l(PEDIDO), l(TROCA), l(CATEGORIA_MENSAL), l(ESTOQUE_MENSAL),
    dados.itensVendidos(db, lojaId, inicio, ctx.hoje),
    m12 && m12.contas.custoVenda12 ? m12.contas.custoVenda12(db, lojaId, ctx.hoje) : null,
    prazoReceber(db, lojaId, ctx.hoje),
  ]);
  return { pedidos, trocas, catMensal, estoqueMensal, itens12, custo12, prazoRec };
}

module.exports = {
  slug: 'marcas-e-fornecedores', titulo: 'Marcas e fornecedores',
  definicao: 'Cada fornecedor entregando no prazo e completo, cada marca devolvendo margem e giro, com pagamento que cabe no caixa.',
  itens, tabelas: [FORNECEDOR, BOLETIM], carregar, calcular,
  contas: { otif, completo, prazoMedioPonderado, cicloCaixa, pesoMarca, notaBoletim, fichaCompleta, noPrazo, completoDe, trimestreDe, limitesTrimestre },
};
