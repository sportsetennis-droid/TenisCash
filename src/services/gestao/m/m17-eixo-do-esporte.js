// Seção 18 — card "Eixo do Esporte" na Gestão (depois de Resultado da loja).
// Quanto cada loja vende, gira e tem de cada eixo. Viver aparece sempre separado das três fases.
// Tudo é calculado na consulta: nada calculado é gravado.
'use strict';

const { V } = require('../base/num');
const dados = require('../base/dados');
const R = require('../../eixo/regras');
const eixoBanco = require('../../eixo/banco');

const LIGHTSPEED = 'https://www.lightspeedhq.com/uk/blog/sell-through-rate/';
const TROC = 'https://trocglobal.com/resources/definitions/what-is-sell-through-rate/';
const FAIRE = 'https://www.faire.com/blog/buying/sell-through-formula/';
const DECISAO = { nota: 'Não é estudo: é decisão do Douglas.' };
const SEM_REF = { nota: 'O estudo não traz um número de referência para esta conta. A medida é da própria loja.' };

const itens = [
  {
    id: 'venda', nome: 'Venda por eixo',
    oQueE: 'quanto a loja vende de produtos de cada eixo.',
    estudo: [SEM_REF],
    decisao: 'Medir o eixo de cada loja para decidir o que aumentar e o que diminuir na próxima coleção.',
    dadoDaLoja: 'Vendas do TenisCash. Cada peça conta uma vez só: no esporte da compra (campo "Esporte" da venda), com o eixo do produto naquele esporte; se o produto não atende o esporte da compra, ou a venda não tem esporte, conta no esporte principal do produto. Fases: participação sobre as peças das três fases. Viver: participação sobre todas as peças vendidas. Filtro por esporte no topo da página.',
  },
  {
    id: 'giro', nome: 'Giro por eixo',
    oQueE: 'quanto a loja vendeu de cada eixo em relação ao que tinha daquele eixo (sell-through).',
    estudo: [
      { frase: 'O sell-through é a quantidade vendida dividida pela quantidade recebida no período, vezes 100.', fonte: LIGHTSPEED },
      { frase: 'Há quem use o estoque do início do período no lugar do recebido; a lógica é a mesma (vendido ÷ disponível), e o importante é usar sempre a mesma conta.', fonte: TROC },
      { frase: 'Referência de mercado: uma taxa comum no varejo fica entre 40% e 80% em dois ou três meses, e 80% é visto como bom resultado.', fonte: FAIRE },
    ],
    formula: 'Giro = peças vendidas do eixo no período ÷ (estoque do eixo no início do período + entradas do eixo no período) × 100.',
    dadoDaLoja: 'O TenisCash não guarda o estoque do início do período. Como o que a loja tinha (início + entradas) é igual ao que ela tem hoje mais o que saiu, a conta usa: estoque de hoje + peças vendidas + peças transferidas para outra loja, do início do período até hoje. Perda e ajuste de contagem não entram. Estoque, vendidas e transferidas contam pelo esporte principal e pelo eixo principal do produto (a mesma régua dos dois lados da divisão). Filtro por esporte no topo da página.',
  },
  {
    id: 'nivel', nome: 'Nível de movimento',
    oQueE: 'em que nível de movimento estão as pessoas que compram na loja.',
    estudo: [SEM_REF],
    dadoDaLoja: 'O nível confirmado na venda (campo "Nível de movimento" do PDV) e o nível calculado pelas compras da pessoa para ela mesma antes da venda, no esporte da compra (prazo da configuração do eixo). Produto de Viver não entra na conta "produto sem a fase da pessoa", que é só para produto de fase.',
  },
  {
    id: 'tres-eixos', nome: 'Os três eixos na loja',
    oQueE: 'se a loja tem produto das três fases em cada esporte.',
    estudo: [DECISAO],
    decisao: 'Toda loja tem os três eixos de fase.',
    dadoDaLoja: 'Estoque do TenisCash. O produto conta em todos os esportes que atende e em cada fase marcada naquele esporte: aqui é cobertura, não venda, então o mesmo produto pode aparecer em mais de um esporte e em mais de uma fase.',
  },
  {
    id: 'teste', nome: 'Teste antes de cortar',
    oQueE: 'antes de diminuir um eixo numa loja, testar o mesmo produto onde ele gira.',
    estudo: [DECISAO],
    decisao: 'Se um produto de um eixo gira mais em outra loja, troca-se o produto entre as lojas e mede-se, antes de cortar. É assim que se descobre a loja em que um eixo não dá certo.',
    dadoDaLoja: 'Transferências registradas no Omnicanal com "Teste do eixo" marcado: eixo, início e fim do teste. Duração padrão: 4 semanas (proposta, editável na configuração do eixo).',
  },
  {
    id: 'raio', nome: 'Eixo do raio e venda real',
    oQueE: 'comparar o eixo que o raio da loja pedia com o eixo que ela vende de verdade.',
    estudo: [SEM_REF],
    dadoDaLoja: 'O eixo do raio vem da Avaliação de ponto (item Eixo do raio); a venda vem do item Venda por eixo.',
  },
  {
    id: 'desistencia', nome: 'Sinal de desistência',
    oQueE: 'clientes que compraram para uma fase e depois só compraram em Viver.',
    estudo: [SEM_REF],
    decisao: 'É sinal, não prova; a prova vem da conversa com o cliente.',
    dadoDaLoja: 'Os sinais criados na venda e as respostas registradas pelo vendedor em "Meus clientes hoje".',
  },
];

