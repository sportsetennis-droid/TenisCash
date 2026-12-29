// Seção 19 — Roteiro de vídeo do produto: banco e fluxo de geração.
// O deploy não roda prisma db push: as tabelas entram no boot, só de forma aditiva. Nada é apagado.
// As sensações do produto ficam numa tabela própria (ProdutoSensacao) para não mexer no model Product,
// como o Eixo faz com ProdutoEixo.
'use strict';

const codigo = require('../codigoDaqui'); // código paraibano (docs/narrativa-da-marca.md 2.9)
const crypto = require('crypto');
const R = require('./regras');
const IA = require('./ia');
const eixo = require('../eixo/banco');
const narrativa = require('../narrativa');
const { nuvemshopStockStoreIds } = require('../nuvemshopEligibility');

const DDL = [
  `CREATE TABLE IF NOT EXISTS "RoteiroConfig" ("id" TEXT NOT NULL DEFAULT 'main', "palavrasPorMinuto" INTEGER NOT NULL DEFAULT 150,
    "duracaoAlvoSegundos" INTEGER NOT NULL DEFAULT 35, "janelaVendasDias" INTEGER NOT NULL DEFAULT 7, "pesquisaMaxBuscas" INTEGER NOT NULL DEFAULT 5,
    "pesquisaValidadeDias" INTEGER NOT NULL DEFAULT 90, "parcelas" INTEGER NOT NULL DEFAULT 10, "parcelasSemJuros" BOOLEAN NOT NULL DEFAULT true,
    "updatedBy" TEXT, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "RoteiroConfig_pkey" PRIMARY KEY ("id"))`,
  `INSERT INTO "RoteiroConfig" ("id") VALUES ('main') ON CONFLICT DO NOTHING`,
  `CREATE TABLE IF NOT EXISTS "EsporteMarco" ("esporteId" TEXT NOT NULL, "eixo" TEXT NOT NULL, "texto" TEXT NOT NULL, "origem" TEXT NOT NULL DEFAULT 'PROPOSTA',
    "updatedBy" TEXT, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "EsporteMarco_pkey" PRIMARY KEY ("esporteId", "eixo"))`,
  `CREATE TABLE IF NOT EXISTS "MarcaDominio" ("marca" TEXT NOT NULL, "dominio" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MarcaDominio_pkey" PRIMARY KEY ("marca", "dominio"))`,
  `CREATE TABLE IF NOT EXISTS "ProdutoSensacao" ("productId" TEXT NOT NULL, "sensacoes" TEXT[] NOT NULL DEFAULT '{}', "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "ProdutoSensacao_pkey" PRIMARY KEY ("productId"))`,
  `CREATE TABLE IF NOT EXISTS "PesquisaProduto" ("id" TEXT NOT NULL, "produtoId" TEXT NOT NULL, "produtoEncontrado" BOOLEAN NOT NULL DEFAULT false,
    "modeloEncontrado" TEXT, "paraQueServe" TEXT[] NOT NULL DEFAULT '{}', "fatos" JSONB NOT NULL DEFAULT '[]', "alertas" TEXT[] NOT NULL DEFAULT '{}',
    "buscasUsadas" INTEGER, "modelo" TEXT, "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "PesquisaProduto_pkey" PRIMARY KEY ("id"))`,
  `CREATE INDEX IF NOT EXISTS "PesquisaProduto_produtoId_idx" ON "PesquisaProduto" ("produtoId", "criadoEm")`,
  `CREATE TABLE IF NOT EXISTS "RoteiroVideo" ("id" TEXT NOT NULL, "tipo" TEXT NOT NULL DEFAULT 'NARRADO', "produtoId" TEXT NOT NULL, "esporteId" TEXT, "eixo" TEXT,
    "pesquisaId" TEXT, "blocos" JSONB, "legenda" TEXT, "fichaJson" JSONB, "modelo" TEXT, "conferencia" JSONB, "alertas" TEXT[] NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'RASCUNHO', "criadoPor" TEXT, "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "aprovadoPor" TEXT, "aprovadoEm" TIMESTAMP(3), "gravadoPor" TEXT, "gravadoEm" TIMESTAMP(3),
    "lojaPostId" TEXT, "linkPost" TEXT, "postadoEm" TIMESTAMP(3), "visualizacoes" INTEGER, CONSTRAINT "RoteiroVideo_pkey" PRIMARY KEY ("id"))`,
  `CREATE INDEX IF NOT EXISTS "RoteiroVideo_produtoId_idx" ON "RoteiroVideo" ("produtoId")`,
  `CREATE INDEX IF NOT EXISTS "RoteiroVideo_status_idx" ON "RoteiroVideo" ("status")`,
];

// Item 3.4: domínio oficial das marcas que existem no cadastro (só as que eu sei com certeza; o admin completa).
const DOMINIOS_CONHECIDOS = {
  skechers: ['skechers.com.br', 'skechers.com'], adidas: ['adidas.com.br', 'adidas.com'], nike: ['nike.com.br', 'nike.com'],
  mizuno: ['mizuno.com.br'], asics: ['asics.com.br', 'asics.com'], olympikus: ['olympikus.com.br'], puma: ['puma.com'], fila: ['fila.com.br'],
  umbro: ['umbro.com.br'], penalty: ['penalty.com.br'], speedo: ['speedo.com.br'], hoka: ['hoka.com'], reebok: ['reebok.com.br', 'reebok.com'],
  converse: ['converse.com.br'], 'new balance': ['newbalance.com.br', 'newbalance.com'], 'under armour': ['underarmour.com.br', 'underarmour.com'],
  topper: ['topper.com.br'], joma: ['joma-sport.com'], salomon: ['salomon.com'], brooks: ['brooksrunning.com'], lupo: ['lupo.com.br'],
  oakley: ['oakley.com'], diadora: ['diadora.com'], kappa: ['kappa.com.br'], rainha: ['rainha.com.br'],
};

