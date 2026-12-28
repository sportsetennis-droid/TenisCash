// Seção 22 — Avaliação do vendedor: banco. Tudo vem do que o TenisCash já grava; os indicadores
// são calculados na consulta (sem tabela de totais). Schema só aditivo, no boot.
'use strict';

const R = require('./regras');
const dados = require('../gestao/base/dados');
const m11 = require('../gestao/m/m11-equipe');
const recompra = require('../recompra');
const eixoBanco = require('../eixo/banco');

const DIA = dados.DIA;

const DDL = [
  'ALTER TABLE "SaleItem" ADD COLUMN IF NOT EXISTS "precoTabela" DOUBLE PRECISION',
  `CREATE TABLE IF NOT EXISTS "OfertaDigital" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text, "vendedorId" TEXT NOT NULL, "clienteId" TEXT NOT NULL, "produtoId" TEXT NOT NULL,
    "lojaId" TEXT, "ts" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "vendaId" TEXT, CONSTRAINT "OfertaDigital_pkey" PRIMARY KEY ("id"))`,
  'CREATE INDEX IF NOT EXISTS "OfertaDigital_vendedor_ts_idx" ON "OfertaDigital" ("vendedorId", "ts")',
  `CREATE TABLE IF NOT EXISTS "ReuniaoVendedor" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text, "vendedorId" TEXT NOT NULL, "data" DATE NOT NULL, "mes" TEXT NOT NULL,
    "indicadorEscolhido" TEXT NOT NULL, "metaValor" DOUBLE PRECISION NOT NULL, "comoVaiFazer" TEXT NOT NULL, "notaAdmin" TEXT,
    "resultadoValor" DOUBLE PRECISION, "periodoInicio" DATE NOT NULL, "periodoFim" DATE NOT NULL, "criadoPor" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "ReuniaoVendedor_pkey" PRIMARY KEY ("id"))`,
  // regra "um ponto por vez": uma reunião por vendedor por mês
  'CREATE UNIQUE INDEX IF NOT EXISTS "ReuniaoVendedor_vendedor_mes_key" ON "ReuniaoVendedor" ("vendedorId", "mes")',
  `CREATE TABLE IF NOT EXISTS "AvaliacaoConfig" ("id" TEXT NOT NULL, "dados" JSONB NOT NULL DEFAULT '{}', "atualizadoPor" TEXT,
    "atualizadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "AvaliacaoConfig_pkey" PRIMARY KEY ("id"))`,
];

let pronto = null;
function ensureSchema(db) {
  if (!pronto) pronto = (async () => { for (const q of DDL) await db.$executeRawUnsafe(q); })().catch((e) => { pronto = null; throw e; });
  return pronto;
}

async function config(db) {
  await ensureSchema(db);
  const r = await db.$queryRawUnsafe('SELECT "dados" FROM "AvaliacaoConfig" WHERE id = \'geral\'');
  const salvo = (r[0] && r[0].dados) || {};
  const cfg = Object.assign({}, R.CONFIG_PADRAO, salvo);
  cfg.janelaRecompraDias = recompra.config().days; // já existe (comissão de recompra): uma regra só
  return cfg;
}
const lista = (v, padrao) => (Array.isArray(v) ? v : String(v == null ? '' : v).split(',')).map((x) => String(x).trim()).filter(Boolean).slice(0, 30) || padrao;
async function salvarConfig(db, b, quem) {
  const atual = await config(db);
  const novo = {
    janelaOfertaVendaDias: Math.max(1, Math.min(60, Math.round(Number(b.janelaOfertaVendaDias) || atual.janelaOfertaVendaDias))),
    mesesMedia: Math.max(1, Math.min(12, Math.round(Number(b.mesesMedia) || atual.mesesMedia))),
    calcado: b.calcado != null ? lista(b.calcado) : atual.calcado,
    meiaAcessorio: b.meiaAcessorio != null ? lista(b.meiaAcessorio) : atual.meiaAcessorio,
    roupa: b.roupa != null ? lista(b.roupa) : atual.roupa,
    marcaPropria: b.marcaPropria != null ? lista(b.marcaPropria) : atual.marcaPropria,
    camposCadastro: b.camposCadastro != null ? lista(b.camposCadastro).filter((c) => R.CAMPOS_CADASTRO[c]) : atual.camposCadastro,
  };
  if (!novo.camposCadastro.length) novo.camposCadastro = R.CONFIG_PADRAO.camposCadastro;
  await db.$executeRawUnsafe(`INSERT INTO "AvaliacaoConfig" (id, "dados", "atualizadoPor", "atualizadoEm") VALUES ('geral', $1::jsonb, $2, NOW())
    ON CONFLICT (id) DO UPDATE SET "dados" = EXCLUDED."dados", "atualizadoPor" = EXCLUDED."atualizadoPor", "atualizadoEm" = NOW()`, JSON.stringify(novo), quem || null);
  return config(db);
}