// ---------------------------------------------------------------- SQL
const PRINC = (c) => `CASE WHEN 'PERFORMAR' = ANY(${c}) THEN 'PERFORMAR' WHEN 'PRATICAR' = ANY(${c}) THEN 'PRATICAR' WHEN 'COMECAR' = ANY(${c}) THEN 'COMECAR' WHEN 'VIVER' = ANY(${c}) THEN 'VIVER' END`;

// Seção 18.1: o item conta no esporte da compra se o produto o atende; senão no esporte principal
const PEE_VENDA = `LEFT JOIN "VendaEixo" ve ON ve."saleId" = s.id LEFT JOIN "ProdutoEixo" pe ON pe."productId" = i."productId"
  LEFT JOIN LATERAL (SELECT x."esporteId", x."eixos" FROM "ProdutoEsporteEixo" x WHERE x."productId" = i."productId"
    AND (x."esporteId" = ve."esporteId" OR x."esporteId" = pe."esportePrincipalId") ORDER BY (x."esporteId" = ve."esporteId") DESC NULLS LAST LIMIT 1) pee ON true`;
const EIXO_VENDA = `CASE WHEN pe."viver" THEN 'VIVER' ELSE ${PRINC('pee."eixos"')} END`;
const ESP_VENDA = `COALESCE(pee."esporteId", pe."esportePrincipalId")`;

async function vendasPorLojaEixo(db, de, ate) {
  const rows = await db.$queryRawUnsafe(
    `SELECT s."storeId" loja, ${ESP_VENDA} esporte, ${EIXO_VENDA} eixo, pe."esportePrincipalId" esp_princ, ${PRINC('pe."eixos"')} eixo_princ,
       SUM(i.quantity)::int qtd, SUM(i."totalPrice") valor
     FROM "SaleItem" i JOIN "Sale" s ON s.id = i."saleId" ${PEE_VENDA}
     WHERE s."status" = 'completed' AND s."storeId" IS NOT NULL AND ${dados.DIA('s."createdAt"')} BETWEEN $1::date AND $2::date GROUP BY 1, 2, 3, 4, 5`, de, ate);
  return rows.map((r) => ({ loja: r.loja, esporte: r.esporte || null, principal: r.eixo || null, espPrinc: r.esp_princ || null, eixoPrinc: r.eixo_princ || null, qtd: Number(r.qtd) || 0, valor: Number(r.valor) || 0 }));
}

