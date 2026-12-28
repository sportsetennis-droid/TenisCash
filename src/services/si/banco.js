'use strict';
// SUPER INTELIGÊNCIA SPORTS & TENNIS — banco (dono 28/12/2026).
// "Deixar tudo no histórico e gravar todas as evoluções, para que nada venha apagar isso com qualquer situação que ocorra."
// Treino diário → prova → decisão do dono → reserva aprovada → publicação → resultado digital e físico → evolução.
// Tabelas criadas no boot (deploy não roda db push). Gatilhos no próprio Postgres impedem apagar o histórico:
// nenhuma rota, script ou pessoa consegue DELETE/TRUNCATE nessas tabelas sem antes derrubar o gatilho de propósito.
const crypto = require('crypto');

const TZ = 'America/Fortaleza';
const novoId = () => crypto.randomBytes(12).toString('hex');
const falha = (status, msg) => Object.assign(new Error(msg), { status });

// Contas do Instagram da Sports & Tennis e a loja de cada uma (pelo nome da loja no cadastro).
const CONTAS = [
  { conta: 'sportsetennis', nome: 'Sports & Tennis (principal)', loja: null },
  { conta: 'sportsetennisbessa', nome: 'Praia do Bessa', loja: /bessa|parahyba/i },
  { conta: 'sportsetennistambau', nome: 'Praia de Tambaú', loja: /tamba[uú]|pir[aâ]mide/i },
  { conta: 'sportsetennismanaira', nome: 'Praia de Manaíra', loja: /mana[ií]ra|liv\s*mall/i },
  { conta: 'sportsetennistambia', nome: 'Tambiá', loja: /tambi[aá]/i },
  { conta: 'sportsetenniscg', nome: 'Rainha da Borborema', loja: /borborema|campina/i },
];

const TABELAS_HISTORICO = ['SiProva', 'SiProvaPeca', 'SiMetrica', 'SiDiaLoja', 'SiEvolucao', 'SiComentarioLoja', 'SiConfig',
  'CriacaoPeca', 'CriacaoRegistro', 'CriacaoImagem', 'CriacaoDocumento'];
const IMUTAVEIS = ['SiMetrica', 'SiDiaLoja', 'SiEvolucao', 'SiComentarioLoja'];

const DDL = [
  `CREATE TABLE IF NOT EXISTS "SiProva" (
    "id" TEXT PRIMARY KEY, "dia" DATE NOT NULL, "numero" INTEGER NOT NULL DEFAULT 1,
    "situacao" JSONB NOT NULL DEFAULT '{}'::jsonb, "meta" INTEGER NOT NULL DEFAULT 6,
    "status" TEXT NOT NULL DEFAULT 'aberta', "criadoEm" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "apresentadaEm" TIMESTAMPTZ, "corrigidaEm" TIMESTAMPTZ, UNIQUE ("dia", "numero"))`,
  `CREATE TABLE IF NOT EXISTS "SiProvaPeca" (
    "provaId" TEXT NOT NULL, "pecaId" TEXT NOT NULL UNIQUE, "conta" TEXT, "formato" TEXT,
    "criadoEm" TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY ("provaId", "pecaId"))`,
  `CREATE TABLE IF NOT EXISTS "SiMetrica" (
    "id" BIGSERIAL PRIMARY KEY, "mediaId" TEXT NOT NULL, "conta" TEXT NOT NULL, "tipo" TEXT,
    "postadoEm" TIMESTAMPTZ, "coletadoEm" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "horas" NUMERIC(8,2),
    "alcance" INTEGER, "views" INTEGER, "curtidas" INTEGER, "comentarios" INTEGER, "salvos" INTEGER,
    "compartilhamentos" INTEGER, "interacoes" INTEGER, "respostas" INTEGER,
    "pecaId" TEXT, "link" TEXT, "legenda" TEXT, "bruto" JSONB)`,
  `CREATE INDEX IF NOT EXISTS "SiMetrica_media_idx" ON "SiMetrica" ("mediaId", "coletadoEm")`,
  `CREATE INDEX IF NOT EXISTS "SiMetrica_conta_idx" ON "SiMetrica" ("conta", "postadoEm")`,
  `CREATE TABLE IF NOT EXISTS "SiDiaLoja" (
    "dia" DATE NOT NULL, "conta" TEXT NOT NULL, "lojaId" TEXT, "lojaNome" TEXT,
    "posts" INTEGER NOT NULL DEFAULT 0, "alcance" INTEGER, "interacoes" INTEGER,
    "entradasCamera" INTEGER, "entradasContagem" INTEGER, "vendas" INTEGER, "valor" NUMERIC(14,2),
    "comentariosLoja" INTEGER, "comparacao" JSONB, "criadoEm" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY ("dia", "conta"))`,
  `CREATE TABLE IF NOT EXISTS "SiEvolucao" (
    "dia" DATE PRIMARY KEY, "dados" JSONB NOT NULL, "criadoEm" TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
  `CREATE TABLE IF NOT EXISTS "SiComentarioLoja" (
    "id" TEXT PRIMARY KEY, "lojaId" TEXT, "conta" TEXT, "dia" DATE NOT NULL, "texto" TEXT NOT NULL,
    "pecaId" TEXT, "link" TEXT, "reacao" TEXT, "autorId" TEXT, "autorNome" TEXT,
    "criadoEm" TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
  `CREATE INDEX IF NOT EXISTS "SiComentarioLoja_dia_idx" ON "SiComentarioLoja" ("dia")`,
  // Configuração com versões: cada mudança é uma linha nova (nada se perde).
  `CREATE TABLE IF NOT EXISTS "SiConfig" (
    "id" BIGSERIAL PRIMARY KEY, "chave" TEXT NOT NULL, "valor" JSONB NOT NULL, "autorId" TEXT,
    "criadoEm" TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
  `CREATE OR REPLACE FUNCTION si_historico_nao_se_apaga() RETURNS trigger AS $$
    BEGIN RAISE EXCEPTION 'Histórico da Super Inteligência não se apaga (% em %).', TG_OP, TG_TABLE_NAME; END; $$ LANGUAGE plpgsql`,
];

function gatilhos() {
  const out = [];
  for (const t of TABELAS_HISTORICO) {
    out.push(`DO $$ BEGIN IF to_regclass('"${t}"') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = '${t}_sem_apagar') THEN
      CREATE TRIGGER "${t}_sem_apagar" BEFORE DELETE ON "${t}" FOR EACH ROW EXECUTE FUNCTION si_historico_nao_se_apaga(); END IF; END $$`);
    out.push(`DO $$ BEGIN IF to_regclass('"${t}"') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = '${t}_sem_truncar') THEN
      CREATE TRIGGER "${t}_sem_truncar" BEFORE TRUNCATE ON "${t}" FOR EACH STATEMENT EXECUTE FUNCTION si_historico_nao_se_apaga(); END IF; END $$`);
  }
  for (const t of IMUTAVEIS) {
    out.push(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = '${t}_sem_mudar') THEN
      CREATE TRIGGER "${t}_sem_mudar" BEFORE UPDATE ON "${t}" FOR EACH ROW EXECUTE FUNCTION si_historico_nao_se_apaga(); END IF; END $$`);
  }
  return out;
}