async function vendedor(db, id) {
  const r = await db.$queryRawUnsafe(`SELECT id, name, role, active, "storeId", "storeIds" FROM "User" WHERE id = $1`, String(id || ''));
  if (!r[0] || !['seller', 'manager'].includes(r[0].role)) { const e = new Error('Vendedor não encontrado.'); e.status = 404; throw e; }
  const u = r[0];
  return { id: u.id, nome: u.name, ativo: u.active !== false, lojas: [...new Set([u.storeId, ...(u.storeIds || [])].filter(Boolean))] };
}

async function vendedores(db) {
  const r = await db.$queryRawUnsafe(`SELECT u.id, u.name, u."storeId", s.code, s.name loja FROM "User" u LEFT JOIN "Store" s ON s.id = u."storeId"
    WHERE u.role = 'seller' AND u.active = true ORDER BY s.code NULLS LAST, u.name`);
  return r.map((x) => ({ id: x.id, nome: x.name, lojaId: x.storeId, loja: x.loja || null, lojaCode: x.code || null }));
}

// ---------------------------------------------------------------- dados de um período
async function vendasDoPeriodo(db, vendedorId, de, ate) {
  await eixoBanco.ensureSchema(db).catch(() => null);
  const vendas = await db.$queryRawUnsafe(
    `SELECT s.id, s."totalAmount" valor, s."customerUserId" cu, s."clientId" ci, s."createdAt" em FROM "Sale" s
     WHERE s.status = 'completed' AND s."sellerId" = $1 AND ${DIA('s."createdAt"')} BETWEEN $2::date AND $3::date`, vendedorId, de, ate);
  if (!vendas.length) return [];
  const ids = vendas.map((v) => v.id);
  // eixo do item: a mesma régua do card Eixo do Esporte (seção 18.1), sem conta paralela
  const { PEE_VENDA, EIXO_VENDA } = require('../gestao/m/m17-eixo-do-esporte').sql;
  const itens = await db.$queryRawUnsafe(
    `SELECT i."saleId", i."productId", COALESCE(p.category, i.category) categoria, COALESCE(p.name, i."productName") nome,
       COALESCE(p.brand, i.brand) marca, i.quantity qtd, i."totalPrice" valor, i."precoTabela" tab, ${EIXO_VENDA} eixo
     FROM "SaleItem" i JOIN "Sale" s ON s.id = i."saleId" LEFT JOIN "Product" p ON p.id = i."productId" ${PEE_VENDA}
     WHERE i."saleId" = ANY($1::text[])`, ids);
  const porVenda = new Map();
  for (const i of itens) {
    if (!porVenda.has(i.saleId)) porVenda.set(i.saleId, []);
    porVenda.get(i.saleId).push({ productId: i.productId, categoria: i.categoria, nome: i.nome, marca: i.marca, qtd: Number(i.qtd) || 0,
      valor: Number(i.valor) || 0, precoTabela: i.tab == null ? null : Number(i.tab), eixo: i.eixo || null });
  }
  return vendas.map((v) => ({ id: v.id, valor: Number(v.valor) || 0, em: v.em, cu: v.cu || null, ci: v.ci || null,
    cliente: v.cu || (v.ci ? 'c:' + v.ci : null), itens: porVenda.get(v.id) || [] }));
}