// disponível do eixo = estoque de hoje + vendido + transferido para fora, do início do período até hoje.
// Chave loja|eixo|esporte principal (o giro usa o esporte e o eixo principais dos dois lados).
async function disponivelPorLojaEixo(db, de) {
  const [est, vend, tout] = await Promise.all([
    db.$queryRawUnsafe(`SELECT ss."storeId" loja, ${PRINC('pe."eixos"')} eixo, pe."esportePrincipalId" esp, SUM(ss.stock)::int q FROM "StoreStock" ss JOIN "ProductSize" ps ON ps.id = ss."productSizeId"
      JOIN "ProdutoEixo" pe ON pe."productId" = ps."productId" WHERE ss.stock > 0 GROUP BY 1, 2, 3`),
    db.$queryRawUnsafe(`SELECT s."storeId" loja, ${PRINC('pe."eixos"')} eixo, pe."esportePrincipalId" esp, SUM(i.quantity)::int q FROM "SaleItem" i JOIN "Sale" s ON s.id = i."saleId"
      JOIN "ProdutoEixo" pe ON pe."productId" = i."productId" WHERE s."status" = 'completed' AND ${dados.DIA('s."createdAt"')} >= $1::date GROUP BY 1, 2, 3`, de),
    db.$queryRawUnsafe(`SELECT t."fromStoreId" loja, ${PRINC('pe."eixos"')} eixo, pe."esportePrincipalId" esp, SUM(ti.quantity)::int q FROM "StockTransferItem" ti JOIN "StockTransfer" t ON t.id = ti."transferId"
      JOIN "ProductSize" ps ON ps.id = ti."productSizeId" JOIN "ProdutoEixo" pe ON pe."productId" = ps."productId"
      WHERE t."status" = 'received' AND ${dados.DIA('t."receivedAt"')} >= $1::date GROUP BY 1, 2, 3`, de).catch(() => []),
  ]);
  const m = new Map();
  for (const r of [...est, ...vend, ...tout]) { if (!r.eixo) continue; const k = r.loja + '|' + r.eixo + '|' + (r.esp || ''); m.set(k, (m.get(k) || 0) + (Number(r.q) || 0)); }
  return m;
}

async function giroLojaEixo(db, lojaId, eixo, de, ate) {
  const [v, d] = await Promise.all([vendasPorLojaEixo(db, de, ate), disponivelPorLojaEixo(db, de)]);
  return giroPorLoja(v, [...d.entries()], lojaId)[eixo];
}

