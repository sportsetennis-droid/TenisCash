// Mecanismo 12 — Gestão de estoque (seção 16).
'use strict';

const { has, pct, div, V } = require('../base/num');
const dados = require('../base/dados');
const tabelas = require('../base/tabelas');
const { ESTOQUE_MENSAL, TRANSFERENCIA, estoqueMedioCusto } = require('./compartilhadas');

const DIA = dados.DIA;
const EIGHTX = 'https://eightx.co/blog/footwear-brand-inventory-planning';

const itens = [
  {
    id: 'acuracia', nome: 'Acurácia',
    oQueE: 'o estoque do sistema bate com o estoque contado na loja.',
    estudo: [
      { frase: 'Em quase 370 mil registros de 37 lojas, 65% das quantidades no sistema estavam erradas.', fonte: 'https://ideas.repec.org/a/inm/ormnsc/v54y2008i4p627-641.html' },
      { frase: 'A contagem periódica é um dos fatores que reduzem o erro.', fonte: 'https://pubsonline.informs.org/doi/fpi/10.1287/mnsc.1070.0789' },
    ],
    dadoDaLoja: 'Contagem rotativa: data, modelo, número, quantidade no sistema, quantidade contada, causa da diferença.',
  },
  {
    id: 'deposito', nome: 'Organização do depósito',
    oQueE: 'o vendedor acha o par em segundos.',
    estudo: [{ frase: 'Produto guardado no lugar errado impediu 1 em cada 6 consumidores que pediram ajuda de achar um item que estava na loja; esses problemas tiram mais de 10% do lucro.', fonte: 'https://cmr.berkeley.edu/2001/05/43-3-execution-the-missing-link-in-retail-operations/' }],
    dadoDaLoja: 'Checklist do depósito (organizado por categoria, modelo e número; sim ou não), com foto e data.',
  },
  {
    id: 'giro', nome: 'Giro e cobertura',
    oQueE: 'quantas vezes o estoque se renova no ano e quantas semanas ele dura.',
    estudo: [
      { frase: 'Em calçados, girar de 4 a 5 vezes no ano é normal; acima de 6, a operação está enxuta.', fonte: EIGHTX },
      { frase: 'Cobertura = pares em estoque ÷ média semanal de pares vendidos.', fonte: 'https://www.spscommerce.com/community/articles/key-metrics-to-track-in-fashion-apparel-and-footwear' },
    ],
    dadoDaLoja: 'Custo da venda dos últimos 12 meses (das vendas do TenisCash) e estoque médio a custo (lançamento do fim de cada mês); pares em estoque e pares vendidos por semana (do TenisCash).',
  },
  {
    id: 'idade', nome: 'Idade do estoque',
    oQueE: 'há quanto tempo cada par está na loja.',
    estudo: [{ frase: 'No varejo de calçados, 90% das vendas vêm de estoque com menos de 10 semanas; para girar 3 vezes no ano, o par fica em média 17,3 semanas.', fonte: 'https://maxretail.com/retailer-resources/shoe-retailing-today-ritchie-article-april26/' }],
    dadoDaLoja: 'O TenisCash não guarda a data de entrada de cada lote na loja: os pares por faixa de idade são lançados no fim do mês, no item Giro e cobertura.',
  },
  {
    id: 'remanejamento', nome: 'Remanejamento entre lojas',
    oQueE: 'levar o modelo parado numa loja para a loja onde ele vende.',
    estudo: [{ frase: 'Segundo a Increff, empresa de software, transferir na 3ª semana protege a venda a preço cheio; na 8ª, só move o que já vai para remarcação.', fonte: 'https://www.increff.com/blog/inter-store-transfers-optimize-inventory-sales' }],
    dadoDaLoja: 'Transferências recebidas pelo PDV (sozinhas) e as registradas no Omnicanal, com a semana de vida do modelo.',
  },
  {
    id: 'parados', nome: 'Modelos parados',
    oQueE: 'modelos sem nenhuma venda recente.',
    estudo: [{ nota: 'O estudo não traz um número de referência para esta conta. A medida é da própria loja.' }],
    dadoDaLoja: 'Estoque e vendas por modelo, do TenisCash.',
  },
];