async function clientesDasVendas(db, vendas) {
  const cus = [...new Set(vendas.map((v) => v.cu).filter(Boolean))];
  const cis = [...new Set(vendas.filter((v) => !v.cu).map((v) => v.ci).filter(Boolean))];
  const [us, cs] = await Promise.all([
    cus.length ? db.$queryRawUnsafe(`SELECT id, name, phone, cpf, "birthDate", email, city FROM "User" WHERE id = ANY($1::text[])`, cus) : [],
    cis.length ? db.$queryRawUnsafe(`SELECT id, name, phone, cpf, "birthDate", email, city FROM "SellerClient" WHERE id = ANY($1::text[])`, cis) : [],
  ]);
  const ficha = (x) => ({ nome: x.name, telefone: x.phone, cpf: x.cpf, nascimento: x.birthDate, email: x.email, cidade: x.city });
  const U = new Map(us.map((x) => [x.id, ficha(x)])); const C = new Map(cs.map((x) => [x.id, ficha(x)]));
  const out = {};
  for (const v of vendas) out[v.id] = v.cu ? (U.get(v.cu) || null) : (v.ci ? (C.get(v.ci) || null) : null);
  return out;
}

// horas: ponto primeiro; sem ponto, a escala da Gestão (Equipe). Mesma conta do mecanismo 11.
async function horasDoPeriodo(db, vendedorId, de, ate) {
  const ponto = await db.$queryRawUnsafe(
    `SELECT "userId", "type", "timestamp" ts, ${DIA('"timestamp"')}::text dia FROM "ClockIn"
     WHERE "userId" = $1 AND "type" IN ('entry','exit') AND ${DIA('"timestamp"')} BETWEEN $2::date AND $3::date ORDER BY "timestamp"`, vendedorId, de, ate)
    .then((rows) => rows.map((p) => ({ userId: p.userId, type: p.type, ts: new Date(p.ts).getTime(), dia: String(p.dia).slice(0, 10) }))).catch(() => []);
  const hp = m11.contas.horasPonto(ponto).get(vendedorId);
  if (hp > 0) return { valor: hp, fonte: 'ponto' };
  const escala = await db.$queryRawUnsafe(`SELECT vendedor, "horaInicio", "horaFim" FROM "GestaoEscala" WHERE vendedor = $1 AND "data" BETWEEN $2::date AND $3::date`, vendedorId, de, ate).catch(() => []);
  const he = m11.contas.horasEscala(escala).get(vendedorId);
  return he > 0 ? { valor: he, fonte: 'escala' } : null;
}

// câmera (seção 21): ligada se alguma loja do vendedor tem contador ativo que mandou sinal
async function cameraDoPeriodo(db, vend, de, ate) {
  if (!vend.lojas.length) return { ligada: false };
  const lig = await db.$queryRawUnsafe(
    `SELECT COUNT(*)::int n FROM "ContadorDispositivo" WHERE "lojaId" = ANY($1::text[]) AND ativo = true AND "ultimoSinal" IS NOT NULL
       AND ${DIA('"criadoEm"')} <= $2::date`, vend.lojas, ate).catch(() => [{ n: 0 }]);
  if (!(lig[0] && lig[0].n > 0)) return { ligada: false };
  const r = await db.$queryRawUnsafe(
    `SELECT COUNT(*)::int at, COUNT("vendaId")::int lig FROM "Atendimento" WHERE "vendedorId" = $1 AND ${DIA('fim')} BETWEEN $2::date AND $3::date`, vend.id, de, ate).catch(() => [{ at: 0, lig: 0 }]);
  return { ligada: true, atendimentos: Number(r[0].at) || 0, ligadas: Number(r[0].lig) || 0 };
}