async function carregar(db, lojaId, ctx, registros) {
  await eixoBanco.ensureSchema(db);
  const [lojas, vendas, disp, vendasNivel, estoque, raio, sinais, cfg, nomes, estViver] = await Promise.all([
    db.$queryRawUnsafe(`SELECT id, code, name FROM "Store" ORDER BY code`),
    vendasPorLojaEixo(db, ctx.de, ctx.ate),
    disponivelPorLojaEixo(db, ctx.de),
    db.$queryRawUnsafe(
      `SELECT s.id, s."createdAt" em, ${eixoBanco.CLIENTE} cliente, ve."eixoPessoa" confirmado, ve."paraPropriaPessoa" propria, ve."esporteId" esporte,
         ARRAY(SELECT array_to_string(CASE WHEN pe."viver" THEN ARRAY['VIVER'] ELSE COALESCE(x."eixos", pe."eixos", '{}') END, ',')
           FROM "SaleItem" i LEFT JOIN "ProdutoEixo" pe ON pe."productId" = i."productId"
           LEFT JOIN "ProdutoEsporteEixo" x ON x."productId" = i."productId" AND x."esporteId" = ve."esporteId" WHERE i."saleId" = s.id) itens
       FROM "Sale" s LEFT JOIN "VendaEixo" ve ON ve."saleId" = s.id
       WHERE s."status" = 'completed' AND s."storeId" = $1 AND ${dados.DIA('s."createdAt"')} BETWEEN $2::date AND $3::date`, lojaId, ctx.de, ctx.ate),
    db.$queryRawUnsafe(
      `SELECT x."esporteId" esporte, f eixo, SUM(ss.stock)::int q FROM "StoreStock" ss JOIN "ProductSize" ps ON ps.id = ss."productSizeId"
       JOIN "ProdutoEsporteEixo" x ON x."productId" = ps."productId" CROSS JOIN LATERAL unnest(x."eixos") f
       WHERE ss."storeId" = $1 AND ss.stock > 0 GROUP BY 1, 2`, lojaId),
    db.$queryRawUnsafe(`SELECT "eixoPrincipal", "eixoSecundario", "motivo", "data" FROM "PontoEixoRaio" WHERE "lojaId" = $1 ORDER BY "data" DESC, "createdAt" DESC LIMIT 1`, lojaId).catch(() => []),
    db.$queryRawUnsafe(`SELECT "resposta", "recomecouEm", "detectadoEm" FROM "SinalDesistencia" WHERE "lojaId" = $1 AND ${dados.DIA('"detectadoEm"')} BETWEEN $2::date AND $3::date`, lojaId, ctx.de, ctx.ate),
    eixoBanco.config(db),
    eixoBanco.nomesEsportes(db),
    db.$queryRawUnsafe(`SELECT SUM(ss.stock)::int q FROM "StoreStock" ss JOIN "ProductSize" ps ON ps.id = ss."productSizeId" JOIN "ProdutoEixo" pe ON pe."productId" = ps."productId"
      WHERE ss."storeId" = $1 AND ss.stock > 0 AND pe."viver" = true`, lojaId),
  ]);

  // nível calculado de cada venda: compras da pessoa para ela mesma antes desta venda
  const clientes = [...new Set(vendasNivel.map((v) => v.cliente).filter(Boolean))];
  const hist = new Map();
  if (clientes.length) {
    const rows = await db.$queryRawUnsafe(
      `SELECT ${eixoBanco.CLIENTE} cliente, s.id "saleId", s."createdAt" em, ${dados.DIA('s."createdAt"')} dia, ve."paraPropriaPessoa" propria,
         ${ESP_VENDA} esporte, ${EIXO_VENDA} eixo
       FROM "SaleItem" i JOIN "Sale" s ON s.id = i."saleId" ${PEE_VENDA}
       WHERE s."status" = 'completed' AND ${eixoBanco.CLIENTE} = ANY($1::text[]) AND ${dados.DIA('s."createdAt"')} <= $2::date`, clientes, ctx.ate);
    for (const r of rows) {
      if (!hist.has(r.cliente)) hist.set(r.cliente, []);
      hist.get(r.cliente).push({ saleId: r.saleId, em: new Date(r.em).getTime(), dia: dados.iso(r.dia), principal: r.eixo || null, esporte: r.esporte || null, paraPropria: r.propria !== false });
    }
  }
  const vendasN = vendasNivel.map((v) => {
    const em = new Date(v.em);
    // nível calculado no esporte da compra (Seção 18.1, item 5.3); venda sem esporte: todos os esportes
    const antes = (hist.get(v.cliente) || []).filter((h) => h.em < em.getTime() && (!v.esporte || h.esporte === v.esporte));
    const hoje = dados.iso(new Date(em.getTime() - 3 * 3600 * 1000));
    const itensEixos = (v.itens || []).map((t) => String(t || '').split(',').filter(R.ehEixo));
    return {
      confirmado: v.confirmado || null, propria: v.propria,
      calculado: v.cliente ? R.nivelCalculado(antes, { hoje, prazoDias: cfg.nivelPrazoDias }) : null,
      semFase: itensEixos.some((e) => R.produtoSemFaseDaPessoa(v.confirmado, e)),
    };
  });

  // testes antes de cortar (registrados nas transferências do Omnicanal)
  const testes = [];
  const acharLoja = (txt) => {
    const t = String(txt || '').trim().toLowerCase();
    if (!t) return null;
    return lojas.find((l) => l.code.toLowerCase() === t || l.id === t) || lojas.find((l) => (l.name || '').toLowerCase().includes(t) || t.includes(l.code.toLowerCase())) || null;
  };
  for (const r of (registros.GestaoTransferencia || []).filter((x) => x.testeEixo === true && x.eixoTeste && x.testeInicio).slice(0, 20)) {
    const dest = acharLoja(r.lojaDestino); const orig = acharLoja(r.lojaOrigem);
    const fim = r.testeFim || dados.somaDias(r.testeInicio, cfg.testeSemanas * 7 - 1);
    const ateDest = fim > ctx.hoje ? ctx.hoje : fim;
    const deOrig = dados.somaDias(r.testeInicio, -cfg.testeSemanas * 7); const ateOrig = dados.somaDias(r.testeInicio, -1);
    testes.push({
      produto: r.produto, eixo: r.eixoTeste, inicio: r.testeInicio, fim, origem: orig ? orig.code : (r.lojaOrigem || null), destino: dest ? dest.code : (r.lojaDestino || null),
      giroDestino: dest ? await giroLojaEixo(db, dest.id, r.eixoTeste, r.testeInicio, ateDest) : null,
      giroOrigem: orig ? await giroLojaEixo(db, orig.id, r.eixoTeste, deOrig, ateOrig) : null,
    });
  }

  return {
    lojas: lojas.map((l) => ({ id: l.id, code: l.code, nome: l.name })), vendas, disp: [...disp.entries()], vendasN,
    estoque: [...estoque.map((e) => ({ esporte: nomes[e.esporte] || e.esporte, eixo: e.eixo, q: Number(e.q) || 0 })),
      ...(estViver[0] && Number(estViver[0].q) ? [{ esporte: null, eixo: 'VIVER', q: Number(estViver[0].q) }] : [])],
    nomes, filtroEsporte: ctx.filtro && ctx.filtro.esporte && nomes[ctx.filtro.esporte] ? ctx.filtro.esporte : null,
    raio: raio[0] ? { principal: raio[0].eixoPrincipal, secundario: raio[0].eixoSecundario, motivo: raio[0].motivo, data: dados.iso(raio[0].data) } : null,
    sinais: sinais.map((s) => ({ resposta: s.resposta, recomecou: !!s.recomecouEm })), testes, lojaId,
  };
}

