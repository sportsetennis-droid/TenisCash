'use strict';
// Código paraibano do esporte (docs/narrativa-da-marca.md, itens 2.5 a 2.9, 3.2, 3.3 e 6).
// O ganho social da Sports & Tennis é o código daqui: sotaque, lugares, jeito e conquistas da Paraíba.
//  - Cadastros LugarDaqui e ExpressaoDaqui: só entra em texto o que está ativo.
//  - alertas(): avisos que não bloqueiam (rivalidade, marca global, expressões demais, lugar fora do cadastro).
//  - conferirRoteiro(): recusas da Seção 19 (lugar fora do cadastro, expressão fora do cadastro ou mais de duas).
//  - PostRede: registro dos posts e comparação da taxa de compartilhamento (código daqui × posts de agora).
// Tabelas criadas no boot (o deploy não roda migração), sem apagar nada.

const crypto = require('crypto');

const CIDADES = { JOAO_PESSOA: 'João Pessoa', CAMPINA_GRANDE: 'Campina Grande' };
const TIPOS = ['CODIGO_DAQUI', 'ATUAL'];
const REGRAS_CHECKLIST = [9, 10, 11, 12];
const JANELA_DIAS = 28;
const MINIMO_POSTS = 4; // Proposta: menos de 4 posts com dado em algum tipo = "Sem base"
const MAX_EXPRESSOES = 2; // Proposta

const LUGARES_SEED = [
  ['Orla de Tambaú', 'JOAO_PESSOA'], ['Orla do Cabo Branco', 'JOAO_PESSOA'], ['Ponta do Seixas', 'JOAO_PESSOA'],
  ['Farol do Cabo Branco', 'JOAO_PESSOA'], ['Praia do Bessa', 'JOAO_PESSOA'], ['Praia de Manaíra', 'JOAO_PESSOA'],
  ['Parque Solon de Lucena (Lagoa)', 'JOAO_PESSOA'], ['Parque Arruda Câmara (Bica)', 'JOAO_PESSOA'], ['Rio Sanhauá', 'JOAO_PESSOA'],
  ['Açude Velho', 'CAMPINA_GRANDE'], ['Parque do Povo', 'CAMPINA_GRANDE'], ['Açude de Bodocongó', 'CAMPINA_GRANDE'],
];
const EXPRESSOES_SEED = [
  ['avexado', 'com pressa'], ['aperreado', 'aflito, agoniado'], ['arretado', 'muito bom; valente'], ['se avexe não', 'calma, sem pressa'],
  ['oxe', 'espanto'], ['vixe', 'surpresa'], ['visse', 'né?, entendeu?'], ['massa', 'legal'],
];

// Expressões regionais conhecidas: se aparecem e não estão ativas no cadastro, o roteiro é recusado.
const REGIONAIS = ['oxente', 'eita', 'abestado', 'cabra da peste', 'aperreio', 'avexe', 'mainha', 'painho', 'bichinho', 'pirangueiro',
  'arretada', 'arretados', 'avexada', 'aperreada', 'mangar', 'botar boneco', 'arrodear', 'miseravi', 'oxi', 'vixi', 'massa demais'];

// Marcas de fora (comparação técnica é proibida, regra 11). "On" só com O maiúsculo.
const MARCAS_GLOBAIS = ['nike', 'adidas', 'asics', 'mizuno', 'hoka', 'puma', 'new balance', 'olympikus', 'skechers', 'brooks', 'saucony',
  'under armour', 'fila', 'umbro', 'joma', 'penalty', 'reebok', 'salomon', 'diadora', 'kappa', 'topper', 'converse'];
const TERMOS_TECNICOS = /\b(amortecimento|placa|tecnologia|melhor (do )?que)\b/;

const NOMES_DA_MARCA = ['Sports & Tennis', 'Esportes e Tênis', 'Sports', 'Tennis', 'Esportes'];
const LOJAS = ['Tambiá', 'Praia de Manaíra', 'Praia de Tambaú', 'Praia do Bessa', 'Rainha da Borborema', 'Liv Mall', 'Pirâmide', 'Parahyba Mall', 'Shopping Tambiá'];
const CIDADES_NOMES = ['João Pessoa', 'Campina Grande', 'Campina', 'Paraíba', 'Cabedelo'];