async function ofertasDoPeriodo(db, vendedorId, de, ate, cfg) {
  const ofs = await db.$queryRawUnsafe(`SELECT id, "clienteId", "produtoId", "ts", "vendaId" FROM "OfertaDigital"
    WHERE "vendedorId" = $1 AND ${DIA('"ts"')} BETWEEN $2::date AND $3::date`, vendedorId, de, ate);
  if (!ofs.length) return null;
  const pend = ofs.filter((o) => !o.vendaId);
  if (pend.length) {
    const compras = await db.$queryRawUnsafe(
      `SELECT s."customerUserId" "clienteId", i."productId" "produtoId", s."createdAt" ts, s.id "saleId" FROM "Sale" s JOIN "SaleItem" i ON i."saleId" = s.id
       WHERE s.status = 'completed' AND s."customerUserId" = ANY($1::text[]) AND i."productId" = ANY($2::text[]) AND s."createdAt" > $3::timestamp`,
      [...new Set(pend.map((o) => o.clienteId))], [...new Set(pend.map((o) => o.produtoId))], new Date(Math.min(...pend.map((o) => new Date(o.ts).getTime()))));
    const cs = compras.map((c) => ({ clienteId: c.clienteId, produtoId: c.produtoId, ts: new Date(c.ts).getTime(), saleId: c.saleId }));
    for (const o of pend) {
      const saleId = R.virouVenda({ clienteId: o.clienteId, produtoId: o.produtoId, ts: new Date(o.ts).getTime() }, cs, cfg.janelaOfertaVendaDias);
      if (saleId) { o.vendaId = saleId; await db.$executeRawUnsafe(`UPDATE "OfertaDigital" SET "vendaId" = $2 WHERE id = $1 AND "vendaId" IS NULL`, o.id, saleId).catch(() => null); }
    }
  }
  return { n: ofs.length, viraram: ofs.filter((o) => o.vendaId).length };
}

// carrega e calcula um período
async function periodo(db, vend, de, ate, cfg, janelas) {
  await ensureSchema(db);
  const vendas = await vendasDoPeriodo(db, vend.id, de, ate);
  const [clientes, horas, camera, ofertas] = await Promise.all([
    clientesDasVendas(db, vendas), horasDoPeriodo(db, vend.id, de, ate), cameraDoPeriodo(db, vend, de, ate), ofertasDoPeriodo(db, vend.id, de, ate, cfg),
  ]);
  const ind = R.indicadores({ vendas, clientes, horas, camera, ofertas, janelas, de, ate }, cfg);
  return Object.assign(ind, { de, ate, camera: camera.ligada, horas });
}

async function janelasRecompra(db, vendedorId) {
  const cfg = recompra.config();
  return recompra.classify(await recompra.loadSales(db, { sellerIds: [vendedorId] }, cfg), cfg).windows;
}

// a tela inteira: mês atual × anterior (mesmos dias) + média dos meses fechados
async function avaliacao(db, vendedorId, { hoje = dados.hojeFortaleza() } = {}) {
  const cfg = await config(db);
  const vend = await vendedor(db, vendedorId);
  const P = R.periodos(hoje, cfg.mesesMedia);
  const janelas = await janelasRecompra(db, vend.id);
  const atual = await periodo(db, vend, P.atual.de, P.atual.ate, cfg, janelas);
  const anterior = await periodo(db, vend, P.anterior.de, P.anterior.ate, cfg, janelas);
  const fechados = [];
  for (const f of P.fechados) fechados.push(await periodo(db, vend, f.de, f.ate, cfg, janelas));
  return {
    vendedor: { id: vend.id, nome: vend.nome }, hoje, periodos: P,
    indicadores: R.comparar(atual, anterior, fechados),
    rotulos: { clientes: atual.camera ? 'Clientes atendidos' : 'Clientes que compraram' },
    camposCadastro: cfg.camposCadastro.map((c) => R.CAMPOS_CADASTRO[c]),
  };
}