// ---------------------------------------------------------------- contas (puras)
const C = R.CURTO;
// giro pelo esporte e eixo principais do produto. vendas: [{ loja, eixoPrinc, espPrinc, qtd }] (sem eixoPrinc, usa principal)
// disp: [[ 'loja|eixo|esporte', q ]]. esporte: filtro (null = todos).
function giroPorLoja(vendas, disp, lojaId, esporte) {
  const somaDisp = (e) => disp.filter(([k]) => { const [l, x, sp] = String(k).split('|'); return l === lojaId && x === e && (!esporte || sp === esporte); }).reduce((s, [, q]) => s + (Number(q) || 0), 0);
  const out = {};
  for (const e of R.EIXOS) {
    const vend = vendas.filter((x) => x.loja === lojaId && (x.eixoPrinc !== undefined ? x.eixoPrinc : x.principal) === e && (!esporte || x.espPrinc === esporte)).reduce((s, x) => s + x.qtd, 0);
    out[e] = R.giro(somaDisp(e), 0, vend);
  }
  return out;
}
function nivelResumo(vendasN) {
  const total = vendasN.length;
  if (!total) return null;
  const conf = vendasN.filter((v) => v.confirmado);
  const fasesConf = conf.filter((v) => R.ehFase(v.confirmado));
  const por = (e) => conf.filter((v) => v.confirmado === e).length;
  return {
    total, confirmadas: conf.length, pctPergunta: R.pct(conf.length, total),
    fases: R.FASES.map((f) => ({ eixo: f, n: por(f), pct: fasesConf.length ? R.pct(por(f), fasesConf.length) : null })),
    viver: { n: por('VIVER'), pct: conf.length ? R.pct(por('VIVER'), conf.length) : null },
    acerto: R.acertoHistorico(vendasN), comDois: vendasN.filter((v) => v.confirmado && v.calculado).length,
    semFase: vendasN.filter((v) => v.semFase).length,
  };
}
function maisVendido(venda) {
  if (!venda) return null;
  const lista = [...venda.fases.map((f) => ({ eixo: f.eixo, pecas: f.pecas })), { eixo: 'VIVER', pecas: venda.viver.pecas }].filter((x) => x.pecas > 0);
  if (!lista.length) return null;
  return lista.sort((a, b) => b.pecas - a.pecas || R.ORDEM[a.eixo] - R.ORDEM[b.eixo])[0].eixo;
}
const fraseRaio = (raio, eixoVenda) => (raio && eixoVenda ? `O raio previu ${C[raio]}; a loja vende mais ${C[eixoVenda]}` : null);