const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const palavra = (k) => new RegExp(`(?<![\\p{L}\\p{N}])${esc(k)}(?![\\p{L}\\p{N}])`, 'u');
const tira = (s) => semAcento(s).replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim();
function falha(status, msg) { const e = new Error(msg); e.status = status; return e; }

// ------------------------------------------------------------- banco
async function ensureSchema(db) {
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "LugarDaqui" (
    "id" TEXT PRIMARY KEY, "nome" TEXT NOT NULL UNIQUE, "cidade" TEXT NOT NULL CHECK ("cidade" IN ('JOAO_PESSOA','CAMPINA_GRANDE')),
    "ativo" BOOLEAN NOT NULL DEFAULT true, "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "atualizadoPor" TEXT)`);
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "ExpressaoDaqui" (
    "id" TEXT PRIMARY KEY, "expressao" TEXT NOT NULL UNIQUE, "significado" TEXT NOT NULL DEFAULT '',
    "ativo" BOOLEAN NOT NULL DEFAULT true, "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "atualizadoPor" TEXT)`);
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PostRede" (
    "id" TEXT PRIMARY KEY, "data" DATE NOT NULL, "titulo" TEXT NOT NULL,
    "tipo" TEXT NOT NULL CHECK ("tipo" IN ('CODIGO_DAQUI','ATUAL')), "abordagens" INTEGER[] NOT NULL DEFAULT '{}',
    "alcance" INTEGER, "compartilhamentos" INTEGER, "salvamentos" INTEGER, "link" TEXT, "criadoPorId" TEXT,
    "alertas" JSONB NOT NULL DEFAULT '[]', "regrasConferidas" INTEGER[] NOT NULL DEFAULT '{}', "aprovadoEm" TIMESTAMP(3), "aprovadoPorId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "PostRede_data_idx" ON "PostRede" ("data")`);
  for (const [nome, cidade] of LUGARES_SEED) {
    await db.$executeRawUnsafe(`INSERT INTO "LugarDaqui" ("id","nome","cidade") VALUES ($1,$2,$3) ON CONFLICT ("nome") DO NOTHING`, idSeed('l', nome), nome, cidade);
  }
  for (const [expressao, significado] of EXPRESSOES_SEED) {
    await db.$executeRawUnsafe(`INSERT INTO "ExpressaoDaqui" ("id","expressao","significado") VALUES ($1,$2,$3) ON CONFLICT ("expressao") DO NOTHING`, idSeed('e', expressao), expressao, significado);
  }
}
const idSeed = (p, s) => p + crypto.createHash('md5').update(s).digest('hex').slice(0, 23);

async function lugares(db, { soAtivos = false } = {}) {
  await ensureSchema(db);
  return db.$queryRawUnsafe(`SELECT "id","nome","cidade","ativo" FROM "LugarDaqui" ${soAtivos ? 'WHERE "ativo"' : ''} ORDER BY "cidade", "nome"`);
}
async function expressoes(db, { soAtivos = false } = {}) {
  await ensureSchema(db);
  return db.$queryRawUnsafe(`SELECT "id","expressao","significado","ativo" FROM "ExpressaoDaqui" ${soAtivos ? 'WHERE "ativo"' : ''} ORDER BY "expressao"`);
}
async function salvarLugar(db, b, quem) {
  await ensureSchema(db);
  const nome = String(b.nome || '').trim(); const cidade = String(b.cidade || '').trim().toUpperCase();
  if (b.id) {
    const r = await db.$queryRawUnsafe(`UPDATE "LugarDaqui" SET "nome" = COALESCE(NULLIF($2,''), "nome"), "cidade" = COALESCE(NULLIF($3,''), "cidade"),
      "ativo" = COALESCE($4, "ativo"), "atualizadoPor" = $5 WHERE "id" = $1 RETURNING "id","nome","cidade","ativo"`,
    String(b.id), nome, CIDADES[cidade] ? cidade : '', typeof b.ativo === 'boolean' ? b.ativo : null, quem || null);
    if (!r[0]) throw falha(404, 'Lugar não encontrado.');
    return r[0];
  }
  if (!nome || nome.length > 120) throw falha(400, 'Nome do lugar vazio ou longo demais.');
  if (!CIDADES[cidade]) throw falha(400, 'Cidade: JOAO_PESSOA ou CAMPINA_GRANDE.');
  const r = await db.$queryRawUnsafe(`INSERT INTO "LugarDaqui" ("id","nome","cidade","atualizadoPor") VALUES ($1,$2,$3,$4) ON CONFLICT ("nome") DO UPDATE SET "ativo" = true
    RETURNING "id","nome","cidade","ativo"`, crypto.randomUUID(), nome, cidade, quem || null);
  return r[0];
}
async function salvarExpressao(db, b, quem) {
  await ensureSchema(db);
  const ex = String(b.expressao || '').trim().toLowerCase(); const sig = String(b.significado || '').trim();
  if (b.id) {
    const r = await db.$queryRawUnsafe(`UPDATE "ExpressaoDaqui" SET "expressao" = COALESCE(NULLIF($2,''), "expressao"), "significado" = COALESCE(NULLIF($3,''), "significado"),
      "ativo" = COALESCE($4, "ativo"), "atualizadoPor" = $5 WHERE "id" = $1 RETURNING "id","expressao","significado","ativo"`,
    String(b.id), ex, sig, typeof b.ativo === 'boolean' ? b.ativo : null, quem || null);
    if (!r[0]) throw falha(404, 'Expressão não encontrada.');
    return r[0];
  }
  if (!ex || ex.length > 60) throw falha(400, 'Expressão vazia ou longa demais.');
  const r = await db.$queryRawUnsafe(`INSERT INTO "ExpressaoDaqui" ("id","expressao","significado","atualizadoPor") VALUES ($1,$2,$3,$4)
    ON CONFLICT ("expressao") DO UPDATE SET "ativo" = true, "significado" = COALESCE(NULLIF(EXCLUDED."significado",''), "ExpressaoDaqui"."significado")
    RETURNING "id","expressao","significado","ativo"`, crypto.randomUUID(), ex, sig, quem || null);
  return r[0];
}

// ------------------------------------------------------------- análise de texto
const JP = '(?:joao pessoa|jp|pessoense)';
const CG = '(?:campina grande|campina|campinense)';
const LIGA = '(?:contra|melhor (?:do )?que|pior (?:do )?que|\\sx\\s)';
const RIVAL = [new RegExp(`\\b${JP}\\b[^.!?\\n]{0,60}?${LIGA}[^.!?\\n]{0,60}?\\b${CG}\\b`), new RegExp(`\\b${CG}\\b[^.!?\\n]{0,60}?${LIGA}[^.!?\\n]{0,60}?\\b${JP}\\b`)];

function expressoesNoTexto(texto, lista) {
  const s = semAcento(texto);
  return (lista || []).map((e) => (typeof e === 'string' ? e : e.expressao)).filter((e) => e && palavra(semAcento(e)).test(s));
}

// "na/no/em/da" + nome com inicial maiúscula ("na Praia de Copacabana")
const CAP = "[A-ZÀ-Ý][\\p{L}'’]+";
const LUGAR_PREP = new RegExp(`(?<![\\p{L}])(?:na|no|em|da|do|nas|nos)\\s+(${CAP}(?:\\s+(?:(?:de|do|da|dos|das)\\s+)?${CAP})*)`, 'gu');
function lugaresCitados(texto) {
  const out = [];
  for (const m of String(texto || '').matchAll(LUGAR_PREP)) out.push(m[1]);
  return out;
}
function lugarConhecido(nome, lista) {
  const k = tira(nome);
  if (!k) return true;
  return (lista || []).some((l) => { const n = tira(typeof l === 'string' ? l : l.nome); return n === k || n.includes(k) || k.includes(n); });
}
const IGNORAR = [...NOMES_DA_MARCA, ...LOJAS, ...CIDADES_NOMES];
function ignorado(nome) {
  const k = tira(nome);
  return IGNORAR.some((i) => { const n = tira(i); return k === n || k.startsWith(n + ' ') || n.startsWith(k); })
    || MARCAS_GLOBAIS.some((m) => k === m || k.startsWith(m + ' ')) || k === 'on';
}

// Item 3.3: alertas que não bloqueiam. lista = { lugares, expressoes } (ativos do cadastro).
function alertas(texto, { lugares: ls = [], expressoes: es = [] } = {}) {
  const t = String(texto || ''); const s = semAcento(t); const out = [];
  if (RIVAL.some((rx) => rx.test(s))) out.push({ tipo: 'rivalidade', aviso: 'O texto põe João Pessoa e Campina uma contra a outra. Nunca rivalidade entre cidades (regra 10).' });
  const marca = MARCAS_GLOBAIS.find((m) => palavra(m).test(s)) || (/(?<![\p{L}])On(?![\p{L}])/u.test(t) ? 'On' : null);
  if (marca && TERMOS_TECNICOS.test(s)) out.push({ tipo: 'marca_global', aviso: `Comparação técnica com marca de fora ("${marca}"). Nunca comparar amortecimento, placa ou tecnologia (regra 11).` });
  const ex = expressoesNoTexto(t, es);
  if (ex.length > MAX_EXPRESSOES) out.push({ tipo: 'expressoes_demais', aviso: `${ex.length} expressões do cadastro (${ex.join(', ')}). No máximo ${MAX_EXPRESSOES} por texto (regra 16).` });
  const fora = [...new Set(lugaresCitados(t).filter((n) => !ignorado(n) && !lugarConhecido(n, ls)))];
  for (const n of fora) out.push({ tipo: 'lugar_fora', aviso: `Confira o lugar: "${n}" não está no cadastro de lugares daqui (regra 13).` });
  return out;
}

// Item 2.9: recusas do roteiro (Seção 19). permitidos = lugares ativos da cidade da loja.
function conferirRoteiro(campos, { permitidos = [], expressoes: es = [], detectados = [] } = {}) {
  const erros = [];
  const textos = Object.entries(campos || {}).filter(([, v]) => typeof v === 'string');
  const todo = textos.map(([, v]) => v).join(' \n ');
  const ex = [...new Set(expressoesNoTexto(todo, es))];
  if (ex.length > MAX_EXPRESSOES) erros.push({ campo: 'roteiro', erro: `mais de ${MAX_EXPRESSOES} expressões daqui: ${ex.join(', ')}` });
  const ativas = new Set(es.map((e) => semAcento(typeof e === 'string' ? e : e.expressao)));
  for (const r of REGIONAIS) if (!ativas.has(semAcento(r)) && palavra(r).test(semAcento(todo))) erros.push({ campo: 'roteiro', erro: `expressão fora do cadastro: "${r}"` });
  for (const [campo, v] of textos) {
    const nomes = [...lugaresCitados(v), ...detectados.filter((d) => d.campo === campo).map((d) => d.nome)];
    const vistos = new Set(); let usados = 0;
    for (const n of nomes) {
      if (ignorado(n) && !/^(praia|orla|parque|acude|rio|farol|ponta)\b/.test(tira(n))) continue;
      const k = tira(n); if (vistos.has(k)) continue; vistos.add(k);
      if (!lugarConhecido(n, permitidos)) erros.push({ campo, erro: `lugar fora do cadastro de lugares daqui: "${n}"` });
      else usados++;
    }
    if (usados > 1) erros.push({ campo, erro: 'mais de um lugar daqui no mesmo roteiro' });
  }
  return { ok: erros.length === 0, erros };
}

// cidades das lojas → cidade do roteiro (só se for uma)
function cidadeDasLojas(cidades) {
  const set = new Set((cidades || []).map((c) => (/campina/i.test(semAcento(c)) ? 'CAMPINA_GRANDE' : /joao pessoa/i.test(semAcento(c)) ? 'JOAO_PESSOA' : null)).filter(Boolean));
  return set.size === 1 ? [...set][0] : null;
}

// ------------------------------------------------------------- medição (item 6)
// taxa em % com 1 casa, metade para cima, sem erro de ponto flutuante
function taxa(parte, alcance) {
  const p = Number(parte); const a = Number(alcance);
  if (!Number.isFinite(p) || !Number.isFinite(a) || a <= 0 || parte == null || alcance == null) return null;
  return Math.floor((p * 1000 * 2 + a) / (2 * a)) / 10;
}
const fmt = (x) => (x == null ? 'falta dado' : `${String(x.toFixed(1)).replace('.', ',')}%`);

function comparar(posts) {
  const grupos = {};
  for (const tipo of TIPOS) {
    const com = posts.filter((p) => p.tipo === tipo && p.alcance > 0 && p.compartilhamentos != null);
    const alc = com.reduce((s, p) => s + Number(p.alcance), 0); const comp = com.reduce((s, p) => s + Number(p.compartilhamentos), 0);
    grupos[tipo] = { posts: com.length, alcance: alc, compartilhamentos: comp, taxa: com.length ? taxa(comp, alc) : null };
  }
  const c = grupos.CODIGO_DAQUI; const a = grupos.ATUAL;
  let resultado;
  if (c.posts < MINIMO_POSTS || a.posts < MINIMO_POSTS) resultado = 'Sem base';
  else resultado = c.taxa > a.taxa ? 'Código daqui passou' : 'Código daqui não passou';
  return { resultado, codigoDaqui: c, atual: a, minimoPosts: MINIMO_POSTS };
}

function enfeitar(p) {
  const tc = taxa(p.compartilhamentos, p.alcance); const ts = taxa(p.salvamentos, p.alcance);
  return { ...p, data: p.data instanceof Date ? p.data.toISOString().slice(0, 10) : String(p.data).slice(0, 10),
    taxaCompartilhamento: tc, taxaSalvamento: ts, taxaCompartilhamentoTexto: fmt(tc), taxaSalvamentoTexto: fmt(ts), faltaDado: tc == null };
}

const hojeFortaleza = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
function somaDias(dia, n) { const d = new Date(dia + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
const ehDia = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const inteiro = (v) => (v === '' || v == null ? null : Number.isInteger(Number(v)) && Number(v) >= 0 ? Number(v) : NaN);

async function listarPosts(db, { de, ate } = {}) {
  await ensureSchema(db);
  const a = ehDia(ate) ? ate : hojeFortaleza(); const d = ehDia(de) ? de : somaDias(a, -(JANELA_DIAS - 1));
  const rows = await db.$queryRawUnsafe(`SELECT * FROM "PostRede" WHERE "data" BETWEEN $1::date AND $2::date ORDER BY "data" DESC, "criadoEm" DESC`, d, a);
  return { de: d, ate: a, posts: rows.map(enfeitar) };
}
async function comparacao(db, { ate } = {}) {
  const { de, ate: a, posts } = await listarPosts(db, { ate, de: somaDias(ehDia(ate) ? ate : hojeFortaleza(), -(JANELA_DIAS - 1)) });
  return { de, ate: a, janelaDias: JANELA_DIAS, ...comparar(posts), foraDaComparacao: posts.filter((p) => p.faltaDado).map((p) => ({ id: p.id, titulo: p.titulo, motivo: 'falta dado' })) };
}
function validarPost(b, parcial = false) {
  const out = {};
  if (!parcial || b.data !== undefined) { if (!ehDia(b.data)) throw falha(400, 'Data no formato AAAA-MM-DD.'); out.data = b.data; }
  if (!parcial || b.titulo !== undefined) { const t = String(b.titulo || '').trim(); if (!t || t.length > 200) throw falha(400, 'Título vazio ou longo demais.'); out.titulo = t; }
  if (!parcial || b.tipo !== undefined) { if (!TIPOS.includes(b.tipo)) throw falha(400, 'Tipo: CODIGO_DAQUI ou ATUAL.'); out.tipo = b.tipo; }
  if (!parcial || b.abordagens !== undefined) {
    const ab = [...new Set((Array.isArray(b.abordagens) ? b.abordagens : []).map(Number))];
    if (ab.some((n) => !Number.isInteger(n) || n < 1 || n > 20)) throw falha(400, 'Abordagens de 1 a 20.');
    out.abordagens = ab.sort((x, y) => x - y);
  }
  for (const k of ['alcance', 'compartilhamentos', 'salvamentos']) {
    if (parcial && b[k] === undefined) continue;
    const v = inteiro(b[k]); if (Number.isNaN(v)) throw falha(400, `${k}: número inteiro, zero ou mais.`); out[k] = v;
  }
  if (!parcial || b.link !== undefined) { const l = String(b.link || '').trim(); if (l && !/^https:\/\/(www\.)?instagram\.com\//.test(l)) throw falha(400, 'Link do Instagram (https://www.instagram.com/...).'); out.link = l || null; }
  return out;
}
async function salvarPost(db, b, quem, ctx = {}) {
  await ensureSchema(db);
  const v = validarPost(b || {}, !!b.id);
  const al = alertas([v.titulo, b.texto].filter(Boolean).join('\n'), ctx);
  if (b.id) {
    const sets = []; const args = [String(b.id)];
    for (const [k, val] of Object.entries(v)) { args.push(val); sets.push(`"${k}" = $${args.length}${k === 'data' ? '::date' : k === 'abordagens' ? '::int[]' : ''}`); }
    if (b.titulo !== undefined || b.texto !== undefined) { args.push(JSON.stringify(al)); sets.push(`"alertas" = $${args.length}::jsonb`); }
    if (!sets.length) throw falha(400, 'Nada para mudar.');
    const r = await db.$queryRawUnsafe(`UPDATE "PostRede" SET ${sets.join(', ')} WHERE "id" = $1 RETURNING *`, ...args);
    if (!r[0]) throw falha(404, 'Post não encontrado.');
    return enfeitar(r[0]);
  }
  const r = await db.$queryRawUnsafe(`INSERT INTO "PostRede" ("id","data","titulo","tipo","abordagens","alcance","compartilhamentos","salvamentos","link","criadoPorId","alertas")
    VALUES ($1,$2::date,$3,$4,$5::int[],$6,$7,$8,$9,$10,$11::jsonb) RETURNING *`,
  crypto.randomUUID(), v.data, v.titulo, v.tipo, v.abordagens, v.alcance, v.compartilhamentos, v.salvamentos, v.link, quem || null, JSON.stringify(al));
  return enfeitar(r[0]);
}
// Item 3.3: aprovar só com as regras 9, 10, 11 e 12 marcadas
function checarChecklist(regras) {
  const set = new Set((Array.isArray(regras) ? regras : []).map(Number));
  const faltam = REGRAS_CHECKLIST.filter((n) => !set.has(n));
  if (faltam.length) throw falha(400, `Marque as regras ${faltam.join(', ')} antes de aprovar.`);
  return REGRAS_CHECKLIST.slice();
}
async function aprovarPost(db, id, regras, quem) {
  await ensureSchema(db);
  const ok = checarChecklist(regras);
  const r = await db.$queryRawUnsafe(`UPDATE "PostRede" SET "regrasConferidas" = $2::int[], "aprovadoEm" = CURRENT_TIMESTAMP, "aprovadoPorId" = $3 WHERE "id" = $1 RETURNING *`, String(id), ok, quem || null);
  if (!r[0]) throw falha(404, 'Post não encontrado.');
  return enfeitar(r[0]);
}
// Seção 20 (Mecanismo da intenção): taxa de compartilhamento dos posts CODIGO_DAQUI, movimento "comunicação diária com o consumidor"
async function indicador(db, { de, ate } = {}) {
  const { de: d, ate: a, posts } = await listarPosts(db, { de, ate });
  const g = comparar(posts).codigoDaqui;
  return { movimento: 'comunicação diária com o consumidor', fonte: 'PostRede CODIGO_DAQUI', de: d, ate: a, posts: g.posts,
    alcance: g.alcance, compartilhamentos: g.compartilhamentos, taxaCompartilhamento: g.taxa, aviso: g.posts ? null : 'falta dado' };
}

module.exports = {
  CIDADES, TIPOS, REGRAS_CHECKLIST, JANELA_DIAS, MINIMO_POSTS, MAX_EXPRESSOES, LUGARES_SEED, EXPRESSOES_SEED, REGIONAIS,
  ensureSchema, lugares, expressoes, salvarLugar, salvarExpressao,
  alertas, conferirRoteiro, lugaresCitados, expressoesNoTexto, cidadeDasLojas,
  taxa, comparar, validarPost, checarChecklist, listarPosts, comparacao, salvarPost, aprovarPost, indicador, enfeitar,
};