// comparação com a equipe (só admin): média dos vendedores ativos das mesmas lojas, no mês atual
async function equipe(db, vendedorId, { hoje = dados.hojeFortaleza() } = {}) {
  const cfg = await config(db);
  const vend = await vendedor(db, vendedorId);
  const P = R.periodos(hoje, cfg.mesesMedia);
  const colegas = (await db.$queryRawUnsafe(`SELECT id FROM "User" WHERE role = 'seller' AND active = true AND ("storeId" = ANY($1::text[]) OR "storeIds" && $1::text[])`, vend.lojas)).map((x) => x.id);
  const res = [];
  for (const id of colegas) {
    const v = await vendedor(db, id).catch(() => null); if (!v) continue;
    res.push(await periodo(db, v, P.atual.de, P.atual.ate, cfg, await janelasRecompra(db, id)));
  }
  const ids = res.length ? res[0].lista.map((x) => x.id) : [];
  return {
    vendedores: res.length, de: P.atual.de, ate: P.atual.ate,
    media: ids.map((id) => {
      const vals = res.map((r) => R.numero(r.lista.find((x) => x.id === id))).filter((x) => x != null);
      const tipo = (res.map((r) => r.lista.find((x) => x.id === id)).find((x) => x && x.tipo) || {}).tipo || 'num1';
      return { id, media: vals.length ? require('../gestao/base/num').V(tipo, vals.reduce((s, x) => s + x, 0) / vals.length) : null, comDado: vals.length };
    }),
  };
}

// mapa de categorias para o Douglas conferir: categorias vendidas nos últimos 90 dias e o grupo de cada uma
async function mapaCategorias(db, { hoje = dados.hojeFortaleza() } = {}) {
  const cfg = await config(db);
  const rows = await db.$queryRawUnsafe(
    `SELECT COALESCE(p.category, i.category, '(sem categoria)') categoria, SUM(i.quantity)::int pecas FROM "SaleItem" i JOIN "Sale" s ON s.id = i."saleId"
     LEFT JOIN "Product" p ON p.id = i."productId" WHERE s.status = 'completed' AND ${DIA('s."createdAt"')} >= $1::date GROUP BY 1 ORDER BY 2 DESC`, dados.somaDias(hoje, -90));
  const marcas = await db.$queryRawUnsafe(
    `SELECT COALESCE(p.brand, i.brand, '(sem marca)') marca, COALESCE(p.category, i.category) categoria, SUM(i.quantity)::int pecas FROM "SaleItem" i JOIN "Sale" s ON s.id = i."saleId"
     LEFT JOIN "Product" p ON p.id = i."productId" WHERE s.status = 'completed' AND ${DIA('s."createdAt"')} >= $1::date GROUP BY 1, 2 ORDER BY 3 DESC`, dados.somaDias(hoje, -90));
  const roupas = marcas.filter((m) => R.grupoItem({ categoria: m.categoria }, cfg) === 'roupa').slice(0, 40)
    .map((m) => ({ marca: m.marca, pecas: Number(m.pecas) || 0, propria: R.ehMarcaPropria(m.marca, cfg) }));
  const NOME = { calcado: 'Calçado (tênis/chuteira)', meiaAcessorio: 'Meia / acessório', roupa: 'Roupa' };
  return { config: cfg, marcasRoupa: roupas, categorias: rows.map((r) => { const g = R.grupoItem({ categoria: r.categoria }, cfg); return { categoria: r.categoria, pecas: Number(r.pecas) || 0, grupo: g, grupoNome: g ? NOME[g] : 'Fora das contas' }; }) };
}