let pronto = null;
function ensureSchema(db) {
  if (!pronto) pronto = (async () => {
    await eixo.ensureSchema(db);
    for (const sql of DDL) await db.$executeRawUnsafe(sql);
    for (const m of R.marcosIniciais()) {
      await db.$executeRawUnsafe(`INSERT INTO "EsporteMarco" ("esporteId", "eixo", "texto", "origem", "updatedBy") VALUES ($1, $2, $3, $4, 'seed-secao-19')
        ON CONFLICT DO NOTHING`, m.esporteId, m.eixo, m.texto, m.origem);
    }
    const marcas = await db.$queryRawUnsafe(`SELECT DISTINCT btrim(brand) brand FROM "Product" WHERE active = true AND brand IS NOT NULL AND btrim(brand) <> ''`);
    for (const { brand } of marcas) {
      const doms = DOMINIOS_CONHECIDOS[R.semAcento(brand).trim()];
      for (const d of doms || []) await db.$executeRawUnsafe(`INSERT INTO "MarcaDominio" ("marca", "dominio") VALUES ($1, $2) ON CONFLICT DO NOTHING`, brand, d);
    }
  })().catch((e) => { pronto = null; throw e; });
  return pronto;
}

const erro = (status, msg) => Object.assign(new Error(msg), { status });

// ------------------------------------------------------------- config
async function config(db) {
  await ensureSchema(db);
  const r = (await db.$queryRawUnsafe(`SELECT * FROM "RoteiroConfig" WHERE "id" = 'main'`))[0] || {};
  return {
    palavrasPorMinuto: Number(r.palavrasPorMinuto) || 150, duracaoAlvoSegundos: Number(r.duracaoAlvoSegundos) || 35,
    janelaVendasDias: Number(r.janelaVendasDias) || 7, pesquisaMaxBuscas: Number(r.pesquisaMaxBuscas) || 5,
    pesquisaValidadeDias: Number(r.pesquisaValidadeDias) || 90, parcelas: r.parcelas == null ? 10 : Number(r.parcelas),
    parcelasSemJuros: r.parcelasSemJuros !== false, updatedBy: r.updatedBy || null, updatedAt: r.updatedAt || null,
    chaveIA: IA.iaConfigurada(), modelo: IA.modeloAtual(), ia: IA.estadoIA(),
  };
}
const FAIXAS = { palavrasPorMinuto: [60, 300], duracaoAlvoSegundos: [10, 180], janelaVendasDias: [1, 60], pesquisaMaxBuscas: [1, 10], pesquisaValidadeDias: [1, 365], parcelas: [0, 24] };
async function salvarConfig(db, b, quem) {
  const atual = await config(db);
  const novo = { ...atual };
  for (const [k, [min, max]] of Object.entries(FAIXAS)) {
    if (b[k] == null || b[k] === '') continue;
    const n = Number(b[k]);
    if (!Number.isInteger(n) || n < min || n > max) throw erro(400, `${k}: de ${min} a ${max}.`);
    novo[k] = n;
  }
  if (typeof b.parcelasSemJuros === 'boolean') novo.parcelasSemJuros = b.parcelasSemJuros;
  await db.$executeRawUnsafe(`UPDATE "RoteiroConfig" SET "palavrasPorMinuto" = $1, "duracaoAlvoSegundos" = $2, "janelaVendasDias" = $3, "pesquisaMaxBuscas" = $4,
    "pesquisaValidadeDias" = $5, "parcelas" = $6, "parcelasSemJuros" = $7, "updatedBy" = $8, "updatedAt" = CURRENT_TIMESTAMP WHERE "id" = 'main'`,
  novo.palavrasPorMinuto, novo.duracaoAlvoSegundos, novo.janelaVendasDias, novo.pesquisaMaxBuscas, novo.pesquisaValidadeDias, novo.parcelas, novo.parcelasSemJuros, quem);
  return config(db);
}