const CAUSAS = [['venda_sem_baixa', 'Venda sem baixa'], ['troca', 'Troca'], ['furto', 'Furto'], ['erro_recebimento', 'Erro de recebimento'], ['outra', 'Outra']];

const tabelasSpec = [
  {
    nome: 'GestaoContagemEstoque', titulo: 'Contagem rotativa', item: 'acuracia', ordem: '"data" DESC, "createdAt" DESC',
    campos: [
      { k: 'data', t: 'date', rot: 'Data', obrig: true },
      { k: 'modelo', t: 'text', rot: 'Modelo' },
      { k: 'numero', t: 'text', rot: 'Número' },
      { k: 'qtdSistema', t: 'int', rot: 'Quantidade no sistema', obrig: true, min: 0 },
      { k: 'qtdContada', t: 'int', rot: 'Quantidade contada', obrig: true, min: 0 },
      { k: 'causa', t: 'enum', rot: 'Causa da diferença', ops: CAUSAS },
    ],
  },
  {
    nome: 'GestaoChecklistDeposito', titulo: 'Checklist do depósito', item: 'deposito', ordem: '"data" DESC, "createdAt" DESC',
    campos: [
      { k: 'data', t: 'date', rot: 'Data', obrig: true },
      { k: 'organizado', t: 'bool', rot: 'Organizado por categoria, modelo e número', obrig: true },
      { k: 'itensNaoConformes', t: 'longtext', rot: 'Itens não conformes' },
      { k: 'foto', t: 'foto', rot: 'Foto' },
    ],
  },
  ESTOQUE_MENSAL,
];

// ---------------------------------------------------------------- contas puras (testadas)
function acuracia(contagens) {
  if (!contagens.length) return null;
  return pct(contagens.filter((c) => c.qtdContada === c.qtdSistema).length, contagens.length);
}
const giro = (custoVenda12, estoqueMedio) => div(custoVenda12, estoqueMedio);
const cobertura = (paresEstoque, mediaSemanal) => div(paresEstoque, mediaSemanal);
const diasDeEstoque = (g) => div(365, g);
function idade(reg) {
  if (!reg || !has(reg.paresAte10) || !has(reg.pares11a26) || !has(reg.paresMais26)) return null;
  const total = reg.paresAte10 + reg.pares11a26 + reg.paresMais26;
  return { total, ate10: reg.paresAte10, de11a26: reg.pares11a26, mais26: reg.paresMais26, pctMais26: pct(reg.paresMais26, total) };
}
const parados = (semVenda, modelos) => pct(semVenda, modelos);
const taxaTransferencia = (venderam, transferidos) => pct(venderam, transferidos);

function mesDe(dia) { return dia.slice(0, 7); }