function calcular(raw, ctx) {
  const { lojas = [], vendas: vendasTodas = [], disp = [], vendasN = [], estoque = [], raio = null, sinais = [], testes = [], lojaId, nomes = {}, filtroEsporte = null } = raw;
  const out = {}; const resumo = {};
  // filtro por esporte (Seção 18.1): venda no esporte da compra; giro no esporte principal
  const vendas = filtroEsporte ? vendasTodas.filter((v) => v.esporte === filtroEsporte) : vendasTodas;
  const minha = vendas.filter((v) => v.loja === lojaId);
  const nomeEsp = (id) => (id ? nomes[id] || id : 'Sem esporte');
  const venda = R.vendaPorEixo(minha);

  // item 1
  if (venda && venda.total) {
    const comEixo = venda.total - venda.semEixo.pecas;
    const tab = [{ t: 'tabela', cols: [{ rot: 'Fase' }, { rot: 'Peças', n: true }, { rot: 'R$', n: true }, { rot: 'Participação nas fases', n: true }],
      linhas: venda.fases.map((f) => [V('texto', C[f.eixo]), V('int', f.pecas), V('brl', f.valor), V('pct', f.pct)]) },
    { t: 'tabela', cols: [{ rot: 'Base' }, { rot: 'Peças', n: true }, { rot: 'R$', n: true }, { rot: 'Participação no total', n: true }],
      linhas: [[V('texto', 'Viver'), V('int', venda.viver.pecas), V('brl', venda.viver.valor), V('pct', venda.viver.pct)],
        [V('texto', 'Sem eixo'), V('int', venda.semEixo.pecas), V('brl', venda.semEixo.valor), V('pct', R.pct(venda.semEixo.pecas, venda.total))]] }];
    // ranking das lojas por eixo de fase
    const rk = R.FASES.map((f) => {
      const lista = R.ranking(lojas.map((l) => { const vv = R.vendaPorEixo(vendas.filter((x) => x.loja === l.id)); const ff = vv && vv.fases.find((x) => x.eixo === f); return { loja: l.code, pct: ff ? ff.pct : null }; }));
      return lista.length ? [V('texto', C[f]), V('texto', lista[0].loja), V('pct', lista[0].pct), V('texto', lista[lista.length - 1].loja), V('pct', lista[lista.length - 1].pct)] : null;
    }).filter(Boolean);
    if (rk.length) tab.push({ t: 'tabela', cols: [{ rot: 'Fase' }, { rot: 'Loja que vende menos' }, { rot: '%', n: true }, { rot: 'Loja que vende mais' }, { rot: '%', n: true }], linhas: rk });
    // esporte × eixo: cada peça uma vez só, no esporte da compra (ou no principal)
    const esps = [...new Set(minha.filter((x) => x.principal).map((x) => x.esporte || null))].sort((a, b) => nomeEsp(a).localeCompare(nomeEsp(b), 'pt-BR'));
    if (esps.length) {
      const pe = (sp, e) => minha.filter((x) => (x.esporte || null) === sp && x.principal === e).reduce((s, x) => s + x.qtd, 0);
      tab.push({ t: 'tabela', cols: [{ rot: 'Esporte' }, ...[...R.FASES, 'VIVER'].map((f) => ({ rot: C[f], n: true }))],
        linhas: esps.map((sp) => [V('texto', nomeEsp(sp)), ...[...R.FASES, 'VIVER'].map((f) => V('int', pe(sp, f)))]) });
    }
    if (filtroEsporte) tab.push({ t: 'texto', v: 'Filtro: ' + nomeEsp(filtroEsporte) + ' (esporte da compra).' });
    if (comEixo) {
      out.venda = tab;
      resumo.venda = venda.pecasFase ? V('pct', venda.fases[0].pct, { prefixo: 'Começar', sufixo: 'das fases' }) : V('pct', venda.viver.pct, { prefixo: 'Viver', sufixo: 'do total' });
    } else {
      out.venda = [{ t: 'falta', motivo: 'Nenhum produto vendido no período tem eixo. Classifique os produtos em /admin/eixo.' }];
    }
  }

  // item 2
  const g = giroPorLoja(vendasTodas, disp, lojaId, filtroEsporte);
  if (R.EIXOS.some((e) => g[e] != null)) {
    const part = (e) => (venda ? (e === 'VIVER' ? venda.viver.pct : (venda.fases.find((f) => f.eixo === e) || {}).pct) : null);
    out.giro = [{ t: 'tabela', cols: [{ rot: 'Eixo' }, { rot: 'Giro', n: true }, { rot: 'Participação na venda', n: true }],
      linhas: [...R.FASES, 'VIVER'].map((e) => [V('texto', C[e]), V('pct', g[e]), V('pct', part(e))]) },
    { t: 'texto', v: 'Viver: participação no total. Fases: participação nas peças das três fases. Referência de mercado: 40% a 80% em dois ou três meses.' },
    { t: 'texto', v: 'Conclusão (não é estudo): a loja só vende o que tem. Venda baixa num eixo com giro alto é sinal de falta de produto, não de falta de procura.' }];
    const melhor = R.FASES.filter((e) => g[e] != null).sort((a, b) => g[b] - g[a])[0];
    resumo.giro = melhor ? V('pct', g[melhor], { prefixo: 'maior giro: ' + C[melhor] }) : V('pct', g.VIVER, { prefixo: 'Viver' });
  }

  // item 3
  const nv = nivelResumo(vendasN);
  if (nv && nv.confirmadas) {
    out.nivel = [{ t: 'kv', linhas: [
      { rot: 'Vendas com o nível confirmado', v: V('pct', nv.pctPergunta), nota: nv.confirmadas + ' de ' + nv.total + ' vendas (quanto o vendedor está perguntando)' },
      { rot: 'Acerto do histórico', v: V('pct', nv.acerto), nota: nv.comDois ? nv.comDois + ' vendas com o nível confirmado e o calculado' : 'falta dado: nenhuma venda com os dois' },
      { rot: 'Produto sem a fase da pessoa', v: V('int', nv.semFase), nota: 'contagem para conversa, não para punição' },
    ] },
    { t: 'tabela', cols: [{ rot: 'Fase' }, { rot: 'Vendas', n: true }, { rot: 'Participação nas fases', n: true }], linhas: nv.fases.map((f) => [V('texto', C[f.eixo]), V('int', f.n), V('pct', f.pct)]) },
    { t: 'tabela', cols: [{ rot: 'Base' }, { rot: 'Vendas', n: true }, { rot: 'Participação nas confirmadas', n: true }], linhas: [[V('texto', 'Viver'), V('int', nv.viver.n), V('pct', nv.viver.pct)]] }];
    resumo.nivel = V('pct', nv.pctPergunta, { prefixo: 'perguntado em' });
  }

  // item 4
  if (estoque.length) {
    const esportes = [...new Set(estoque.filter((e) => R.ehFase(e.eixo)).map((e) => e.esporte || 'Sem esporte'))].sort();
    const q = (esp, eixo) => estoque.filter((e) => (e.esporte || 'Sem esporte') === esp && e.eixo === eixo).reduce((s, e) => s + e.q, 0);
    const cel = (n) => (n ? V('int', n) : V('texto', 'sem estoque'));
    const viver = estoque.filter((e) => e.eixo === 'VIVER').reduce((s, e) => s + e.q, 0);
    out['tres-eixos'] = [];
    if (esportes.length) out['tres-eixos'].push({ t: 'tabela', cols: [{ rot: 'Esporte' }, ...R.FASES.map((f) => ({ rot: C[f], n: true }))], linhas: esportes.map((esp) => [V('texto', esp), ...R.FASES.map((f) => cel(q(esp, f)))]) });
    out['tres-eixos'].push({ t: 'kv', linhas: [{ rot: 'Estoque de Viver', v: viver ? V('int', viver) : V('texto', 'sem estoque') }] });
    const completos = esportes.filter((esp) => R.FASES.every((f) => q(esp, f) > 0)).length;
    resumo['tres-eixos'] = esportes.length ? V('int', completos, { sufixo: 'de ' + esportes.length + (esportes.length === 1 ? ' esporte' : ' esportes') + ' com as três fases' }) : null;
  }

  // item 5
  const cand = [];
  for (const e of R.EIXOS) {
    if (g[e] == null) continue;
    const outras = lojas.filter((l) => l.id !== lojaId).map((l) => ({ loja: l.code, g: giroPorLoja(vendasTodas, disp, l.id, filtroEsporte)[e] })).filter((x) => x.g != null && x.g > g[e]).sort((a, b) => b.g - a.g);
    if (outras.length) cand.push([V('texto', C[e]), V('pct', g[e]), V('texto', outras[0].loja), V('pct', outras[0].g)]);
  }
  if (cand.length || testes.length) {
    out.teste = [];
    if (cand.length) out.teste.push({ t: 'tabela', cols: [{ rot: 'Eixo' }, { rot: 'Giro aqui', n: true }, { rot: 'Gira mais em' }, { rot: 'Giro lá', n: true }], linhas: cand });
    if (testes.length) out.teste.push({ t: 'tabela', cols: [{ rot: 'Produto' }, { rot: 'Eixo' }, { rot: 'Teste' }, { rot: 'Giro no destino (teste)', n: true }, { rot: 'Giro na origem (4 semanas antes)', n: true }],
      linhas: testes.map((x) => [V('texto', x.produto), V('texto', C[x.eixo]), V('texto', (x.origem || '?') + ' → ' + (x.destino || '?') + ', ' + x.inicio + ' a ' + x.fim), V('pct', x.giroDestino), V('pct', x.giroOrigem)]) });
    resumo.teste = testes.length ? V('int', testes.length, { sufixo: testes.length === 1 ? 'teste' : 'testes' }) : V('int', cand.length, { sufixo: 'eixos candidatos' });
  }

  // item 6
  const ev = maisVendido(venda && venda.total - venda.semEixo.pecas ? venda : null);
  if (raio) {
    const frase = fraseRaio(raio.principal, ev);
    out.raio = [{ t: 'kv', linhas: [
      { rot: 'Eixo do raio', v: V('texto', C[raio.principal] + (raio.secundario ? ' (segundo: ' + C[raio.secundario] + ')' : '')), nota: raio.motivo || null },
      { rot: 'Eixo que a loja mais vende', v: V('texto', ev ? C[ev] : null) },
    ] }];
    if (frase) out.raio.push({ t: 'texto', v: frase + '.' });
    resumo.raio = V('texto', frase || ('raio: ' + C[raio.principal]));
  }

  // item 7
  if (sinais.length) {
    const resp = sinais.filter((s) => s.resposta && s.resposta !== 'SEM_RESPOSTA');
    const n = (r) => resp.filter((s) => s.resposta === r).length;
    out.desistencia = [{ t: 'kv', linhas: [
      { rot: 'Clientes com sinal no período', v: V('int', sinais.length) },
      { rot: 'Sinais com resposta', v: V('pct', R.pct(resp.length, sinais.length)), nota: resp.length + ' de ' + sinais.length },
      { rot: 'Continuam praticando', v: V('int', resp.length ? n('CONTINUA') : null) },
      { rot: 'Pararam', v: V('int', resp.length ? n('PAROU') : null) },
      { rot: 'Compram fora', v: V('int', resp.length ? n('COMPRA_FORA') : null) },
      { rot: 'Pararam e recomeçaram', v: V('int', sinais.filter((s) => s.recomecou).length) },
    ] }];
    resumo.desistencia = V('int', sinais.length, { sufixo: sinais.length === 1 ? 'cliente com sinal' : 'clientes com sinal' });
  }
  const filtros = [{ id: 'esporte', rot: 'Esporte', atual: filtroEsporte, opcoes: Object.entries(nomes).map(([v, rot]) => ({ v, rot })).sort((a, b) => a.rot.localeCompare(b.rot, 'pt-BR')) }];
  return { itens: out, resumo, filtros };
}

module.exports = {
  slug: 'eixo-do-esporte', titulo: 'Eixo do Esporte',
  definicao: 'Quanto cada loja vende, gira e tem de cada eixo: Viver, Começar, Praticar e Performar no Esporte.',
  itens, tabelas: [], carregar, calcular, filtros: ['esporte'],
  contas: { giroPorLoja, nivelResumo, maisVendido, fraseRaio, PRINC },
  sql: { PEE_VENDA, EIXO_VENDA, ESP_VENDA }, // seção 22 (Avaliação do vendedor) usa a mesma régua do eixo da venda
};