async function marcos(db) {
  await ensureSchema(db);
  return db.$queryRawUnsafe(`SELECT m.*, e."nome" esporte FROM "EsporteMarco" m LEFT JOIN "EixoEsporte" e ON e."id" = m."esporteId"
    ORDER BY e."ordem", m."esporteId", array_position(ARRAY['COMECAR','PRATICAR','PERFORMAR'], m."eixo")`);
}
async function salvarMarco(db, { esporteId, eixo: ex, texto } = {}, quem) {
  await ensureSchema(db);
  const t = String(texto || '').trim();
  if (!esporteId || !R.FASES.includes(ex) || !t || t.length > 80) throw erro(400, 'Informe esporte, fase e o marco (até 80 letras).');
  await db.$executeRawUnsafe(`INSERT INTO "EsporteMarco" ("esporteId", "eixo", "texto", "origem", "updatedBy") VALUES ($1, $2, $3, 'DOUGLAS', $4)
    ON CONFLICT ("esporteId", "eixo") DO UPDATE SET "texto" = $3, "origem" = 'DOUGLAS', "updatedBy" = $4, "updatedAt" = CURRENT_TIMESTAMP`, esporteId, ex, t, quem);
  return marcos(db);
}
async function dominios(db) {
  await ensureSchema(db);
  return db.$queryRawUnsafe(`SELECT "marca", "dominio" FROM "MarcaDominio" ORDER BY "marca", "dominio"`);
}
async function salvarDominio(db, { marca, dominio, remover } = {}) {
  await ensureSchema(db);
  const m = String(marca || '').trim(); const d = String(dominio || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
  if (!m || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) throw erro(400, 'Informe a marca e um domínio como marca.com.br.');
  if (remover) await db.$executeRawUnsafe(`DELETE FROM "MarcaDominio" WHERE "marca" = $1 AND "dominio" = $2`, m, d);
  else await db.$executeRawUnsafe(`INSERT INTO "MarcaDominio" ("marca", "dominio") VALUES ($1, $2) ON CONFLICT DO NOTHING`, m, d);
  return dominios(db);
}

// ------------------------------------------------------------- produto
async function buscarProdutos(db, q) {
  await ensureSchema(db);
  const t = String(q || '').trim();
  if (t.length < 2) return { produtos: [] };
  const like = '%' + t + '%';
  const rows = await db.$queryRawUnsafe(
    `SELECT p.id, p.name, p.brand, p.sku, p.price, p."imageUrl", COALESCE(pe."viver", false) viver, pe."esportePrincipalId" principal
     FROM "Product" p LEFT JOIN "ProdutoEixo" pe ON pe."productId" = p.id
     WHERE p.active = true AND (p.name ILIKE $1 OR p.sku ILIKE $1 OR EXISTS (SELECT 1 FROM "ProductSize" s WHERE s."productId" = p.id AND s.barcode = $2))
     ORDER BY (pe."esportePrincipalId" IS NOT NULL) DESC, p.name LIMIT 30`, like, t);
  const nomes = await eixo.nomesEsportes(db);
  return {
    produtos: rows.map((r) => ({ id: r.id, nome: r.name, marca: r.brand, ref: r.sku, preco: Number(r.price) || 0,
      foto: r.imageUrl && !String(r.imageUrl).startsWith('data:') ? r.imageUrl : null, viver: r.viver,
      esporte: r.principal ? nomes[r.principal] || r.principal : null })),
  };
}

async function sensacoes(db, produtoId) {
  const r = (await db.$queryRawUnsafe(`SELECT "sensacoes" FROM "ProdutoSensacao" WHERE "productId" = $1`, produtoId))[0];
  return r ? (r.sensacoes || []).filter(Boolean).slice(0, 3) : [];
}
async function salvarSensacoes(db, produtoId, lista, quem) {
  await ensureSchema(db);
  const s = (Array.isArray(lista) ? lista : []).map((x) => String(x || '').trim()).filter(Boolean);
  if (s.length > 3 || s.some((x) => x.length > 80)) throw erro(400, 'Até 3 sensações, cada uma com até 80 letras.');
  await db.$executeRawUnsafe(`INSERT INTO "ProdutoSensacao" ("productId", "sensacoes", "updatedBy") VALUES ($1, $2::text[], $3)
    ON CONFLICT ("productId") DO UPDATE SET "sensacoes" = $2::text[], "updatedBy" = $3, "updatedAt" = CURRENT_TIMESTAMP`, produtoId, s, quem);
  return { sensacoes: s };
}

// lojas Sports & Tennis da legenda: as que têm o produto em estoque; sem estoque por loja, todas (item 2.7).
const FORA_DA_LEGENDA = ['LOJA01', 'LOJA04']; // Baratão é outra empresa; Loja 04 é o e-commerce
// nomes oficiais das lojas (dono 2026-11-12, CLAUDE.md); o cadastro guarda "Loja 02 - Bessa"
const NOME_OFICIAL = {
  LOJA02: 'Sports & Tennis Praia do Bessa', LOJA03: 'Sports & Tennis Rainha da Borborema', LOJA05: 'Sports & Tennis Praia de Tambaú',
  LOJA06: 'Sports & Tennis Tambiá', LOJA07: 'Sports & Tennis Praia de Manaíra',
};
const nomeOficial = (l) => NOME_OFICIAL[String(l.code || '').toUpperCase()] || l.name;
async function lojasDoProduto(db, produtoId) {
  const ids = nuvemshopStockStoreIds();
  const lojas = await db.$queryRawUnsafe(`SELECT id, name, code, city FROM "Store" WHERE id = ANY($1::text[]) AND active = true AND NOT (code = ANY($2::text[])) ORDER BY code`, ids, FORA_DA_LEGENDA);
  const est = await db.$queryRawUnsafe(`SELECT ss."storeId", SUM(ss.stock)::int n FROM "StoreStock" ss JOIN "ProductSize" ps ON ps.id = ss."productSizeId"
    WHERE ps."productId" = $1 GROUP BY ss."storeId"`, produtoId);
  const com = new Set(est.filter((e) => e.n > 0).map((e) => e.storeId));
  const escolhidas = com.size ? lojas.filter((l) => com.has(l.id)) : lojas;
  return { lojas: (escolhidas.length ? escolhidas : lojas).map((l) => ({ id: l.id, nome: nomeOficial(l), cidade: l.city || (String(l.code).toUpperCase() === 'LOJA03' ? 'Campina Grande' : 'João Pessoa') })), porEstoque: com.size > 0 };
}

// Item 2.9: lugares daqui permitidos (os ativos da cidade das lojas do produto; duas cidades = cenário genérico) e expressões ativas
async function codigoDoRoteiro(db, cidades) {
  try {
    const cidade = codigo.cidadeDasLojas(cidades);
    const ls = await codigo.lugares(db, { soAtivos: true });
    const es = await codigo.expressoes(db, { soAtivos: true });
    return { cidade, permitidos: cidade ? ls.filter((l) => l.cidade === cidade) : [], expressoes: es };
  } catch (e) { console.error('[roteiro] código daqui:', e.message); return { cidade: null, permitidos: [], expressoes: [] }; }
}
function conferirTudo(json, ctx, cod) {
  const a = R.conferir(json, { ...ctx, lugaresPermitidos: cod.permitidos.map((l) => l.nome) });
  const campos = Object.fromEntries([...R.BLOCOS_IA, 'linha_legenda'].map((c) => [c, String((json || {})[c] || '')]));
  const b = codigo.conferirRoteiro(campos, { permitidos: cod.permitidos, expressoes: cod.expressoes });
  const erros = [...a.erros, ...b.erros.filter((e) => !a.erros.some((x) => x.erro === e.erro && x.campo === e.campo))];
  return { ok: erros.length === 0, erros, avisos: a.avisos };
}

async function carregarProduto(db, produtoId) {
  const p = (await db.$queryRawUnsafe(`SELECT id, name, brand, sku, category, subcategory, price, "shortDescription", "longDescription", active
    FROM "Product" WHERE id = $1`, String(produtoId || '')))[0];
  if (!p) throw erro(404, 'Produto não encontrado.');
  const ean = (await db.$queryRawUnsafe(`SELECT barcode FROM "ProductSize" WHERE "productId" = $1 AND barcode ~ '^[0-9]{8,14}$' ORDER BY size LIMIT 1`, p.id))[0];
  return { ...p, ean: ean ? ean.barcode : null };
}

// esporte, eixo e marco que o sistema decide sozinho (item 2)
async function decidir(db, produtoId) {
  const prod = await eixo.lerProduto(db, produtoId);
  if (prod && prod.viver) throw erro(422, 'Roteiro para produto de Viver ainda não definido.');
  if (!prod || !prod.principal) throw erro(422, 'O produto não tem esporte principal. Classifique em /admin/eixo antes.');
  const fases = prod.esportes[prod.principal] || [];
  const ex = R.eixoDoRoteiro(fases);
  if (!ex) throw erro(422, 'O esporte principal não tem fase marcada. Classifique em /admin/eixo antes.');
  const nomes = await eixo.nomesEsportes(db);
  const nome = nomes[prod.principal] || prod.principal;
  const m = (await db.$queryRawUnsafe(`SELECT "texto" FROM "EsporteMarco" WHERE "esporteId" = $1 AND "eixo" = $2`, prod.principal, ex))[0];
  return { esporteId: prod.principal, esporteNome: nome, eixo: ex, marco: m ? m.texto : R.marcoPadrao(prod.principal, ex, nome).texto };
}

function lerPesquisa(r) {
  return r ? { id: r.id, produtoEncontrado: r.produtoEncontrado, modeloEncontrado: r.modeloEncontrado, paraQueServe: r.paraQueServe || [],
    usos: (r.fatos && r.fatos.usos) || [], fatos: Array.isArray(r.fatos) ? r.fatos : (r.fatos && r.fatos.fatos) || [], alertas: r.alertas || [],
    buscasUsadas: r.buscasUsadas, modelo: r.modelo, criadoEm: r.criadoEm } : null;
}
async function pesquisaRecente(db, produtoId, dias) {
  const r = (await db.$queryRawUnsafe(`SELECT * FROM "PesquisaProduto" WHERE "produtoId" = $1 AND "criadoEm" >= NOW() - ($2 || ' days')::interval
    ORDER BY "criadoEm" DESC LIMIT 1`, produtoId, String(dias)))[0];
  return lerPesquisa(r);
}

// Item 3: pesquisa nova (com a busca na web) e grava. Falha → null (o roteiro sai sem dados técnicos).
async function pesquisarProduto(db, p, dec, cfg, cliente) {
  const doms = (await db.$queryRawUnsafe(`SELECT "dominio" FROM "MarcaDominio" WHERE lower("marca") = lower($1)`, String(p.brand || ''))).map((x) => x.dominio);
  let res;
  try {
    res = await IA.pesquisar({ nome: p.name, marca: p.brand, codigo: p.sku, ean: p.ean, categoria: p.category }, { cliente, maxBuscas: cfg.pesquisaMaxBuscas });
  } catch (e) {
    if (e instanceof IA.SemChave || e instanceof IA.SemCredito) throw e;
    console.error('[roteiro] pesquisa:', e.message);
    return null;
  }
  const av = R.avaliarPesquisa(res.bruto, { dominiosOficiais: doms, vistos: res.vistos, esporteId: dec.esporteId, esporteNome: dec.esporteNome });
  const id = crypto.randomUUID();
  await db.$executeRawUnsafe(`INSERT INTO "PesquisaProduto" ("id", "produtoId", "produtoEncontrado", "modeloEncontrado", "paraQueServe", "fatos", "alertas", "buscasUsadas", "modelo")
    VALUES ($1, $2, $3, $4, $5::text[], $6::jsonb, $7::text[], $8, $9)`, id, p.id, av.produtoEncontrado, av.modeloEncontrado, av.paraQueServe,
  JSON.stringify({ fatos: av.fatos, usos: av.usos }), av.alertas, res.buscasUsadas, res.modelo);
  return { id, ...av, buscasUsadas: res.buscasUsadas, modelo: res.modelo, criadoEm: new Date() };
}

function cadastroTexto(p) {
  const limpa = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return [limpa(p.shortDescription), limpa(p.longDescription)].filter(Boolean).join(' ').slice(0, 1500);
}
async function marcasDoCadastro(db) {
  return (await db.$queryRawUnsafe(`SELECT DISTINCT btrim(brand) b FROM "Product" WHERE active = true AND brand IS NOT NULL`)).map((r) => r.b).filter(Boolean);
}
// marcas que são palavra comum em português não entram na busca de "outra marca"
const MARCAS_PALAVRA = new Set(['fila', 'rainha', 'vitoria', 'impacto', 'leader', 'army', 'hope', 'top', 'vollo', 'caju brasil', 'meta', 'atama', 'evoke', 'n1']);

// Item 4: gera (ou regera) o roteiro. opcoes: { pesquisarDeNovo, roteiroId, quem, cliente }
// Primeira etapa da tela ("Pesquisando o produto…"): reaproveita a pesquisa válida ou faz uma nova.
async function prepararPesquisa(db, produtoId, { pesquisarDeNovo = false, cliente = null } = {}) {
  await ensureSchema(db);
  if (!cliente && !IA.iaConfigurada()) throw new IA.SemChave();
  const cfg = await config(db);
  const p = await carregarProduto(db, produtoId);
  const dec = await decidir(db, p.id);
  if (!pesquisarDeNovo) {
    const r = await pesquisaRecente(db, p.id, cfg.pesquisaValidadeDias);
    if (r) return { pesquisa: r, reaproveitada: true, falhou: false };
  }
  const nova = await pesquisarProduto(db, p, dec, cfg, cliente);
  return { pesquisa: nova, reaproveitada: false, falhou: !nova };
}

async function gerar(db, produtoId, { pesquisarDeNovo = false, semPesquisa = false, roteiroId = null, quem = null, cliente = null } = {}) {
  await ensureSchema(db);
  if (!cliente && !IA.iaConfigurada()) throw new IA.SemChave();
  const cfg = await config(db);
  const p = await carregarProduto(db, produtoId);
  const dec = await decidir(db, p.id);
  if (!(Number(p.price) > 0)) throw erro(422, 'O produto está sem preço de venda.');
  const anterior = roteiroId ? await lerRoteiro(db, roteiroId) : null;
  if (anterior && (anterior.produtoId !== p.id || anterior.status !== 'RASCUNHO')) throw erro(409, 'Só dá para gerar de novo um rascunho do mesmo produto.');

  // 1) pesquisa (reaproveita por pesquisaValidadeDias)
  const alertas = [];
  let pesq = pesquisarDeNovo || semPesquisa ? null : await pesquisaRecente(db, p.id, cfg.pesquisaValidadeDias);
  if (semPesquisa) alertas.push('A pesquisa falhou. O roteiro saiu sem dados técnicos.');
  else if (!pesq) {
    pesq = await pesquisarProduto(db, p, dec, cfg, cliente);
    if (!pesq) alertas.push('A pesquisa falhou. O roteiro saiu sem dados técnicos.');
  }
  if (pesq) alertas.push(...pesq.alertas);

  // 2) ficha (sem nome, marca, preço e lojas)
  const sens = await sensacoes(db, p.id);
  const cadastro = cadastroTexto(p);
  const fic = R.ficha({ esporteNome: dec.esporteNome, eixo: dec.eixo, marco: dec.marco, produtoTipo: R.tipoProduto(p.category, p.name), pesquisa: pesq, cadastro, sensacoes: sens });
  const lj = await lojasDoProduto(db, p.id);
  const cod = await codigoDoRoteiro(db, lj.lojas.map((l) => l.cidade));
  if (cod.permitidos.length) fic.lugares_daqui = cod.permitidos.map((l) => l.nome.replace(/\s*\(.*?\)\s*/g, ' ').trim());
  if (cod.expressoes.length) fic.expressoes_daqui = cod.expressoes.map((e) => `${e.expressao} (${e.significado})`);

  // 3) escrita + conferência; reprovada → uma nova tentativa com a lista de erros
  const marcas = (await marcasDoCadastro(db)).filter((m) => !MARCAS_PALAVRA.has(R.semAcento(m).trim()));
  const ctx = { marco: dec.marco, fatosConfirmados: fic.fatos_confirmados, cadastro, sensacoes: sens, marcas };
  let esc = await IA.escrever(fic, { cliente });
  let conf = conferirTudo(esc.json, ctx, cod);
  let tentativas = 1;
  if (!conf.ok) { esc = await IA.escrever(fic, { cliente, erros: conf.erros }); conf = conferirTudo(esc.json, ctx, cod); tentativas = 2; }

  // 4) montagem
  const frases = await narrativa.listarFrases(db);
  const nomeMarca = narrativa.MARCAS[narrativa.ST].nome;
  const parc = cfg.parcelas > 1 ? cfg.parcelas : 0;
  const ia = esc.json; const tom = ia.tomadas || {};
  const textos = {
    conexao: R.conexao(dec.marco), empatia: frases.empatia, cena: ia.cena, dificuldade: ia.dificuldade, prazer: ia.prazer, ganho_social: ia.ganho_social,
    oferta: R.oferta({ nome: p.name, preco: p.price, parcelas: parc, semJuros: parc > 1 && cfg.parcelasSemJuros, marca: nomeMarca }), chamada: frases.chamada,
  };
  const blocos = Object.fromEntries(R.BLOCOS.map((b) => [b, { titulo: R.TITULO[b], texto: String(textos[b] || ''), tomada: String(tom[b] || ''), ia: R.BLOCOS_IA.includes(b) }]));
  const legenda = R.legenda({ conexao: textos.conexao, linhaLegenda: ia.linha_legenda, plano: frases.plano, chamada: frases.chamada,
    lojas: lj.lojas.map((l) => l.nome), cidades: lj.lojas.map((l) => l.cidade), esporteNome: dec.esporteNome });
  const dur = R.duracao(blocos, cfg);
  if (dur.longo) alertas.push(`Roteiro longo: ${dur.segundos} segundos estimados (alvo ${dur.alvo}).`);
  const conferencia = { ...conf, tentativas, duracao: dur, linhaLegenda: ia.linha_legenda || '', lojasPorEstoque: lj.porEstoque, cidadeDaqui: cod.cidade, lugaresDaqui: fic.lugares_daqui || [] };
  const fichaJson = { ficha: fic, oferta: { preco: Number(p.price), parcelas: parc, semJuros: parc > 1 && cfg.parcelasSemJuros } };

  const id = anterior ? anterior.id : crypto.randomUUID();
  const args = [id, p.id, dec.esporteId, dec.eixo, pesq ? pesq.id : null, JSON.stringify(blocos), legenda, JSON.stringify(fichaJson), esc.modelo, JSON.stringify(conferencia), [...new Set(alertas)], quem];
  if (anterior) {
    await db.$executeRawUnsafe(`UPDATE "RoteiroVideo" SET "produtoId" = $2, "esporteId" = $3, "eixo" = $4, "pesquisaId" = $5, "blocos" = $6::jsonb, "legenda" = $7,
      "fichaJson" = $8::jsonb, "modelo" = $9, "conferencia" = $10::jsonb, "alertas" = $11::text[], "criadoPor" = $12, "criadoEm" = CURRENT_TIMESTAMP WHERE "id" = $1`, ...args);
  } else {
    await db.$executeRawUnsafe(`INSERT INTO "RoteiroVideo" ("id", "tipo", "produtoId", "esporteId", "eixo", "pesquisaId", "blocos", "legenda", "fichaJson", "modelo", "conferencia", "alertas", "status", "criadoPor")
      VALUES ($1, 'NARRADO', $2, $3, $4, $5, $6::jsonb, $7, $8::jsonb, $9, $10::jsonb, $11::text[], 'RASCUNHO', $12)`, ...args);
  }
  return detalhe(db, id, { admin: true });
}

// ------------------------------------------------------------- leitura
async function lerRoteiro(db, id) {
  return (await db.$queryRawUnsafe(`SELECT * FROM "RoteiroVideo" WHERE "id" = $1`, String(id || '')))[0] || null;
}
async function detalhe(db, id, { admin = false } = {}) {
  await ensureSchema(db);
  const r = await lerRoteiro(db, id);
  if (!r || (!admin && r.status === 'RASCUNHO')) throw erro(404, 'Roteiro não encontrado.');
  const p = (await db.$queryRawUnsafe(`SELECT id, name, brand, sku, price, "imageUrl" FROM "Product" WHERE id = $1`, r.produtoId))[0] || {};
  const pesq = r.pesquisaId ? lerPesquisa((await db.$queryRawUnsafe(`SELECT * FROM "PesquisaProduto" WHERE "id" = $1`, r.pesquisaId))[0]) : null;
  const nomes = await eixo.nomesEsportes(db);
  const loja = r.lojaPostId ? (await db.$queryRawUnsafe(`SELECT name FROM "Store" WHERE id = $1`, r.lojaPostId))[0] : null;
  return {
    id: r.id, tipo: r.tipo, status: r.status, produto: { id: p.id, nome: p.name, marca: p.brand, ref: p.sku, preco: Number(p.price) || 0,
      foto: p.imageUrl && !String(p.imageUrl).startsWith('data:') ? p.imageUrl : null },
    esporte: r.esporteId ? nomes[r.esporteId] || r.esporteId : null, eixo: r.eixo, blocos: r.blocos, legenda: r.legenda,
    conferencia: admin ? r.conferencia : null, alertas: admin ? r.alertas || [] : [], pesquisa: admin ? pesq : null, ficha: admin ? r.fichaJson : null,
    modelo: r.modelo, criadoPor: r.criadoPor, criadoEm: r.criadoEm, aprovadoPor: r.aprovadoPor, aprovadoEm: r.aprovadoEm,
    gravadoPor: r.gravadoPor, gravadoEm: r.gravadoEm, lojaPost: loja ? loja.name : null, lojaPostId: r.lojaPostId, linkPost: r.linkPost,
    postadoEm: r.postadoEm, visualizacoes: r.visualizacoes,
  };
}
async function listar(db, { admin = false, status = null, produtoId = null } = {}) {
  await ensureSchema(db);
  const where = []; const args = [];
  if (!admin) where.push(`r."status" <> 'RASCUNHO'`);
  if (status) { args.push(String(status)); where.push(`r."status" = $${args.length}`); }
  if (produtoId) { args.push(String(produtoId)); where.push(`r."produtoId" = $${args.length}`); }
  const rows = await db.$queryRawUnsafe(`SELECT r."id", r."tipo", r."status", r."eixo", r."esporteId", r."criadoEm", r."aprovadoEm", r."gravadoEm", r."gravadoPor", r."postadoEm",
      r."conferencia"->>'ok' ok, p.name, p.brand, p."imageUrl"
    FROM "RoteiroVideo" r LEFT JOIN "Product" p ON p.id = r."produtoId" ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY r."criadoEm" DESC LIMIT 200`, ...args);
  const nomes = await eixo.nomesEsportes(db);
  return {
    roteiros: rows.map((r) => ({ id: r.id, tipo: r.tipo, status: r.status, eixo: r.eixo, esporte: r.esporteId ? nomes[r.esporteId] || r.esporteId : null,
      produto: r.name, marca: r.brand, foto: r.imageUrl && !String(r.imageUrl).startsWith('data:') ? r.imageUrl : null,
      criadoEm: r.criadoEm, aprovadoEm: r.aprovadoEm, gravadoEm: r.gravadoEm, gravadoPor: r.gravadoPor, postadoEm: r.postadoEm, conferido: admin ? r.ok === 'true' : undefined })),
  };
}

// ------------------------------------------------------------- edição e situação
// Editar: só os blocos 3 a 6 e a legenda. A conferência roda de novo; reprovado desliga o Aprovar.
async function editar(db, id, body, quem) {
  await ensureSchema(db);
  const r = await lerRoteiro(db, id);
  if (!r) throw erro(404, 'Roteiro não encontrado.');
  if (r.tipo !== 'NARRADO' || r.status !== 'RASCUNHO') throw erro(409, 'Só dá para editar rascunho.');
  const blocos = r.blocos || {};
  for (const b of R.BLOCOS_IA) if (body[b] != null) blocos[b] = { ...blocos[b], texto: String(body[b]).trim() };
  const legenda = body.legenda != null ? String(body.legenda) : r.legenda;
  const f = (r.fichaJson && r.fichaJson.ficha) || {};
  const sens = f.sensacoes || [];
  const marcas = (await marcasDoCadastro(db)).filter((m) => !MARCAS_PALAVRA.has(R.semAcento(m).trim()));
  const linha = body.linha_legenda != null ? String(body.linha_legenda) : ((r.conferencia && r.conferencia.linhaLegenda) || ' ');
  const tomadas = Object.fromEntries(R.BLOCOS.map((b) => [b, (blocos[b] && blocos[b].tomada) || '']));
  const lj = await lojasDoProduto(db, r.produtoId);
  const cod = await codigoDoRoteiro(db, lj.lojas.map((l) => l.cidade));
  const conf = conferirTudo({ ...Object.fromEntries(R.BLOCOS_IA.map((b) => [b, blocos[b] && blocos[b].texto])), linha_legenda: linha, tomadas },
    { marco: f.marco || '', fatosConfirmados: f.fatos_confirmados || [], cadastro: f.produto_cadastro || '', sensacoes: sens, marcas }, cod);
  const leg = R.conferirLegenda(legenda);
  const cfg = await config(db);
  const dur = R.duracao(blocos, cfg);
  const conferencia = { ok: conf.ok && leg.ok, erros: [...conf.erros, ...leg.erros], avisos: conf.avisos, tentativas: (r.conferencia && r.conferencia.tentativas) || 1,
    duracao: dur, linhaLegenda: linha, editadoPor: quem, lojasPorEstoque: r.conferencia && r.conferencia.lojasPorEstoque };
  const alertas = (r.alertas || []).filter((a) => !/^Roteiro longo/.test(a));
  if (dur.longo) alertas.push(`Roteiro longo: ${dur.segundos} segundos estimados (alvo ${dur.alvo}).`);
  await db.$executeRawUnsafe(`UPDATE "RoteiroVideo" SET "blocos" = $2::jsonb, "legenda" = $3, "conferencia" = $4::jsonb, "alertas" = $5::text[] WHERE "id" = $1`,
    id, JSON.stringify(blocos), legenda, JSON.stringify(conferencia), alertas);
  return detalhe(db, id, { admin: true });
}
async function aprovar(db, id, quem) {
  await ensureSchema(db);
  const r = await lerRoteiro(db, id);
  if (!r) throw erro(404, 'Roteiro não encontrado.');
  if (r.status !== 'RASCUNHO') throw erro(409, 'Este roteiro já foi aprovado.');
  if (!r.conferencia || r.conferencia.ok !== true) throw erro(409, 'O roteiro tem erros na conferência. Corrija antes de aprovar.');
  await db.$executeRawUnsafe(`UPDATE "RoteiroVideo" SET "status" = 'APROVADO', "aprovadoPor" = $2, "aprovadoEm" = CURRENT_TIMESTAMP WHERE "id" = $1`, id, quem);
  return detalhe(db, id, { admin: true });
}
async function gravado(db, id, quem, admin) {
  await ensureSchema(db);
  const r = await lerRoteiro(db, id);
  if (!r || r.status === 'RASCUNHO') throw erro(404, 'Roteiro não encontrado.');
  if (r.status === 'APROVADO') await db.$executeRawUnsafe(`UPDATE "RoteiroVideo" SET "status" = 'GRAVADO', "gravadoPor" = $2, "gravadoEm" = CURRENT_TIMESTAMP WHERE "id" = $1`, id, quem);
  return detalhe(db, id, { admin });
}
async function excluirRascunho(db, id) {
  await ensureSchema(db);
  const r = await lerRoteiro(db, id);
  if (!r || r.status !== 'RASCUNHO') throw erro(409, 'Só rascunho pode ser descartado.');
  await db.$executeRawUnsafe(`DELETE FROM "RoteiroVideo" WHERE "id" = $1 AND "status" = 'RASCUNHO'`, id);
  return { ok: true };
}

// ------------------------------------------------------------- medir (item 5)
function lerPost(b) {
  const link = String(b.linkPost || '').trim();
  if (!/^https?:\/\/\S+$/.test(link)) throw erro(400, 'Cole o link do post.');
  const data = new Date(String(b.postadoEm || ''));
  if (Number.isNaN(data.getTime())) throw erro(400, 'Informe a data do post.');
  if (!b.lojaPostId) throw erro(400, 'Informe a loja que postou.');
  const v = b.visualizacoes === '' || b.visualizacoes == null ? null : Number(b.visualizacoes);
  if (v != null && (!Number.isInteger(v) || v < 0)) throw erro(400, 'Visualizações: número inteiro.');
  return { link, data, loja: String(b.lojaPostId), v };
}
async function registrarPost(db, id, b) {
  await ensureSchema(db);
  const r = await lerRoteiro(db, id);
  if (!r || r.status === 'RASCUNHO') throw erro(409, 'Registre o post de um roteiro aprovado.');
  const x = lerPost(b);
  await db.$executeRawUnsafe(`UPDATE "RoteiroVideo" SET "status" = 'POSTADO', "linkPost" = $2, "postadoEm" = $3, "lojaPostId" = $4, "visualizacoes" = $5 WHERE "id" = $1`,
    id, x.link, x.data, x.loja, x.v);
  return detalhe(db, id, { admin: true });
}
async function registrarNormal(db, b) {
  await ensureSchema(db);
  const p = await carregarProduto(db, b.produtoId);
  const x = lerPost(b);
  const id = crypto.randomUUID();
  await db.$executeRawUnsafe(`INSERT INTO "RoteiroVideo" ("id", "tipo", "produtoId", "status", "linkPost", "postadoEm", "lojaPostId", "visualizacoes", "criadoPor")
    VALUES ($1, 'NORMAL', $2, 'POSTADO', $3, $4, $5, $6, $7)`, id, p.id, x.link, x.data, x.loja, x.v, b.quem || null);
  return detalhe(db, id, { admin: true });
}
async function vendasNaJanela(db, produtoId, lojaId, inicio, fim) {
  const r = (await db.$queryRawUnsafe(`SELECT COALESCE(SUM(i.quantity), 0)::int n FROM "SaleItem" i JOIN "Sale" s ON s.id = i."saleId"
    WHERE i."productId" = $1 AND s."storeId" = $2 AND s."createdAt" >= $3 AND s."createdAt" < $4 AND COALESCE(s."status", '') NOT IN ('canceled', 'cancelled')`,
  produtoId, lojaId, inicio, fim))[0];
  return r ? r.n : 0;
}
async function resultados(db) {
  await ensureSchema(db);
  const cfg = await config(db);
  const dia = 24 * 3600 * 1000; const jan = cfg.janelaVendasDias * dia;
  const rows = await db.$queryRawUnsafe(`SELECT r."id", r."tipo", r."produtoId", r."lojaPostId", r."postadoEm", r."visualizacoes", r."linkPost", p.name, st.name loja
    FROM "RoteiroVideo" r LEFT JOIN "Product" p ON p.id = r."produtoId" LEFT JOIN "Store" st ON st.id = r."lojaPostId"
    WHERE r."postadoEm" IS NOT NULL AND r."lojaPostId" IS NOT NULL ORDER BY r."postadoEm" DESC LIMIT 200`);
  const out = [];
  for (const r of rows) {
    const t = new Date(r.postadoEm).getTime();
    const antes = await vendasNaJanela(db, r.produtoId, r.lojaPostId, new Date(t - jan), new Date(t));
    const fechou = Date.now() >= t + jan;
    const depois = await vendasNaJanela(db, r.produtoId, r.lojaPostId, new Date(t), new Date(t + jan));
    out.push({ id: r.id, tipo: r.tipo, produto: r.name, loja: r.loja, postadoEm: r.postadoEm, visualizacoes: r.visualizacoes, linkPost: r.linkPost,
      vendas: R.comparar(antes, depois), janelaFechada: fechou });
  }
  return { janelaDias: cfg.janelaVendasDias, aviso: 'Indicador, não prova: outras coisas mudam na mesma semana.', resultados: out };
}
async function lojas(db) {
  const ids = nuvemshopStockStoreIds();
  return (await db.$queryRawUnsafe(`SELECT id, name, code FROM "Store" WHERE id = ANY($1::text[]) AND active = true ORDER BY code`, ids)).map((l) => ({ id: l.id, nome: nomeOficial(l) }));
}

module.exports = {
  DDL, ensureSchema, config, salvarConfig, marcos, salvarMarco, dominios, salvarDominio, buscarProdutos, sensacoes, salvarSensacoes, lojasDoProduto,
  decidir, prepararPesquisa, gerar, detalhe, listar, editar, aprovar, gravado, excluirRascunho, registrarPost, registrarNormal, resultados, lojas, DOMINIOS_CONHECIDOS,
};