function calcular(raw, ctx) {
  const { registros = {}, custo12 = null, estoque = [], pares8 = null, vendidos30 = [], outras30 = [], transferenciasPdv = [], lojasNome = {} } = raw;
  const out = {}; const resumo = {};

  // 1 Acurácia
  const cont = (registros.GestaoContagemEstoque || []).filter((c) => c.data >= ctx.de && c.data <= ctx.ate);
  const ac = acuracia(cont);
  if (ac != null) {
    const dif = {};
    for (const c of cont) if (c.qtdContada !== c.qtdSistema) { const k = c.causa || 'sem_causa'; dif[k] = (dif[k] || 0) + 1; }
    out.acuracia = [{ t: 'kv', linhas: [
      { rot: 'Acurácia', v: V('pct', ac) },
      { rot: 'Itens contados no período', v: V('int', cont.length) },
      { rot: 'Itens com diferença', v: V('int', cont.filter((c) => c.qtdContada !== c.qtdSistema).length) },
    ] }];
    const linhas = Object.keys(dif).map((k) => { const o = CAUSAS.find((x) => x[0] === k); return [V('texto', o ? o[1] : 'Causa não informada'), V('int', dif[k])]; });
    if (linhas.length) out.acuracia.push({ t: 'tabela', titulo: 'Diferenças por causa', cols: [{ rot: 'Causa' }, { rot: 'Itens', n: true }], linhas });
    resumo.acuracia = V('pct', ac);
  }

  // 2 Organização do depósito
  const chk = registros.GestaoChecklistDeposito || [];
  if (chk.length) {
    const u = chk[0];
    out.deposito = [{ t: 'kv', linhas: [
      { rot: 'Último checklist', v: V('data', u.data) },
      { rot: 'Organizado', v: V('texto', u.organizado ? 'Sim' : 'Não') },
    ] }];
    if (u.itensNaoConformes) out.deposito.push({ t: 'texto', v: 'Itens não conformes: ' + u.itensNaoConformes });
    resumo.deposito = V('texto', u.organizado ? 'Organizado' : 'Não organizado', { sufixo: 'em ' + u.data.split('-').reverse().join('/') });
  }

  // 3 Giro e cobertura
  const mesAtual = mesDe(ctx.hoje);
  const estMedio = estoqueMedioCusto(registros.GestaoEstoqueMensal || [], mesAtual);
  const cv = custo12 && has(custo12.custo) ? custo12.custo : null;
  const g = giro(cv, estMedio);
  const paresEstoque = estoque.length ? estoque.reduce((s, e) => s + e.qtd, 0) : null;
  const mediaSem = has(pares8) && pares8 > 0 ? pares8 / 8 : null;
  const cob = cobertura(paresEstoque, mediaSem);
  if (g != null || cob != null || cv != null || estMedio != null) {
    out.giro = [{ t: 'kv', linhas: [
      { rot: 'Giro (12 meses)', v: V('num1', g) },
      { rot: 'Custo da venda dos últimos 12 meses', v: V('brl', cv), nota: custo12 && custo12.cobertura != null && custo12.cobertura < 100 ? 'Custo conhecido em ' + String(Math.round(custo12.cobertura * 10) / 10).replace('.', ',') + '% da venda; o resto ficou fora da conta.' : null },
      { rot: 'Estoque médio a custo', v: V('brl', estMedio) },
      { rot: 'Cobertura', v: V('semanas', cob) },
      { rot: 'Pares em estoque', v: V('int', paresEstoque) },
      { rot: 'Média semanal de pares vendidos (8 semanas)', v: V('num1', mediaSem) },
    ] }, { t: 'texto', v: 'Referência do estudo: 4 a 5 vezes é normal; acima de 6, enxuto.' }];
    resumo.giro = g != null ? V('num1', g, { sufixo: 'vezes no ano' }) : (cob != null ? V('semanas', cob, { prefixo: 'cobertura' }) : null);
  }

  // 4 Idade do estoque (último mês lançado com as três faixas)
  const regIdade = (registros.GestaoEstoqueMensal || []).find((r) => idade(r));
  const id = idade(regIdade);
  if (id) {
    out.idade = [{ t: 'tabela', titulo: 'Fim de ' + regIdade.mes.split('-').reverse().join('/'), cols: [{ rot: 'Faixa' }, { rot: 'Pares', n: true }, { rot: '% dos pares', n: true }], linhas: [
      [V('texto', 'Até 10 semanas'), V('int', id.ate10), V('pct', pct(id.ate10, id.total))],
      [V('texto', 'De 11 a 26 semanas'), V('int', id.de11a26), V('pct', pct(id.de11a26, id.total))],
      [V('texto', 'Mais de 26 semanas'), V('int', id.mais26), V('pct', id.pctMais26)],
    ] }];
    resumo.idade = V('pct', id.pctMais26, { sufixo: 'dos pares com mais de 26 semanas' });
  }

  // modelos em estoque nesta loja
  const modelos = new Map();
  for (const e of estoque) {
    const m = modelos.get(e.productId) || { productId: e.productId, produto: e.produto, marca: e.marca, pares: 0 };
    m.pares += e.qtd; modelos.set(e.productId, m);
  }
  const vendeuAqui = new Set(vendidos30);
  const outras = new Map(outras30.map((o) => [o.productId, o]));
  const semVenda = [...modelos.values()].filter((m) => !vendeuAqui.has(m.productId));

  // 5 Remanejamento
  const manuais = (registros.GestaoTransferencia || []).filter((r) => r.data >= ctx.de && r.data <= ctx.ate && r.virouVenda != null);
  const transf = transferenciasPdv.length + manuais.length;
  const venderam = transferenciasPdv.filter((x) => x.vendeu).length + manuais.filter((x) => x.virouVenda).length;
  const candidatos = semVenda.filter((m) => outras.has(m.productId));
  if (modelos.size || transf) {
    const taxa = transf ? taxaTransferencia(venderam, transf) : null;
    out.remanejamento = [{ t: 'kv', linhas: [
      { rot: 'Transferidos que venderam em 30 dias', v: V('pct', taxa), nota: transf ? venderam + ' de ' + transf + ' itens transferidos no período (os recebidos há menos de 30 dias ainda podem vender)' : null },
      { rot: 'Modelos parados aqui e vendendo em outra loja', v: V('int', modelos.size ? candidatos.length : null) },
    ] }];
    if (candidatos.length) {
      out.remanejamento.push({ t: 'tabela', titulo: 'Parados aqui (30 dias sem venda), vendendo em outra loja', cols: [{ rot: 'Modelo' }, { rot: 'Marca' }, { rot: 'Pares aqui', n: true }, { rot: 'Vendeu em' }, { rot: 'Pares vendidos lá', n: true }],
        linhas: candidatos.sort((a, b) => b.pares - a.pares).slice(0, 100).map((m) => { const o = outras.get(m.productId); return [V('texto', m.produto), V('texto', m.marca), V('int', m.pares), V('texto', (o.lojas || []).map((l) => lojasNome[l] || l).join(', ')), V('int', o.pares)]; }) });
    }
    resumo.remanejamento = taxa != null ? V('pct', taxa, { prefixo: 'transferidos que venderam' }) : (modelos.size ? V('int', candidatos.length, { sufixo: 'modelos para remanejar' }) : null);
  }

  // 6 Modelos parados
  if (modelos.size) {
    const p = parados(semVenda.length, modelos.size);
    out.parados = [{ t: 'kv', linhas: [
      { rot: 'Modelos sem venda em 30 dias', v: V('pct', p), nota: semVenda.length + ' de ' + modelos.size + ' modelos em estoque' },
    ] }];
    if (semVenda.length) out.parados.push({ t: 'tabela', titulo: 'Modelos sem venda em 30 dias', cols: [{ rot: 'Modelo' }, { rot: 'Marca' }, { rot: 'Pares', n: true }],
      linhas: semVenda.sort((a, b) => b.pares - a.pares).slice(0, 200).map((m) => [V('texto', m.produto), V('texto', m.marca), V('int', m.pares)]) });
    resumo.parados = V('pct', p);
  }

  return { itens: out, resumo };
}