// ---------------------------------------------------------------- ofertas (item 2)
async function produtosParaOferta(db, vend, q) {
  const termo = String(q || '').trim();
  if (termo.length < 2) return { produtos: [] };
  const rows = await db.$queryRawUnsafe(
    `SELECT p.id, p.name, p.brand, p.price, p."promoPrice", p."imageUrl",
       (SELECT COALESCE(SUM(ss.stock), 0)::int FROM "StoreStock" ss JOIN "ProductSize" ps ON ps.id = ss."productSizeId" WHERE ps."productId" = p.id AND ss."storeId" = ANY($2::text[]) AND ss.stock > 0) est
     FROM "Product" p WHERE p.active = true AND p.price > 0 AND (p.name ILIKE $1 OR p.sku ILIKE $1 OR p.brand ILIKE $1)
     ORDER BY est DESC, p.name LIMIT 20`, '%' + termo.replace(/[%_]/g, '') + '%', vend.lojas.length ? vend.lojas : ['-']);
  return { produtos: rows.map((p) => ({ id: p.id, nome: p.name, marca: p.brand, preco: Number(p.promoPrice) > 0 && Number(p.promoPrice) < Number(p.price) ? Number(p.promoPrice) : Number(p.price),
    foto: /^https?:\/\//.test(p.imageUrl || '') ? p.imageUrl : null, estoqueLoja: Number(p.est) || 0 })) };
}

async function registrarOferta(db, vend, { clienteId, produtoId, base }) {
  await ensureSchema(db);
  const [cli] = await db.$queryRawUnsafe(`SELECT id, name, phone FROM "User" WHERE id = $1`, String(clienteId || ''));
  if (!cli) { const e = new Error('Cliente não encontrado.'); e.status = 404; throw e; }
  // só cliente da carteira dele (comprou com ele): o vendedor não abre o WhatsApp de qualquer pessoa
  const [daCarteira] = await db.$queryRawUnsafe(`SELECT 1 ok FROM "Sale" WHERE "sellerId" = $1 AND "customerUserId" = $2 AND status = 'completed' LIMIT 1`, vend.id, cli.id);
  if (!daCarteira) { const e = new Error('Cliente fora da sua carteira.'); e.status = 403; throw e; }
  const tel = String(cli.phone || '').replace(/\D/g, '');
  if (tel.length < 10) { const e = new Error('Cliente sem WhatsApp no cadastro.'); e.status = 400; throw e; }
  const [p] = await db.$queryRawUnsafe(`SELECT id, name, price, "promoPrice", "imageUrl" FROM "Product" WHERE id = $1 AND active = true`, String(produtoId || ''));
  if (!p) { const e = new Error('Produto não encontrado.'); e.status = 404; throw e; }
  const [loja] = vend.lojas.length ? await db.$queryRawUnsafe(`SELECT id, name FROM "Store" WHERE id = $1`, vend.lojas[0]) : [null];
  const preco = Number(p.promoPrice) > 0 && Number(p.promoPrice) < Number(p.price) ? Number(p.promoPrice) : Number(p.price);
  const [of] = await db.$queryRawUnsafe(`INSERT INTO "OfertaDigital" ("vendedorId", "clienteId", "produtoId", "lojaId") VALUES ($1, $2, $3, $4) RETURNING id, ts`,
    vend.id, cli.id, p.id, loja ? loja.id : null);
  const texto = R.mensagemOferta({ cliente: cli.name, vendedor: String(vend.nome || '').split(/\s+/)[0], loja: loja ? loja.name : null, produto: p.name, preco,
    link: (base || 'https://teniscash.com.br') + '/p/' + encodeURIComponent(p.id) });
  return { ofertaId: of.id, url: 'https://wa.me/' + (tel.startsWith('55') ? tel : '55' + tel) + '?text=' + encodeURIComponent(texto), texto };
}

// ---------------------------------------------------------------- reuniões (item 3)
const LER_REUNIAO = (r) => ({ id: r.id, data: dados.iso(r.data), mes: r.mes, indicadorEscolhido: r.indicadorEscolhido, metaValor: r.metaValor == null ? null : Number(r.metaValor),
  comoVaiFazer: r.comoVaiFazer, notaAdmin: r.notaAdmin, resultadoValor: r.resultadoValor == null ? null : Number(r.resultadoValor),
  periodoInicio: dados.iso(r.periodoInicio), periodoFim: dados.iso(r.periodoFim), criadoPor: r.criadoPor });

async function historico(db, vendedorId) {
  await ensureSchema(db);
  return (await db.$queryRawUnsafe(`SELECT * FROM "ReuniaoVendedor" WHERE "vendedorId" = $1 ORDER BY "data" DESC, "criadoEm" DESC`, vendedorId)).map(LER_REUNIAO);
}

// resultado de uma meta: valor do indicador no período da meta (até hoje, se ainda não acabou)
async function resultadoMeta(db, reuniao, { hoje = dados.hojeFortaleza() } = {}) {
  if (reuniao.periodoInicio > hoje) return null;
  const cfg = await config(db);
  const vend = await vendedor(db, reuniao.vendedorId || reuniao._vendedorId);
  const ate = reuniao.periodoFim < hoje ? reuniao.periodoFim : hoje;
  const p = await periodo(db, vend, reuniao.periodoInicio, ate, cfg, await janelasRecompra(db, vend.id));
  return R.numero(p.lista.find((x) => x.id === reuniao.indicadorEscolhido));
}

// a tela da reunião: números + a meta anterior com resultado e diferença + histórico
async function reuniao(db, vendedorId, { hoje = dados.hojeFortaleza() } = {}) {
  const hist = await historico(db, vendedorId);
  const anterior = hist.find((h) => h.mes < hoje.slice(0, 7)) || null;
  let metaAnterior = null;
  if (anterior) {
    const res = anterior.resultadoValor != null ? anterior.resultadoValor : await resultadoMeta(db, Object.assign({ vendedorId }, anterior), { hoje });
    metaAnterior = Object.assign({}, anterior, { resultado: res, diferenca: R.diferenca(res, anterior.metaValor), parcial: anterior.periodoFim >= hoje });
  }
  return { hoje, doMes: hist.find((h) => h.mes === hoje.slice(0, 7)) || null, metaAnterior, historico: hist, indicadoresMeta: R.INDICADORES_META };
}

async function salvarReuniao(db, vendedorId, b, quem, { hoje = dados.hojeFortaleza() } = {}) {
  await ensureSchema(db);
  await vendedor(db, vendedorId);
  const mes = hoje.slice(0, 7);
  const ja = await db.$queryRawUnsafe(`SELECT id FROM "ReuniaoVendedor" WHERE "vendedorId" = $1 AND "mes" = $2`, vendedorId, mes);
  const x = R.validarReuniao(b || {}, ja.length > 0);
  // fecha o resultado da meta anterior na hora da reunião nova
  const hist = await historico(db, vendedorId);
  // só grava o resultado de meta cujo mês já acabou (mês em andamento não fica congelado num valor parcial)
  for (const ant of hist.filter((h) => h.mes < mes && h.resultadoValor == null && h.periodoFim < hoje)) {
    const res = await resultadoMeta(db, Object.assign({ vendedorId }, ant), { hoje });
    if (res != null) await db.$executeRawUnsafe(`UPDATE "ReuniaoVendedor" SET "resultadoValor" = $2 WHERE id = $1`, ant.id, res);
  }
  const per = R.periodoDaMeta(hoje);
  try {
    const [r] = await db.$queryRawUnsafe(
      `INSERT INTO "ReuniaoVendedor" ("vendedorId", "data", "mes", "indicadorEscolhido", "metaValor", "comoVaiFazer", "notaAdmin", "periodoInicio", "periodoFim", "criadoPor")
       VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8::date, $9::date, $10) RETURNING *`,
      vendedorId, hoje, mes, x.indicadorEscolhido, x.metaValor, x.comoVaiFazer, x.notaAdmin, per.de, per.ate, quem || null);
    return LER_REUNIAO(r);
  } catch (e) {
    if (/duplicate|unique/i.test(e.message)) throw new R.ReuniaoInvalida('Um ponto por vez: este vendedor já escolheu um indicador neste mês.');
    throw e;
  }
}

// nota do Douglas pode ser completada depois, no mesmo mês
async function salvarNota(db, id, nota) {
  await ensureSchema(db);
  const [r] = await db.$queryRawUnsafe(`UPDATE "ReuniaoVendedor" SET "notaAdmin" = $2 WHERE id = $1 RETURNING *`, String(id), String(nota || '').trim().slice(0, 4000) || null);
  if (!r) { const e = new Error('Reunião não encontrada.'); e.status = 404; throw e; }
  return LER_REUNIAO(r);
}

// preço de tabela do item, gravado logo depois da venda (fora da transação: nunca trava a venda)
async function gravarPrecoTabela(db, saleId) {
  await ensureSchema(db);
  return db.$executeRawUnsafe(`UPDATE "SaleItem" i SET "precoTabela" = p.price FROM "Product" p
    WHERE i."saleId" = $1 AND p.id = i."productId" AND i."precoTabela" IS NULL AND p.price > 0`, saleId);
}

module.exports = {
  DDL, ensureSchema, config, salvarConfig, vendedor, vendedores, periodo, avaliacao, equipe, mapaCategorias,
  produtosParaOferta, registrarOferta, historico, reuniao, salvarReuniao, salvarNota, gravarPrecoTabela, janelasRecompra,
};
