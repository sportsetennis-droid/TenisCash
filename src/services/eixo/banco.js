// Eixo do Esporte (seção 18) — banco. O deploy não roda prisma db push: as tabelas entram no
// boot, só de forma aditiva (CREATE TABLE / ADD COLUMN IF NOT EXISTS). Nada é apagado.
// O eixo do produto fica numa tabela própria (ProdutoEixo) para não mexer no model Product.
'use strict';

const R = require('./regras');

const TZ = 'America/Fortaleza';
const DIA = (col) => `((${col} AT TIME ZONE 'UTC') AT TIME ZONE '${TZ}')::date`;
const iso = (v) => (v == null ? null : (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10)));
const hojeFortaleza = (now = new Date()) => new Date(now.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const ESPORTE = `NULLIF(btrim(p."aiContext"->'classification'->>'modality'), '')`;
const CLIENTE = `COALESCE(s."customerUserId", 'c:' || s."clientId")`;
const CONTATOS_INICIANTE = [7, 21, 45, 80]; // seção 17, parte B

const DDL = [
  `CREATE TABLE IF NOT EXISTS "ProdutoEixo" ("productId" TEXT NOT NULL, "eixos" TEXT[] NOT NULL DEFAULT '{}',
    "updatedBy" TEXT, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "ProdutoEixo_pkey" PRIMARY KEY ("productId"))`,
  `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ProdutoEixo_eixos_validos') THEN
    ALTER TABLE "ProdutoEixo" ADD CONSTRAINT "ProdutoEixo_eixos_validos" CHECK ("eixos" <@ ARRAY['VIVER','COMECAR','PRATICAR','PERFORMAR']::text[]
      AND NOT ('VIVER' = ANY("eixos") AND "eixos" && ARRAY['COMECAR','PRATICAR','PERFORMAR']::text[])); END IF; END $$`,
  `CREATE TABLE IF NOT EXISTS "EixoCriterio" ("esporte" TEXT NOT NULL, "texto" TEXT NOT NULL, "atualizadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoPor" TEXT, CONSTRAINT "EixoCriterio_pkey" PRIMARY KEY ("esporte"))`,
  `CREATE TABLE IF NOT EXISTS "EixoConfig" ("id" TEXT NOT NULL DEFAULT 'main', "nivelPrazoDias" INTEGER NOT NULL DEFAULT 180,
    "testeSemanas" INTEGER NOT NULL DEFAULT 4, "etiquetaCorAcesa" TEXT NOT NULL DEFAULT '#E5571E', "etiquetaCorApagada" TEXT NOT NULL DEFAULT '#9A9A9A',
    "etiquetaVersao" TEXT NOT NULL DEFAULT 'completo', "updatedBy" TEXT, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EixoConfig_pkey" PRIMARY KEY ("id"))`,
  `INSERT INTO "EixoConfig" ("id") VALUES ('main') ON CONFLICT DO NOTHING`,
  `CREATE TABLE IF NOT EXISTS "VendaEixo" ("saleId" TEXT NOT NULL, "eixoPessoa" TEXT, "paraPropriaPessoa" BOOLEAN, "esporte" TEXT,
    "aceiteWhatsapp" BOOLEAN, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "VendaEixo_pkey" PRIMARY KEY ("saleId"))`,
  `CREATE TABLE IF NOT EXISTS "EixoIniciante" ("id" TEXT NOT NULL DEFAULT gen_random_uuid()::text, "saleId" TEXT NOT NULL, "lojaId" TEXT,
    "vendedorId" TEXT, "clienteId" TEXT, "esporte" TEXT, "aceite" BOOLEAN, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EixoIniciante_pkey" PRIMARY KEY ("id"))`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "EixoIniciante_saleId_key" ON "EixoIniciante" ("saleId")`,
  `CREATE TABLE IF NOT EXISTS "EixoIniciante_contato" ("id" TEXT NOT NULL DEFAULT gen_random_uuid()::text, "inicianteId" TEXT NOT NULL,
    "dia" INTEGER NOT NULL, "previstoEm" DATE NOT NULL, "feitoEm" TIMESTAMP(3), "feitoPor" TEXT, CONSTRAINT "EixoIniciante_contato_pkey" PRIMARY KEY ("id"))`,
  `CREATE INDEX IF NOT EXISTS "EixoIniciante_contato_inicianteId_idx" ON "EixoIniciante_contato" ("inicianteId")`,
  `CREATE TABLE IF NOT EXISTS "SinalDesistencia" ("id" TEXT NOT NULL DEFAULT gen_random_uuid()::text, "clienteId" TEXT NOT NULL, "lojaId" TEXT,
    "vendedorId" TEXT, "vendaViverId" TEXT, "ultimaVendaFaseId" TEXT, "esporte" TEXT, "motivo" TEXT,
    "detectadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "resposta" TEXT, "respondidoEm" TIMESTAMP(3), "respondidoPor" TEXT,
    "recomecouEm" TIMESTAMP(3), CONSTRAINT "SinalDesistencia_pkey" PRIMARY KEY ("id"))`,
  // um sinal aberto por cliente: novo sinal só depois de o anterior ter resposta
  `CREATE UNIQUE INDEX IF NOT EXISTS "SinalDesistencia_aberto_key" ON "SinalDesistencia" ("clienteId") WHERE "resposta" IS NULL OR "resposta" = 'SEM_RESPOSTA'`,
  `CREATE INDEX IF NOT EXISTS "SinalDesistencia_lojaId_idx" ON "SinalDesistencia" ("lojaId")`,
  // ---- Seção 18.1: eixo por esporte
  `CREATE TABLE IF NOT EXISTS "EixoEsporte" ("id" TEXT NOT NULL, "nome" TEXT NOT NULL, "descricao" TEXT, "ordem" INTEGER NOT NULL DEFAULT 0,
    "ativo" BOOLEAN NOT NULL DEFAULT true, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedBy" TEXT,
    CONSTRAINT "EixoEsporte_pkey" PRIMARY KEY ("id"))`,
  `CREATE TABLE IF NOT EXISTS "ProdutoEsporteEixo" ("productId" TEXT NOT NULL, "esporteId" TEXT NOT NULL, "eixos" TEXT[] NOT NULL,
    "updatedBy" TEXT, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "ProdutoEsporteEixo_pkey" PRIMARY KEY ("productId", "esporteId"))`,
  `CREATE INDEX IF NOT EXISTS "ProdutoEsporteEixo_esporteId_idx" ON "ProdutoEsporteEixo" ("esporteId")`,
  `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ProdutoEsporteEixo_so_fases') THEN
    ALTER TABLE "ProdutoEsporteEixo" ADD CONSTRAINT "ProdutoEsporteEixo_so_fases" CHECK (cardinality("eixos") > 0 AND "eixos" <@ ARRAY['COMECAR','PRATICAR','PERFORMAR']::text[]); END IF; END $$`,
  `ALTER TABLE "ProdutoEixo" ADD COLUMN IF NOT EXISTS "esportePrincipalId" TEXT`,
  `ALTER TABLE "ProdutoEixo" ADD COLUMN IF NOT EXISTS "viver" BOOLEAN NOT NULL DEFAULT false`,
  `ALTER TABLE "ProdutoEixo" ADD COLUMN IF NOT EXISTS "fasesSemEsporte" TEXT[]`,
  `ALTER TABLE "VendaEixo" ADD COLUMN IF NOT EXISTS "esporteId" TEXT`,
];

// Seção 18.1, item 1.2: lista inicial (editável pelo admin). Academia e musculação separados (Decisão do
// Douglas); futebol de campo, society e futsal separados (proposta do Claude; o Douglas pode juntar).
const ESPORTES_INICIAIS = [
  ['corrida', 'Corrida'], ['caminhada', 'Caminhada'],
  ['academia', 'Academia', 'Treino leve, para se movimentar: esteira, aparelho, peso leve e aula.'],
  ['musculacao', 'Musculação', 'Treino de força, com carga pesada, que pede estabilidade.'],
  ['futebol-de-campo', 'Futebol de campo'], ['society', 'Society'], ['futsal', 'Futsal'], ['beach-tennis', 'Beach tennis'],
  ['tenis', 'Tênis'], ['volei', 'Vôlei'], ['basquete', 'Basquete'], ['ciclismo', 'Ciclismo'], ['volei-de-praia', 'Vôlei de praia'],
  ['futevolei', 'Futevôlei'], ['treino-funcional', 'Treino funcional'], ['crossfit', 'Crossfit'], ['yoga', 'Yoga'], ['natacao', 'Natação'],
];
// Seção 18.1, item 7 (migração): produto com fase marcada antes do eixo por esporte vai para a fila
// "sem esporte principal" com as fases guardadas; Viver vira viver = true. A coluna "eixos" passa a
// guardar os eixos do esporte principal (faixa da parede, etiqueta e relatórios). Nada é apagado.
const MIGRACAO = [
  `UPDATE "ProdutoEixo" SET "viver" = true WHERE 'VIVER' = ANY("eixos") AND "viver" = false`,
  `UPDATE "ProdutoEixo" pe SET "fasesSemEsporte" = (SELECT array_agg(x ORDER BY array_position(ARRAY['COMECAR','PRATICAR','PERFORMAR'], x)) FROM unnest(pe."eixos") x WHERE x <> 'VIVER')
    WHERE pe."esportePrincipalId" IS NULL AND pe."fasesSemEsporte" IS NULL AND pe."eixos" && ARRAY['COMECAR','PRATICAR','PERFORMAR']::text[]
      AND NOT EXISTS (SELECT 1 FROM "ProdutoEsporteEixo" x WHERE x."productId" = pe."productId")`,
  `UPDATE "ProdutoEixo" SET "eixos" = '{}' WHERE "esportePrincipalId" IS NULL AND "eixos" && ARRAY['COMECAR','PRATICAR','PERFORMAR']::text[]`,
];

let pronto = null;
function ensureSchema(db) {
  if (!pronto) pronto = (async () => {
    for (const sql of DDL) await db.$executeRawUnsafe(sql);
    for (const [i, [id, nome, descricao]] of ESPORTES_INICIAIS.entries()) {
      await db.$executeRawUnsafe(`INSERT INTO "EixoEsporte" ("id", "nome", "descricao", "ordem") VALUES ($1, $2, $3, $4) ON CONFLICT ("id") DO NOTHING`, id, nome, descricao || null, (i + 1) * 10);
    }
    for (const sql of MIGRACAO) await db.$executeRawUnsafe(sql);
  })().catch((e) => { pronto = null; throw e; });
  return pronto;
}

// ---------------------------------------------------------------- configuração
async function config(db) {
  await ensureSchema(db);
  const r = (await db.$queryRawUnsafe(`SELECT * FROM "EixoConfig" WHERE "id" = 'main'`))[0] || {};
  return {
    nivelPrazoDias: Number(r.nivelPrazoDias) || 180, testeSemanas: Number(r.testeSemanas) || 4,
    etiquetaCorAcesa: r.etiquetaCorAcesa || '#E5571E', etiquetaCorApagada: r.etiquetaCorApagada || '#9A9A9A',
    etiquetaVersao: r.etiquetaVersao === 'curto' ? 'curto' : 'completo', updatedBy: r.updatedBy || null, updatedAt: r.updatedAt || null,
  };
}
const COR = /^#[0-9A-Fa-f]{6}$/;
async function salvarConfig(db, b, quem) {
  const atual = await config(db);
  const prazo = b.nivelPrazoDias == null || b.nivelPrazoDias === '' ? atual.nivelPrazoDias : Number(b.nivelPrazoDias);
  const sem = b.testeSemanas == null || b.testeSemanas === '' ? atual.testeSemanas : Number(b.testeSemanas);
  if (!Number.isInteger(prazo) || prazo < 30 || prazo > 730) throw new R.EixoInvalido('Prazo do nível: de 30 a 730 dias.');
  if (!Number.isInteger(sem) || sem < 1 || sem > 26) throw new R.EixoInvalido('Duração do teste: de 1 a 26 semanas.');
  const acesa = b.etiquetaCorAcesa || atual.etiquetaCorAcesa; const apagada = b.etiquetaCorApagada || atual.etiquetaCorApagada;
  if (!COR.test(acesa) || !COR.test(apagada)) throw new R.EixoInvalido('Cor no formato #RRGGBB.');
  const versao = b.etiquetaVersao === 'curto' ? 'curto' : (b.etiquetaVersao === 'completo' ? 'completo' : atual.etiquetaVersao);
  await db.$executeRawUnsafe(
    `UPDATE "EixoConfig" SET "nivelPrazoDias" = $1, "testeSemanas" = $2, "etiquetaCorAcesa" = $3, "etiquetaCorApagada" = $4, "etiquetaVersao" = $5,
      "updatedBy" = $6, "updatedAt" = CURRENT_TIMESTAMP WHERE "id" = 'main'`, prazo, sem, acesa.toUpperCase(), apagada.toUpperCase(), versao, quem);
  return config(db);
}

// ---------------------------------------------------------------- produto
// lista de esportes do eixo (Seção 18.1), com o critério de cada um e quantos produtos ativos o atendem
async function esportes(db, { todos = false } = {}) {
  await ensureSchema(db);
  const rows = await db.$queryRawUnsafe(
    `SELECT e."id", e."nome", e."descricao", e."ordem", e."ativo", c."texto", c."atualizadoEm", c."atualizadoPor",
       (SELECT COUNT(*)::int FROM "ProdutoEsporteEixo" x JOIN "Product" p ON p.id = x."productId" AND p.active = true WHERE x."esporteId" = e."id") produtos
     FROM "EixoEsporte" e LEFT JOIN "EixoCriterio" c ON c."esporte" = e."id" ${todos ? '' : 'WHERE e."ativo" = true'} ORDER BY e."ordem", e."nome"`);
  return rows.map((r) => ({
    id: r.id, nome: r.nome, descricao: r.descricao || null, ordem: r.ordem, ativo: r.ativo, produtos: r.produtos,
    criterio: r.texto ? { texto: r.texto, atualizadoEm: r.atualizadoEm, atualizadoPor: r.atualizadoPor } : null,
  }));
}
async function nomesEsportes(db) {
  await ensureSchema(db);
  const rows = await db.$queryRawUnsafe(`SELECT "id", "nome" FROM "EixoEsporte"`);
  return Object.fromEntries(rows.map((r) => [r.id, r.nome]));
}
const slug = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
async function salvarEsporte(db, id, b, quem) {
  await ensureSchema(db);
  const nome = b.nome == null ? null : String(b.nome).trim();
  const descricao = b.descricao == null ? null : String(b.descricao).trim().slice(0, 300);
  if (!id) {
    if (!nome) throw new R.EixoInvalido('Escreva o nome do esporte.');
    const novo = slug(nome);
    if (!novo) throw new R.EixoInvalido('Nome inválido.');
    const ex = await db.$queryRawUnsafe(`SELECT 1 FROM "EixoEsporte" WHERE "id" = $1 OR lower("nome") = lower($2)`, novo, nome);
    if (ex.length) throw new R.EixoInvalido('Esse esporte já existe.');
    const ord = (await db.$queryRawUnsafe(`SELECT COALESCE(MAX("ordem"), 0) + 10 o FROM "EixoEsporte"`))[0].o;
    await db.$executeRawUnsafe(`INSERT INTO "EixoEsporte" ("id", "nome", "descricao", "ordem", "updatedBy") VALUES ($1, $2, $3, $4, $5)`, novo, nome, descricao || null, Number(ord), quem);
    return { ok: true, id: novo };
  }
  const n = await db.$executeRawUnsafe(
    `UPDATE "EixoEsporte" SET "nome" = COALESCE(NULLIF($2, ''), "nome"), "descricao" = CASE WHEN $3::text IS NULL THEN "descricao" ELSE NULLIF($3, '') END,
       "ativo" = COALESCE($4, "ativo"), "updatedBy" = $5 WHERE "id" = $1`, String(id), nome, descricao, typeof b.ativo === 'boolean' ? b.ativo : null, quem);
  if (!n) { const e = new Error('Esporte não encontrado.'); e.status = 404; throw e; }
  return { ok: true, id: String(id) };
}

async function salvarCriterio(db, esporte, texto, quem) {
  await ensureSchema(db);
  const e = String(esporte || '').trim(); const t = String(texto || '').trim();
  if (!e) throw new R.EixoInvalido('Escolha o esporte.');
  if (!(await db.$queryRawUnsafe(`SELECT 1 FROM "EixoEsporte" WHERE "id" = $1`, e)).length) throw new R.EixoInvalido('Esporte não encontrado.');
  if (!t) { await db.$executeRawUnsafe(`DELETE FROM "EixoCriterio" WHERE "esporte" = $1`, e); return { apagado: true }; }
  if (t.length > 4000) throw new R.EixoInvalido('Critério com no máximo 4.000 letras.');
  await db.$executeRawUnsafe(
    `INSERT INTO "EixoCriterio" ("esporte", "texto", "atualizadoPor") VALUES ($1, $2, $3)
     ON CONFLICT ("esporte") DO UPDATE SET "texto" = $2, "atualizadoPor" = $3, "atualizadoEm" = CURRENT_TIMESTAMP`, e, t, quem);
  return { ok: true };
}

async function filtros(db) {
  await ensureSchema(db);
  const [marcas, categorias] = await Promise.all([
    db.$queryRawUnsafe(`SELECT brand v, COUNT(*)::int n FROM "Product" WHERE active = true GROUP BY 1 ORDER BY 1`),
    db.$queryRawUnsafe(`SELECT category v, COUNT(*)::int n FROM "Product" WHERE active = true GROUP BY 1 ORDER BY 1`),
  ]);
  const mods = await db.$queryRawUnsafe(`SELECT ${ESPORTE} v, COUNT(*)::int n FROM "Product" p WHERE p.active = true AND ${ESPORTE} IS NOT NULL GROUP BY 1 ORDER BY 1`);
  return { marcas: marcas.map((r) => r.v).filter(Boolean), categorias: categorias.map((r) => r.v).filter(Boolean), modalidades: mods.map((r) => r.v), esportes: await esportes(db) };
}

const CLASSIFICADO = `(pe."viver" OR (pe."esportePrincipalId" IS NOT NULL AND cardinality(pe."eixos") > 0))`;
async function contador(db) {
  await ensureSchema(db);
  const r = (await db.$queryRawUnsafe(
    `SELECT COUNT(*)::int ativos, COUNT(pe."productId") FILTER (WHERE ${CLASSIFICADO})::int com,
       COUNT(pe."productId") FILTER (WHERE NOT pe."viver" AND pe."esportePrincipalId" IS NULL AND (pe."fasesSemEsporte" IS NOT NULL OR EXISTS (SELECT 1 FROM "ProdutoEsporteEixo" x WHERE x."productId" = p.id)))::int fila
     FROM "Product" p LEFT JOIN "ProdutoEixo" pe ON pe."productId" = p.id WHERE p.active = true`))[0];
  // produto de Viver conta como classificado sem esporte principal (esporte opcional, item 2.1)
  return { ativos: r.ativos, comEixo: r.com, pct: R.pct(r.com, r.ativos), semEsportePrincipal: r.fila };
}

// Fotos do produto para identificar na classificação (imageUrl + imageUrls, inclusive base64).
async function fotosProduto(db, id) {
  const r = (await db.$queryRawUnsafe('SELECT name, brand, sku, "imageUrl", "imageUrls" FROM "Product" WHERE id = $1', String(id || '')))[0];
  if (!r) throw Object.assign(new Error('produto não encontrado'), { status: 404 });
  const lista = [r.imageUrl].concat(Array.isArray(r.imageUrls) ? r.imageUrls : [])
    .map((u) => (typeof u === 'string' ? u : u && u.url)).filter((u) => typeof u === 'string' && u.trim());
  return { nome: r.name, marca: r.brand, ref: r.sku, fotos: [...new Set(lista)] };
}

const PRINC_SQL = (c) => `CASE WHEN 'PERFORMAR' = ANY(${c}) THEN 'PERFORMAR' WHEN 'PRATICAR' = ANY(${c}) THEN 'PRATICAR' WHEN 'COMECAR' = ANY(${c}) THEN 'COMECAR' WHEN 'VIVER' = ANY(${c}) THEN 'VIVER' END`;
// linha do banco → { viver, principal, esportes }
function lerProd(r) {
  const esportes = {};
  for (const [k, v] of Object.entries(r.esportes || {})) { const f = (v || []).filter(R.ehFase); if (f.length) esportes[k] = R.normalizarFases(f); }
  return { viver: r.viver === true, principal: r.principal || null, esportes };
}
// subconsulta com as fases de cada esporte do produto (coluna "esportes")
const ESPORTES_JSON = (col) => `(SELECT jsonb_object_agg(x."esporteId", x."eixos") FROM "ProdutoEsporteEixo" x WHERE x."productId" = ${col})`;

async function listarProdutos(db, q = {}) {
  await ensureSchema(db);
  const where = ['p.active = true']; const args = [];
  const add = (sql, v) => { args.push(v); where.push(sql.replace('?', '$' + args.length)); };
  if (q.modalidade) add(`${ESPORTE} = ?`, String(q.modalidade));
  let espIdx = 0;
  if (q.esporte) { add('EXISTS (SELECT 1 FROM "ProdutoEsporteEixo" x WHERE x."productId" = p.id AND x."esporteId" = ?)', String(q.esporte)); espIdx = args.length; }
  if (q.marca) add('p.brand = ?', String(q.marca));
  if (q.categoria) add('p.category = ?', String(q.categoria));
  if (q.semEixo === '1' || q.eixo === 'SEM') where.push(`NOT COALESCE(pe."viver", false) AND pe."fasesSemEsporte" IS NULL AND NOT EXISTS (SELECT 1 FROM "ProdutoEsporteEixo" x WHERE x."productId" = p.id)`);
  else if (q.eixo === 'VIVER') where.push('COALESCE(pe."viver", false)');
  else if (q.eixo && R.ehFase(q.eixo)) {
    // com esporte escolhido: o eixo naquele esporte; sem esporte: o eixo principal (esporte principal)
    if (q.esporte) { args.push(q.eixo); where.push(`EXISTS (SELECT 1 FROM "ProdutoEsporteEixo" x WHERE x."productId" = p.id AND x."esporteId" = $${espIdx} AND (${PRINC_SQL('x."eixos"')}) = $${args.length})`); }
    else add(`(${PRINC_SQL('pe."eixos"')}) = ?`, q.eixo);
  }
  if (q.semPrincipal === '1') where.push(`NOT COALESCE(pe."viver", false) AND pe."esportePrincipalId" IS NULL AND (pe."fasesSemEsporte" IS NOT NULL OR EXISTS (SELECT 1 FROM "ProdutoEsporteEixo" x WHERE x."productId" = p.id))`);
  if (q.busca) { args.push('%' + String(q.busca).trim() + '%'); const k = '$' + args.length; where.push(`(p.name ILIKE ${k} OR p.sku ILIKE ${k})`); }
  const limite = Math.min(Math.max(Number(q.limite) || 60, 1), 200);
  const pagina = Math.max(Number(q.pagina) || 1, 1);
  const base = `FROM "Product" p LEFT JOIN "ProdutoEixo" pe ON pe."productId" = p.id WHERE ${where.join(' AND ')}`;
  const [rows, tot] = await Promise.all([
    db.$queryRawUnsafe(`SELECT p.id, p.name, p.brand, p.category, p.sku, p."imageUrl", ${ESPORTE} modalidade, COALESCE(pe."viver", false) viver,
        pe."esportePrincipalId" principal, pe."fasesSemEsporte" pendentes,
        (SELECT jsonb_object_agg(x."esporteId", x."eixos") FROM "ProdutoEsporteEixo" x WHERE x."productId" = p.id) esportes
      ${base} ORDER BY p.brand, p.name LIMIT ${limite} OFFSET ${(pagina - 1) * limite}`, ...args),
    db.$queryRawUnsafe(`SELECT COUNT(*)::int n ${base}`, ...args),
  ]);
  return {
    total: tot[0].n, pagina, limite,
    produtos: rows.map((r) => {
      const prod = lerProd(r);
      return { id: r.id, nome: r.name, marca: r.brand, categoria: r.category, ref: r.sku, foto: r.imageUrl && !String(r.imageUrl).startsWith('data:') ? r.imageUrl : null,
        temFoto: !!r.imageUrl, modalidade: r.modalidade, viver: prod.viver, esportePrincipal: prod.principal, esportes: prod.esportes,
        fasesSemEsporte: (r.pendentes || []).filter(R.ehFase), eixoPrincipal: R.eixoPrincipal(R.eixosEfetivos(prod)) };
    }),
  };
}

async function lerProduto(db, id) {
  const r = (await db.$queryRawUnsafe(
    `SELECT p.id, COALESCE(pe."viver", false) viver, pe."esportePrincipalId" principal, ${ESPORTES_JSON('p.id')} esportes
     FROM "Product" p LEFT JOIN "ProdutoEixo" pe ON pe."productId" = p.id WHERE p.id = $1`, String(id)))[0];
  return r ? lerProd(r) : null;
}
async function esportesExistem(db, ids) {
  if (!ids.length) return;
  const ok = new Set((await db.$queryRawUnsafe(`SELECT "id" FROM "EixoEsporte" WHERE "id" = ANY($1::text[])`, ids)).map((r) => r.id));
  const falta = ids.filter((i) => !ok.has(i));
  if (falta.length) throw new R.EixoInvalido('Esporte não encontrado: ' + falta.join(', '));
}

// grava a classificação inteira de um produto (tabela esporte × fase, esporte principal e Viver)
async function gravarProduto(db, id, prod, quem) {
  const ops = [
    db.$executeRawUnsafe(`DELETE FROM "ProdutoEsporteEixo" WHERE "productId" = $1`, id),
    ...Object.entries(prod.esportes).map(([esp, eixos]) => db.$executeRawUnsafe(
      `INSERT INTO "ProdutoEsporteEixo" ("productId", "esporteId", "eixos", "updatedBy") VALUES ($1, $2, $3::text[], $4)`, id, esp, eixos, quem)),
  ];
  const vazio = !prod.viver && !Object.keys(prod.esportes).length;
  ops.push(vazio
    ? db.$executeRawUnsafe(`UPDATE "ProdutoEixo" SET "eixos" = '{}', "viver" = false, "esportePrincipalId" = NULL, "updatedBy" = $2, "updatedAt" = CURRENT_TIMESTAMP WHERE "productId" = $1`, id, quem)
    : db.$executeRawUnsafe(
      `INSERT INTO "ProdutoEixo" ("productId", "eixos", "viver", "esportePrincipalId", "fasesSemEsporte", "updatedBy") VALUES ($1, $2::text[], $3, $4, NULL, $5)
       ON CONFLICT ("productId") DO UPDATE SET "eixos" = $2::text[], "viver" = $3, "esportePrincipalId" = $4, "fasesSemEsporte" = NULL, "updatedBy" = $5, "updatedAt" = CURRENT_TIMESTAMP`,
      id, R.eixosEfetivos(prod), prod.viver, prod.principal, quem));
  if (db.$transaction) await db.$transaction(ops); else for (const o of ops) await o;
}

// item 5.1: classificação dos produtos do carrinho, para abrir a venda com o esporte sugerido
async function produtosVenda(db, ids) {
  await ensureSchema(db);
  const lista = [...new Set((Array.isArray(ids) ? ids : String(ids || '').split(',')).map((x) => String(x).trim()).filter(Boolean))].slice(0, 100);
  if (!lista.length) return { produtos: {}, sugerido: null };
  const rows = await db.$queryRawUnsafe(
    `SELECT pe."productId" id, COALESCE(pe."viver", false) viver, pe."esportePrincipalId" principal, ${ESPORTES_JSON('pe."productId"')} esportes
     FROM "ProdutoEixo" pe WHERE pe."productId" = ANY($1::text[])`, lista);
  const produtos = {};
  for (const r of rows) produtos[r.id] = lerProd(r);
  return { produtos, sugerido: R.esporteSugerido(Object.values(produtos)) };
}

// item 2.3: salvar um produto
async function salvarProduto(db, id, body, quem) {
  await ensureSchema(db);
  const pid = String(id || '');
  if (!(await db.$queryRawUnsafe(`SELECT 1 FROM "Product" WHERE id = $1`, pid)).length) { const e = new Error('Produto não encontrado.'); e.status = 404; throw e; }
  const prod = R.validarProduto(body || {});
  await esportesExistem(db, [...new Set([...Object.keys(prod.esportes), prod.principal].filter(Boolean))]);
  await gravarProduto(db, pid, prod, quem);
  return { ok: true, produto: prod, eixoPrincipal: R.eixoPrincipal(R.eixosEfetivos(prod)) };
}

// item 2.3.6: edição em lote. Soma o esporte (com o nível) a cada produto e não apaga os outros.
// Produto sem esporte principal recebe este como principal. Produto de Viver não recebe fase: fica de fora.
// nível VIVER: marca Viver só nos produtos sem fase.
async function salvarLote(db, { ids, esporteId, nivel, eixos } = {}, quem) {
  await ensureSchema(db);
  const lista = [...new Set((Array.isArray(ids) ? ids : []).map(String).filter(Boolean))];
  if (!lista.length) throw new R.EixoInvalido('Escolha ao menos um produto.');
  if (lista.length > 500) throw new R.EixoInvalido('No máximo 500 produtos por vez.');
  const out = { salvos: 0, ignorados: [] };
  if (nivel === 'VIVER') {
    for (const id of lista) {
      const atual = await lerProduto(db, id);
      if (!atual) continue;
      if (Object.keys(atual.esportes).length) { out.ignorados.push({ id, motivo: 'Produto de fase não pode ser Viver' }); continue; }
      await gravarProduto(db, id, { viver: true, principal: atual.principal, esportes: {} }, quem); out.salvos++;
    }
    return out;
  }
  const esp = String(esporteId || '').trim();
  if (!esp) throw new R.EixoInvalido('Escolha o esporte.');
  await esportesExistem(db, [esp]);
  const fases = eixos && eixos.length ? R.normalizarFases(eixos) : R.fasesDoNivel(nivel);
  if (!fases.length) throw new R.EixoInvalido('Escolha o nível.');
  for (const id of lista) {
    const atual = await lerProduto(db, id);
    if (!atual) continue;
    if (atual.viver) { out.ignorados.push({ id, motivo: 'Produto de Viver: tire o Viver antes de marcar fase.' }); continue; }
    const novo = R.validarProduto({ viver: false, principal: atual.principal || esp, esportes: Object.assign({}, atual.esportes, { [esp]: fases }) });
    await gravarProduto(db, id, novo, quem); out.salvos++;
  }
  return out;
}

async function etiquetas(db, ids) {
  await ensureSchema(db);
  const lista = [...new Set((Array.isArray(ids) ? ids : String(ids || '').split(',')).map((x) => String(x).trim()).filter(Boolean))].slice(0, 300);
  if (!lista.length) return { config: await config(db), produtos: [] };
  const rows = await db.$queryRawUnsafe(
    `SELECT p.id, p.name, p.brand, p.sku, COALESCE(pe."viver", false) viver, pe."esportePrincipalId" principal, ${ESPORTES_JSON('p.id')} esportes
     FROM "Product" p LEFT JOIN "ProdutoEixo" pe ON pe."productId" = p.id WHERE p.id = ANY($1::text[])`, lista);
  const ordem = new Map(lista.map((id, i) => [id, i]));
  const nomes = await nomesEsportes(db);
  return {
    config: await config(db),
    produtos: rows.sort((a, b) => ordem.get(a.id) - ordem.get(b.id)).map((r) => {
      const prod = lerProd(r);
      const semPrincipal = !prod.viver && !prod.principal;
      return { id: r.id, nome: r.name, marca: r.brand, ref: r.sku, eixos: R.eixosEfetivos(prod),
        esporte: prod.principal ? nomes[prod.principal] || prod.principal : null,
        tambem: R.linhaTambem(prod, nomes), tambemCurta: R.linhaTambem(prod, nomes, { curta: true }),
        grupos: R.gruposEtiqueta(prod, nomes),
        aviso: semPrincipal ? 'produto sem esporte principal' : null };
    }),
  };
}

// ---------------------------------------------------------------- pessoa (venda)
// itens comprados pela pessoa, com o eixo principal do produto e se a compra era para ela
async function historicoCliente(db, clienteId, { excetoSaleId } = {}) {
  if (!clienteId) return [];
  const rows = await db.$queryRawUnsafe(
    `SELECT s.id "saleId", ${DIA('s."createdAt"')} dia, ve."paraPropriaPessoa" propria, ve."esporteId" compra,
       COALESCE(pe."viver", false) viver, pe."esportePrincipalId" principal, ${ESPORTES_JSON('i."productId"')} esportes
     FROM "SaleItem" i JOIN "Sale" s ON s.id = i."saleId"
     LEFT JOIN "ProdutoEixo" pe ON pe."productId" = i."productId" LEFT JOIN "VendaEixo" ve ON ve."saleId" = s.id
     WHERE s."status" = 'completed' AND ${CLIENTE} = $1 AND ($2::text IS NULL OR s.id <> $2) ORDER BY s."createdAt"`,
    clienteId, excetoSaleId || null);
  // cada item conta no esporte da compra (se o produto o atende) ou no esporte principal (item 5.3)
  return rows.map((r) => {
    const v = R.esporteDaVenda(lerProd(r), r.compra);
    return { saleId: r.saleId, dia: iso(r.dia), principal: v.eixo, paraPropria: r.propria !== false, esporte: v.esporte };
  });
}

async function clientePorTelefone(db, phone) {
  const p = String(phone || '').replace(/\D/g, '');
  if (!p) return null;
  const u = await db.user.findUnique({ where: { phone: p }, select: { id: true, name: true, phone: true } }).catch(() => null);
  return u;
}

async function aceiteCliente(db, clienteId) {
  const r = await db.$queryRawUnsafe(
    `SELECT ve."aceiteWhatsapp" a FROM "VendaEixo" ve JOIN "Sale" s ON s.id = ve."saleId" WHERE ${CLIENTE} = $1 AND ve."aceiteWhatsapp" IS NOT NULL
     ORDER BY s."createdAt" DESC LIMIT 1`, clienteId);
  return r[0] ? r[0].a === true : false;
}

async function nivel(db, clienteId, now) {
  await ensureSchema(db);
  const cfg = await config(db);
  const hist = await historicoCliente(db, clienteId);
  const opts = { hoje: hojeFortaleza(now), prazoDias: cfg.nivelPrazoDias };
  const calculado = R.nivelCalculado(hist, opts);
  const porEsporte = R.nivelPorEsporte(hist, opts);
  const nomes = await nomesEsportes(db);
  const aberto = (await db.$queryRawUnsafe(
    `SELECT id, "esporte" FROM "SinalDesistencia" WHERE "clienteId" = $1 AND ("resposta" IS NULL OR "resposta" = 'SEM_RESPOSTA') LIMIT 1`, clienteId))[0];
  const aceite = await aceiteCliente(db, clienteId);
  return {
    calculado, porEsporte, prazoDias: cfg.nivelPrazoDias,
    aviso: aberto ? { sinalId: aberto.id, pergunta: R.perguntaDesistencia(nomes[aberto.esporte] || aberto.esporte), semAceite: !aceite } : null,
  };
}

// campos da venda: lidos antes de gravar a venda (400 se inválido)
function lerCamposEixo(body) {
  const b = body || {};
  const eixoPessoa = b.eixoPessoa == null || b.eixoPessoa === '' ? null : String(b.eixoPessoa);
  if (eixoPessoa && !R.ehEixo(eixoPessoa)) throw new R.EixoInvalido('Nível de movimento inválido.');
  const bool = (v) => (v === true || v === 'sim' || v === 'true' ? true : (v === false || v === 'nao' || v === 'false' ? false : null));
  const paraPropriaPessoa = bool(b.paraPropriaPessoa);
  const comeco = eixoPessoa === 'COMECAR';
  // item 5.1/5.2: o esporte da compra é um campo só (o mesmo do iniciante da Seção 17)
  const esporteId = b.esporteId ? String(b.esporteId).trim().slice(0, 80) || null : null;
  const aceiteWhatsapp = comeco ? bool(b.aceiteWhatsapp) : null;
  return { eixoPessoa, paraPropriaPessoa, esporteId, esporte: null, aceiteWhatsapp };
}

// depois de a venda estar gravada: guarda os campos, cria iniciante, sinal e "recomeçou"
async function registrarVenda(db, { saleId, sellerId, storeId, clienteId, campos, now }) {
  await ensureSchema(db);
  const c = Object.assign({}, campos || {});
  const nomes = await nomesEsportes(db);
  if (c.esporteId && !nomes[c.esporteId]) c.esporteId = null; // esporte que não está na lista não é gravado
  c.esporte = c.esporteId ? nomes[c.esporteId] : null;
  await db.$executeRawUnsafe(
    `INSERT INTO "VendaEixo" ("saleId", "eixoPessoa", "paraPropriaPessoa", "esporte", "esporteId", "aceiteWhatsapp") VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT ("saleId") DO NOTHING`,
    saleId, c.eixoPessoa, c.paraPropriaPessoa, c.esporte, c.esporteId, c.aceiteWhatsapp);
  const out = { iniciante: null, sinal: null, recomecou: false };
  // seção 17, parte B: nível Começar é o iniciante (só quando a compra é para a própria pessoa)
  if (c.eixoPessoa === 'COMECAR' && c.paraPropriaPessoa !== false) {
    const hoje = hojeFortaleza(now);
    const ini = await db.$queryRawUnsafe(
      `INSERT INTO "EixoIniciante" ("saleId", "lojaId", "vendedorId", "clienteId", "esporte", "aceite") VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT ("saleId") DO NOTHING RETURNING id`, saleId, storeId, sellerId, clienteId, c.esporte, c.aceiteWhatsapp);
    if (ini[0]) {
      for (const d of CONTATOS_INICIANTE) {
        await db.$executeRawUnsafe(`INSERT INTO "EixoIniciante_contato" ("inicianteId", "dia", "previstoEm") VALUES ($1, $2, $3::date)`, ini[0].id, d, R.somaDias(hoje, d));
      }
      out.iniciante = ini[0].id;
    }
  }
  if (!clienteId) return out;
  const itensVenda = await db.$queryRawUnsafe(
    `SELECT COALESCE(pe."viver", false) viver, pe."esportePrincipalId" principal, ${ESPORTES_JSON('i."productId"')} esportes
     FROM "SaleItem" i LEFT JOIN "ProdutoEixo" pe ON pe."productId" = i."productId" WHERE i."saleId" = $1`, saleId);
  const principais = itensVenda.map((r) => ({ principal: R.esporteDaVenda(lerProd(r), c.esporteId).eixo }));
  // recomeçou: cliente marcado como "parou" compra item de fase
  if (c.paraPropriaPessoa !== false && principais.some((x) => R.ehFase(x.principal))) {
    const n = await db.$executeRawUnsafe(`UPDATE "SinalDesistencia" SET "recomecouEm" = CURRENT_TIMESTAMP WHERE "clienteId" = $1 AND "resposta" = 'PAROU' AND "recomecouEm" IS NULL`, clienteId);
    out.recomecou = n > 0;
  }
  const hist = await historicoCliente(db, clienteId, { excetoSaleId: saleId });
  const s = R.sinalDesistencia(hist, { itens: principais, paraPropria: c.paraPropriaPessoa, eixoPessoa: c.eixoPessoa });
  if (s) {
    // dono do cliente = quem vendeu o último item de fase
    const dono = (await db.$queryRawUnsafe(`SELECT "sellerId", "storeId" FROM "Sale" WHERE id = $1`, s.ultimaFase.saleId))[0] || {};
    const r = await db.$queryRawUnsafe(
      `INSERT INTO "SinalDesistencia" ("clienteId", "lojaId", "vendedorId", "vendaViverId", "ultimaVendaFaseId", "esporte", "motivo")
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING RETURNING id`,
      clienteId, dono.storeId || storeId, dono.sellerId || sellerId, saleId, s.ultimaFase.saleId, s.ultimaFase.esporte ? (nomes[s.ultimaFase.esporte] || s.ultimaFase.esporte) : null, s.motivo);
    out.sinal = r[0] ? r[0].id : null;
  }
  return out;
}

// ---------------------------------------------------------------- tela do vendedor
const waLink = (phone, texto) => {
  const p = String(phone || '').replace(/\D/g, '');
  if (!p) return null;
  return 'https://wa.me/' + (p.length <= 11 ? '55' + p : p) + (texto ? '?text=' + encodeURIComponent(texto) : '');
};

async function nomeCliente(db, ids) {
  const users = ids.filter((x) => !String(x).startsWith('c:'));
  const clients = ids.filter((x) => String(x).startsWith('c:')).map((x) => x.slice(2));
  const out = new Map();
  if (users.length) for (const u of await db.user.findMany({ where: { id: { in: users } }, select: { id: true, name: true, phone: true } })) out.set(u.id, { nome: u.name, phone: u.phone });
  if (clients.length) for (const c of await db.sellerClient.findMany({ where: { id: { in: clients } }, select: { id: true, name: true, phone: true } })) out.set('c:' + c.id, { nome: c.name, phone: c.phone });
  return out;
}

// iniciantes com contato vencido hoje + sinais abertos. Vendedor vê os dele; o cliente de vendedor
// que saiu passa aos vendedores ativos da mesma loja.
async function meus(db, { userId, lojas, now }) {
  await ensureSchema(db);
  const hoje = hojeFortaleza(now);
  const lojaIds = (lojas || []).filter(Boolean);
  const dono = `(x."vendedorId" = $1 OR (x."lojaId" = ANY($2::text[]) AND NOT EXISTS (SELECT 1 FROM "User" u WHERE u.id = x."vendedorId" AND u.active = true AND u.role = 'seller')))`;
  const [contatos, sinais] = await Promise.all([
    db.$queryRawUnsafe(
      `SELECT c.id, c."dia", c."previstoEm", x."clienteId", x."esporte", x."aceite", x."lojaId" FROM "EixoIniciante_contato" c JOIN "EixoIniciante" x ON x.id = c."inicianteId"
       WHERE c."feitoEm" IS NULL AND c."previstoEm" <= $3::date AND ${dono} ORDER BY c."previstoEm"`, userId, lojaIds, hoje),
    db.$queryRawUnsafe(
      `SELECT x.id, x."clienteId", x."esporte", x."detectadoEm", x."resposta", x."lojaId" FROM "SinalDesistencia" x
       WHERE (x."resposta" IS NULL OR x."resposta" = 'SEM_RESPOSTA') AND ${dono} ORDER BY x."detectadoEm"`, userId, lojaIds),
  ]);
  const nomes = await nomeCliente(db, [...new Set([...contatos, ...sinais].map((r) => r.clienteId).filter(Boolean))]);
  const aceites = new Map();
  for (const id of new Set(sinais.map((s) => s.clienteId))) aceites.set(id, await aceiteCliente(db, id));
  return {
    hoje,
    iniciantes: contatos.map((r) => {
      const cli = nomes.get(r.clienteId) || {};
      return { id: r.id, dia: r.dia, previstoEm: iso(r.previstoEm), cliente: cli.nome || null, esporte: r.esporte, aceite: r.aceite === true,
        whatsapp: r.aceite === true ? waLink(cli.phone) : null,
        mensagem: null, falta: 'O texto desta mensagem é da Seção 17, que ainda não está no sistema.' };
    }),
    sinais: sinais.map((r) => {
      const cli = nomes.get(r.clienteId) || {};
      const pergunta = R.perguntaDesistencia(r.esporte);
      const aceite = aceites.get(r.clienteId) === true;
      return { id: r.id, cliente: cli.nome || null, esporte: r.esporte, detectadoEm: r.detectadoEm, resposta: r.resposta, pergunta, aceite,
        whatsapp: aceite ? waLink(cli.phone, pergunta) : null,
        aviso: aceite ? null : 'Sem aceite de mensagens da loja: perguntar na próxima visita.' };
    }),
    respostas: R.RESPOSTAS_SINAL,
  };
}

async function responderSinal(db, id, resposta, quem) {
  await ensureSchema(db);
  if (!R.RESPOSTAS_SINAL.some((r) => r[0] === resposta)) throw new R.EixoInvalido('Resposta inválida.');
  const n = await db.$executeRawUnsafe(
    `UPDATE "SinalDesistencia" SET "resposta" = $2, "respondidoEm" = CASE WHEN $2 = 'SEM_RESPOSTA' THEN "respondidoEm" ELSE CURRENT_TIMESTAMP END, "respondidoPor" = $3
     WHERE id = $1 AND ("resposta" IS NULL OR "resposta" = 'SEM_RESPOSTA')`, String(id), resposta, quem);
  if (!n) { const e = new Error('Sinal não encontrado ou já respondido.'); e.status = 404; throw e; }
  return {
    ok: true,
    proximo: resposta === 'PAROU' ? 'O próximo contato usa a mensagem de recomeço ("depois de parou") da Seção 17, que ainda não está no sistema.' : null,
  };
}

async function contatoFeito(db, id, quem) {
  await ensureSchema(db);
  const n = await db.$executeRawUnsafe(`UPDATE "EixoIniciante_contato" SET "feitoEm" = CURRENT_TIMESTAMP, "feitoPor" = $2 WHERE id = $1 AND "feitoEm" IS NULL`, String(id), quem);
  if (!n) { const e = new Error('Contato não encontrado ou já feito.'); e.status = 404; throw e; }
  return { ok: true };
}

module.exports = {
  DDL, MIGRACAO, ESPORTES_INICIAIS, ensureSchema, config, salvarConfig, esportes, nomesEsportes, salvarEsporte, salvarCriterio, filtros, contador,
  listarProdutos, fotosProduto, lerProduto, salvarProduto, salvarLote, etiquetas, lerProd, ESPORTES_JSON, PRINC_SQL, produtosVenda,
  historicoCliente, clientePorTelefone, aceiteCliente, nivel, lerCamposEixo, registrarVenda, meus, responderSinal, contatoFeito,
  hojeFortaleza, ESPORTE, CLIENTE, DIA, iso, CONTATOS_INICIANTE, waLink,
};