// custo da venda dos últimos 12 meses até "ate" (só itens com custo gravado na venda) e a cobertura em valor
async function custoVenda12(db, lojaId, ate) {
  const de = dados.somaDias(ate, -364);
  const r = await db.$queryRawUnsafe(
    `SELECT SUM(i."unitCost" * i.quantity) FILTER (WHERE i."unitCost" IS NOT NULL) custo,
       SUM(i."totalPrice") FILTER (WHERE i."unitCost" IS NOT NULL) "valorComCusto", SUM(i."totalPrice") valor
     FROM "SaleItem" i JOIN "Sale" s ON s.id = i."saleId"
     WHERE s."status" = 'completed' AND s."storeId" = $1 AND ${DIA('s."createdAt"')} BETWEEN $2::date AND $3::date`, lojaId, de, ate).catch(() => []);
  const x = r[0];
  if (!x || x.custo == null) return null;
  return { custo: Math.round(Number(x.custo) * 100) / 100, cobertura: Number(x.valor) ? (Number(x.valorComCusto) / Number(x.valor)) * 100 : null };
}

async function carregar(db, lojaId, ctx, registros) {
  const hoje = ctx.hoje;
  const d30 = dados.somaDias(hoje, -29);
  const q = (sql, ...p) => db.$queryRawUnsafe(sql, ...p).catch(() => []);
  const [custo12, estoque, pares8r, vend30, outras30, transfPdv, lojas, transfManual] = await Promise.all([
    custoVenda12(db, lojaId, hoje),
    dados.estoque(db, lojaId),
    q(`SELECT SUM(i.quantity)::int pares FROM "SaleItem" i JOIN "Sale" s ON s.id = i."saleId"
       WHERE s."status" = 'completed' AND s."storeId" = $1 AND ${DIA('s."createdAt"')} BETWEEN $2::date AND $3::date`, lojaId, dados.somaDias(hoje, -55), hoje),
    q(`SELECT DISTINCT i."productId" FROM "SaleItem" i JOIN "Sale" s ON s.id = i."saleId"
       WHERE s."status" = 'completed' AND s."storeId" = $1 AND i."productId" IS NOT NULL AND ${DIA('s."createdAt"')} BETWEEN $2::date AND $3::date`, lojaId, d30, hoje),
    q(`SELECT i."productId", array_agg(DISTINCT s."storeId") lojas, SUM(i.quantity)::int pares FROM "SaleItem" i JOIN "Sale" s ON s.id = i."saleId"
       WHERE s."status" = 'completed' AND s."storeId" <> $1 AND i."productId" IS NOT NULL AND ${DIA('s."createdAt"')} BETWEEN $2::date AND $3::date GROUP BY 1`, lojaId, d30, hoje),
    q(`SELECT ti.id, EXISTS (SELECT 1 FROM "SaleItem" si JOIN "Sale" s ON s.id = si."saleId"
         WHERE si."productSizeId" = ti."productSizeId" AND s."storeId" = t."toStoreId" AND s."status" = 'completed'
           AND s."createdAt" >= t."receivedAt" AND s."createdAt" < t."receivedAt" + INTERVAL '30 days') vendeu
       FROM "StockTransferItem" ti JOIN "StockTransfer" t ON t.id = ti."transferId"
       WHERE t."toStoreId" = $1 AND t."status" = 'received' AND t."receivedAt" IS NOT NULL AND ${DIA('t."receivedAt"')} BETWEEN $2::date AND $3::date`, lojaId, ctx.de, ctx.ate),
    q(`SELECT id, name FROM "Store"`),
    tabelas.listar(db, TRANSFERENCIA, lojaId).catch(() => []),
  ]);
  registros.GestaoTransferencia = transfManual;
  const lojasNome = {};
  for (const l of lojas) lojasNome[l.id] = l.name;
  return {
    custo12, estoque,
    pares8: pares8r[0] && pares8r[0].pares != null ? Number(pares8r[0].pares) : null,
    vendidos30: vend30.map((r) => r.productId),
    outras30: outras30.map((r) => ({ productId: r.productId, lojas: r.lojas || [], pares: Number(r.pares) || 0 })),
    transferenciasPdv: transfPdv.map((r) => ({ id: r.id, vendeu: !!r.vendeu })),
    lojasNome,
  };
}

module.exports = {
  slug: 'gestao-de-estoque', titulo: 'Gestão de estoque',
  definicao: 'O estoque do sistema batendo com o da loja, na loja que vende, girando, e o que envelhece saindo antes de virar prejuízo.',
  itens, tabelas: tabelasSpec, carregar, calcular,
  contas: { acuracia, giro, cobertura, diasDeEstoque, idade, parados, taxaTransferencia, custoVenda12 },
};
