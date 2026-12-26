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
    dadoDaLoja: 'Vendas do TenisCash, com o eixo principal de cada produto vendido. Fases: participação sobre as peças das três fases. Viver: participação sobre todas as peças vendidas.',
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
    dadoDaLoja: 'O TenisCash não guarda o estoque do início do período. Como o que a loja tinha (início + entradas) é igual ao que ela tem hoje mais o que saiu, a conta usa: estoque de hoje + peças vendidas + peças transferidas para outra loja, do início do período até hoje. Perda e ajuste de contagem não entram.',
  },
  {
    id: 'nivel', nome: 'Nível de movimento',
    oQueE: 'em que nível de movimento estão as pessoas que compram na loja.',
    estudo: [SEM_REF],
    dadoDaLoja: 'O nível confirmado na venda (campo "Nível de movimento" do PDV) e o nível calculado pelas compras da pessoa para ela mesma antes da venda (prazo da configuração do eixo). Produto de Viver não entra na conta "produto sem a fase da pessoa", que é só para produto de fase.',
  },
  {
    id: 'tres-eixos', nome: 'Os três eixos na loja',
    oQueE: 'se a loja tem produto das três fases em cada esporte.',
    estudo: [DECISAO],
    decisao: 'Toda loja tem os três eixos de fase.',
    dadoDaLoja: 'Estoque do TenisCash por esporte (modalidade do produto) e eixo principal.',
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

async function vendasPorLojaEixo(db, de, ate) {
  const rows = await db.$queryRawUnsafe(
    `SELECT s."storeId" loja, ${PRINC('pe."eixos"')} eixo, SUM(i.quantity)::int qtd, SUM(i."totalPrice") valor
     FROM "SaleItem" i JOIN "Sale" s ON s.id = i."saleId" LEFT JOIN "ProdutoEixo" pe ON pe."productId" = i."productId"
     WHERE s."status" = 'completed' AND s."storeId" IS NOT NULL AND ${dados.DIA('s."createdAt"')} BETWEEN $1::date AND $2::date GROUP BY 1, 2`, de, ate);
  return rows.map((r) => ({ loja: r.loja, principal: r.eixo || null, qtd: Number(r.qtd) || 0, valor: Number(r.valor) || 0 }));
}

// disponível do eixo = estoque de hoje + vendido + transferido para fora, do início do período até hoje
async function disponivelPorLojaEixo(db, de) {
  const [est, vend, tout] = await Promise.all([
    db.$queryRawUnsafe(`SELECT ss."storeId" loja, ${PRINC('pe."eixos"')} eixo, SUM(ss.stock)::int q FROM "StoreStock" ss JOIN "ProductSize" ps ON ps.id = ss."productSizeId"
      JOIN "ProdutoEixo" pe ON pe."productId" = ps."productId" WHERE ss.stock > 0 GROUP BY 1, 2`),
    db.$queryRawUnsafe(`SELECT s."storeId" loja, ${PRINC('pe."eixos"')} eixo, SUM(i.quantity)::int q FROM "SaleItem" i JOIN "Sale" s ON s.id = i."saleId"
      JOIN "ProdutoEixo" pe ON pe."productId" = i."productId" WHERE s."status" = 'completed' AND ${dados.DIA('s."createdAt"')} >= $1::date GROUP BY 1, 2`, de),
    db.$queryRawUnsafe(`SELECT t."fromStoreId" loja, ${PRINC('pe."eixos"')} eixo, SUM(ti.quantity)::int q FROM "StockTransferItem" ti JOIN "StockTransfer" t ON t.id = ti."transferId"
      JOIN "ProductSize" ps ON ps.id = ti."productSizeId" JOIN "ProdutoEixo" pe ON pe."productId" = ps."productId"
      WHERE t."status" = 'received' AND ${dados.DIA('t."receivedAt"')} >= $1::date GROUP BY 1, 2`, de).catch(() => []),
  ]);
  const m = new Map();
  for (const r of [...est, ...vend, ...tout]) { if (!r.eixo) continue; const k = r.loja + '|' + r.eixo; m.set(k, (m.get(k) || 0) + (Number(r.q) || 0)); }
  return m;
}

async function giroLojaEixo(db, lojaId, eixo, de, ate) {
  const [v, d] = await Promise.all([vendasPorLojaEixo(db, de, ate), disponivelPorLojaEixo(db, de)]);
  const vend = v.filter((x) => x.loja === lojaId && x.principal === eixo).reduce((s, x) => s + x.qtd, 0);
  const disp = d.get(lojaId + '|' + eixo) || 0;
  return R.giro(disp, 0, vend);
}

async function carregar(db, lojaId, ctx, registros) {
  await eixoBanco.ensureSchema(db);
  const [lojas, vendas, disp, vendasNivel, estoque, raio, sinais, cfg] = await Promise.all([
    db.$queryRawUnsafe(`SELECT id, code, name FROM "Store" ORDER BY code`),
    vendasPorLojaEixo(db, ctx.de, ctx.ate),
    disponivelPorLojaEixo(db, ctx.de),
    db.$queryRawUnsafe(
      `SELECT s.id, s."createdAt" em, ${eixoBanco.CLIENTE} cliente, ve."eixoPessoa" confirmado, ve."paraPropriaPessoa" propria,
         ARRAY(SELECT array_to_string(COALESCE(pe."eixos", '{}'), ',') FROM "SaleItem" i LEFT JOIN "ProdutoEixo" pe ON pe."productId" = i."productId" WHERE i."saleId" = s.id) itens
       FROM "Sale" s LEFT JOIN "VendaEixo" ve ON ve."saleId" = s.id
       WHERE s."status" = 'completed' AND s."storeId" = $1 AND ${dados.DIA('s."createdAt"')} BETWEEN $2::date AND $3::date`, lojaId, ctx.de, ctx.ate),
    db.$queryRawUnsafe(
      `SELECT ${eixoBanco.ESPORTE} esporte, ${PRINC('pe."eixos"')} eixo, SUM(ss.stock)::int q FROM "StoreStock" ss JOIN "ProductSize" ps ON ps.id = ss."productSizeId"
       JOIN "Product" p ON p.id = ps."productId" JOIN "ProdutoEixo" pe ON pe."productId" = p.id WHERE ss."storeId" = $1 AND ss.stock > 0 GROUP BY 1, 2`, lojaId),
    db.$queryRawUnsafe(`SELECT "eixoPrincipal", "eixoSecundario", "motivo", "data" FROM "PontoEixoRaio" WHERE "lojaId" = $1 ORDER BY "data" DESC, "createdAt" DESC LIMIT 1`, lojaId).catch(() => []),
    db.$queryRawUnsafe(`SELECT "resposta", "recomecouEm", "detectadoEm" FROM "SinalDesistencia" WHERE "lojaId" = $1 AND ${dados.DIA('"detectadoEm"')} BETWEEN $2::date AND $3::date`, lojaId, ctx.de, ctx.ate),
    eixoBanco.config(db),
  ]);

  // nível calculado de cada venda: compras da pessoa para ela mesma antes desta venda
  const clientes = [...new Set(vendasNivel.map((v) => v.cliente).filter(Boolean))];
  const hist = new Map();
  if (clientes.length) {
    const rows = await db.$queryRawUnsafe(
      `SELECT ${eixoBanco.CLIENTE} cliente, s.id "saleId", s."createdAt" em, ${dados.DIA('s."createdAt"')} dia, COALESCE(pe."eixos", '{}') eixos, ve."paraPropriaPessoa" propria
       FROM "SaleItem" i JOIN "Sale" s ON s.id = i."saleId" LEFT JOIN "ProdutoEixo" pe ON pe."productId" = i."productId" LEFT JOIN "VendaEixo" ve ON ve."saleId" = s.id
       WHERE s."status" = 'completed' AND ${eixoBanco.CLIENTE} = ANY($1::text[]) AND ${dados.DIA('s."createdAt"')} <= $2::date`, clientes, ctx.ate);
    for (const r of rows) {
      if (!hist.has(r.cliente)) hist.set(r.cliente, []);
      hist.get(r.cliente).push({ saleId: r.saleId, em: new Date(r.em).getTime(), dia: dados.iso(r.dia), principal: R.eixoPrincipal((r.eixos || []).filter(R.ehEixo)), paraPropria: r.propria !== false });
    }
  }
  const vendasN = vendasNivel.map((v) => {
    const em = new Date(v.em);
    const antes = (hist.get(v.cliente) || []).filter((h) => h.em < em.getTime());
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
    estoque: estoque.map((e) => ({ esporte: e.esporte, eixo: e.eixo, q: Number(e.q) || 0 })),
    raio: raio[0] ? { principal: raio[0].eixoPrincipal, secundario: raio[0].eixoSecundario, motivo: raio[0].motivo, data: dados.iso(raio[0].data) } : null,
    sinais: sinais.map((s) => ({ resposta: s.resposta, recomecou: !!s.recomecouEm })), testes, lojaId,
  };
}

// ---------------------------------------------------------------- contas (puras)
const C = R.CURTO;
function giroPorLoja(vendas, disp, lojaId) {
  const d = new Map(disp);
  const out = {};
  for (const e of R.EIXOS) {
    const vend = vendas.filter((x) => x.loja === lojaId && x.principal === e).reduce((s, x) => s + x.qtd, 0);
    out[e] = R.giro(d.get(lojaId + '|' + e) || 0, 0, vend);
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
  const { lojas = [], vendas = [], disp = [], vendasN = [], estoque = [], raio = null, sinais = [], testes = [], lojaId } = raw;
  const out = {}; const resumo = {};
  const minha = vendas.filter((v) => v.loja === lojaId);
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
    if (comEixo) {
      out.venda = tab;
      resumo.venda = venda.pecasFase ? V('pct', venda.fases[0].pct, { prefixo: 'Começar', sufixo: 'das fases' }) : V('pct', venda.viver.pct, { prefixo: 'Viver', sufixo: 'do total' });
    } else {
      out.venda = [{ t: 'falta', motivo: 'Nenhum produto vendido no período tem eixo. Classifique os produtos em /admin/eixo.' }];
    }
  }

  // item 2
  const g = giroPorLoja(vendas, disp, lojaId);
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
    const outras = lojas.filter((l) => l.id !== lojaId).map((l) => ({ loja: l.code, g: giroPorLoja(vendas, disp, l.id)[e] })).filter((x) => x.g != null && x.g > g[e]).sort((a, b) => b.g - a.g);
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
  return { itens: out, resumo };
}

module.exports = {
  slug: 'eixo-do-esporte', titulo: 'Eixo do Esporte',
  definicao: 'Quanto cada loja vende, gira e tem de cada eixo: Viver, Começar, Praticar e Performar no Esporte.',
  itens, tabelas: [], carregar, calcular,
  contas: { giroPorLoja, nivelResumo, maisVendido, fraseRaio, PRINC },
};