let pronto = null;
function ensureSchema(db) {
  if (!pronto) {
    pronto = (async () => {
      for (const s of [...DDL, ...gatilhos()]) await db.$executeRawUnsafe(s);
    })().catch((e) => { pronto = null; throw e; });
  }
  return pronto;
}

// ---------- datas no horário da Paraíba ----------
function hoje(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
const inicioDia = (dia) => new Date(`${dia}T00:00:00-03:00`);
const fimDia = (dia) => new Date(inicioDia(dia).getTime() + 86400000);
const somaDias = (dia, n) => hoje(new Date(inicioDia(dia).getTime() + n * 86400000 + 3600000));
const ehDia = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(inicioDia(v).getTime());
const SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const diaSemana = (d) => SEMANA[new Date(new Date(d).toLocaleString('en-US', { timeZone: TZ })).getDay()];
const horaLocal = (d) => new Date(new Date(d).toLocaleString('en-US', { timeZone: TZ })).getHours();

// ---------- configuração (só acrescenta) ----------
const PADRAO = { metaDia: 6, reservaMinima: 3, campanha: 'Meu presente de Natal é na Sports & Tennis', coletaLigada: true };
async function config(db) {
  await ensureSchema(db);
  const rows = await db.$queryRawUnsafe(`SELECT DISTINCT ON ("chave") "chave", "valor" FROM "SiConfig" ORDER BY "chave", "id" DESC`);
  const c = { ...PADRAO };
  for (const r of rows) if (r.chave in PADRAO) c[r.chave] = r.valor;
  return c;
}
async function salvarConfig(db, b, autorId) {
  const atual = await config(db);
  for (const k of Object.keys(PADRAO)) {
    if (!(k in (b || {}))) continue;
    let v = b[k];
    if (typeof PADRAO[k] === 'number') { v = Math.trunc(Number(v)); if (!(v >= 0 && v <= 100)) throw falha(400, `${k} inválido.`); }
    if (typeof PADRAO[k] === 'boolean') v = !!v;
    if (typeof PADRAO[k] === 'string') { v = String(v || '').trim().slice(0, 300); if (!v) throw falha(400, `${k} vazio.`); }
    if (JSON.stringify(v) === JSON.stringify(atual[k])) continue;
    await db.$executeRawUnsafe(`INSERT INTO "SiConfig" ("chave", "valor", "autorId") VALUES ($1, $2::jsonb, $3)`, k, JSON.stringify(v), autorId || null);
  }
  return config(db);
}

// ---------- lojas ----------
async function lojasDasContas(db) {
  const lojas = await db.$queryRawUnsafe(`SELECT "id", "code", "name", "mall", "city" FROM "Store" WHERE "active" = true`).catch(() => []);
  return CONTAS.map((c) => {
    if (!c.loja) return { ...c, loja: null, lojaId: null, lojaCode: null };
    const achou = lojas.filter((l) => c.loja.test(`${l.name} ${l.mall || ''} ${l.city || ''}`) && !/barat|ecommerce|e-commerce/i.test(l.name));
    const l = achou.length === 1 ? achou[0] : null; // dois candidatos = não chuta
    return { ...c, loja: l ? l.name : null, lojaId: l ? l.id : null, lojaCode: l ? l.code : null };
  });
}

module.exports = { TZ, CONTAS, DDL, novoId, falha, ensureSchema, hoje, inicioDia, fimDia, somaDias, ehDia, diaSemana, horaLocal, config, salvarConfig, lojasDasContas, TABELAS_HISTORICO };
