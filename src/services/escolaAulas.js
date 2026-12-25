// Escola — aulas que viram ação automática na venda (Seção 14).
// Liga ao módulo Escola que já existe (questionário invertido, src/services/escolaInvertido.js):
// a trilha é a ordem das aulas; o molde do hábito é a aula ativa presa ao gatilho dela,
// marcada com um toque a cada atendimento e medida contra as vendas que o sistema já tem.
//
// O texto das aulas e dos fundamentos fica no BANCO, nunca neste arquivo (repositório público).
// Guarda só contagens agregadas por vendedor e dia. Os horários dos toques do dia ficam na
// própria linha do dia até ela ser fechada (dia seguinte) e depois são apagados.
const crypto = require('crypto');

const TZ_MS = 3 * 3600000; // America/Fortaleza, UTC-3 fixo
const id = () => crypto.randomUUID();
const ymd = (d) => new Date(new Date(d).getTime() - TZ_MS).toISOString().slice(0, 10);
const dayStart = (day) => new Date(day + 'T03:00:00.000Z');
const addDays = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const asDay = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v || '').slice(0, 10));
const fail = (msg, extra) => Object.assign(new Error(msg), { expose: true }, extra || {});
const txt = (v, max) => String(v == null ? '' : v).trim().slice(0, max);

// Limites editáveis pelo dono (tela da Escola). Estes são só o começo.
const LIMITES_PADRAO = { taxaMin: 80, semanas: 3, minPorSemana: 5, janelaMin: 30 };

// Checklist semanal do dono por loja. Os rótulos são da teoria do progresso (Amabile).
const CHECKLIST = [
  { key: 'meta', grupo: 'Catalisadores', label: 'Meta clara' },
  { key: 'liberdade', grupo: 'Catalisadores', label: 'Liberdade para abordar do seu jeito' },
  { key: 'grade', grupo: 'Catalisadores', label: 'Grade no estoque' },
  { key: 'ajuda', grupo: 'Catalisadores', label: 'Ajuda quando trava' },
  { key: 'erro', grupo: 'Catalisadores', label: 'Erro tratado como aprendizado, sem castigo' },
  { key: 'respeito', grupo: 'Nutrientes', label: 'Respeito' },
  { key: 'incentivo', grupo: 'Nutrientes', label: 'Incentivo' },
  { key: 'apoio', grupo: 'Nutrientes', label: 'Apoio' },
  { key: 'pertencer', grupo: 'Nutrientes', label: 'Pertencer' },
];
const PUXA = { ganho: 'Ganho (comissão)', cliente: 'Cliente que voltou', melhorar: 'Melhorar (taxa da ação)' };

let ready = null;
function ensureSchema(prisma) {
  if (!ready) {
    ready = (async () => {
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "EscolaAula" (
        "id" TEXT PRIMARY KEY, "ordem" INTEGER NOT NULL DEFAULT 0, "titulo" TEXT NOT NULL DEFAULT '',
        "oQueE" TEXT, "pesquisa" TEXT, "gatilho" TEXT, "acao" TEXT, "numero" TEXT,
        "status" TEXT NOT NULL DEFAULT 'rascunho', "acaoDesde" TIMESTAMP(3) NOT NULL DEFAULT NOW(),
        "publicadaAt" TIMESTAMP(3), "updatedById" TEXT,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT NOW(), "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT NOW())`);
      // Uma linha por aula que o vendedor fez ou está fazendo. Só uma ATIVA por vendedor.
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "EscolaAulaVendedor" (
        "id" TEXT PRIMARY KEY, "sellerId" TEXT NOT NULL, "aulaId" TEXT NOT NULL,
        "status" TEXT NOT NULL DEFAULT 'ATIVA', "startDay" DATE NOT NULL, "endedAt" TIMESTAMP(3),
        "motivo" TEXT, "byId" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT NOW())`);
      await prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "EscolaAulaVendedor_ativa" ON "EscolaAulaVendedor" ("sellerId") WHERE "status" = 'ATIVA'`);
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "EscolaAcaoDia" (
        "sellerId" TEXT NOT NULL, "day" DATE NOT NULL, "aulaId" TEXT NOT NULL,
        "feitas" INTEGER NOT NULL DEFAULT 0, "naoFeitas" INTEGER NOT NULL DEFAULT 0,
        "vendasCom" INTEGER NOT NULL DEFAULT 0, "vendasSem" INTEGER NOT NULL DEFAULT 0,
        "toques" JSONB, "fechado" BOOLEAN NOT NULL DEFAULT false,
        PRIMARY KEY ("sellerId", "day", "aulaId"))`);
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "EscolaConfig" (
        "key" TEXT PRIMARY KEY, "value" JSONB NOT NULL, "updatedById" TEXT, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT NOW())`);
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "EscolaPuxa" (
        "sellerId" TEXT PRIMARY KEY, "tipo" TEXT NOT NULL, "updatedById" TEXT, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT NOW())`);
      // Aviso ao vendedor: troca de aula, troca de compromisso, mudança de meta. Sempre com o porquê.
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "EscolaAviso" (
        "id" TEXT PRIMARY KEY, "sellerId" TEXT NOT NULL, "tipo" TEXT NOT NULL, "texto" TEXT NOT NULL,
        "motivo" TEXT, "byId" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT NOW())`);
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "EscolaAviso_seller" ON "EscolaAviso" ("sellerId", "createdAt")`);
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "EscolaChecklist" (
        "storeId" TEXT NOT NULL, "week" DATE NOT NULL, "answers" JSONB NOT NULL DEFAULT '{}',
        "byId" TEXT, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT NOW(), PRIMARY KEY ("storeId", "week"))`);
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}

// =====================================================================
// PURO (testado em scripts/test-escola-aulas.js)
// =====================================================================

// Aula sem os 4 campos não publica. Gatilho no molde "Quando ___".
function checarAula(a) {
  const x = a || {};
  const falta = [];
  if (!txt(x.oQueE, 2000)) falta.push('O que é');
  const g = txt(x.gatilho, 400);
  if (!g) falta.push('Gatilho');
  else if (!/^quando\s+\S/i.test(g)) falta.push('Gatilho (começa com "Quando ___")');
  if (!txt(x.acao, 1000)) falta.push('Ação');
  if (!txt(x.numero, 300)) falta.push('Número');
  const avisos = [];
  const frases = txt(x.oQueE, 2000).split(/[.!?]+(?:\s|$)/).filter((s) => s.trim()).length;
  if (frases > 3) avisos.push('"O que é" tem ' + frases + ' frases; o combinado é até 3.');
  return { ok: falta.length === 0, falta, avisos };
}

// Liga cada venda ao toque mais recente antes dela, dentro da janela. Cada toque vira no máximo uma venda.
// toques: [[ms, 'f'|'n'], ...]  vendas: [ms, ...]
function atribuir(toques, vendas, janelaMs) {
  const t = (Array.isArray(toques) ? toques : []).map(([ms, k]) => ({ ms: Number(ms), k, usado: false })).sort((a, b) => a.ms - b.ms);
  let vendasCom = 0, vendasSem = 0;
  for (const v of [...(vendas || [])].map(Number).sort((a, b) => a - b)) {
    let best = null;
    for (const x of t) {
      if (x.ms > v) break;
      if (!x.usado && v - x.ms <= janelaMs) best = x;
    }
    if (!best) continue;
    best.usado = true;
    if (best.k === 'f') vendasCom += 1; else vendasSem += 1;
  }
  return { feitas: t.filter((x) => x.k === 'f').length, naoFeitas: t.filter((x) => x.k === 'n').length, vendasCom, vendasSem };
}

// "10 → 3 (30%)". Sem registro não vira zero.
function linhaDia(c) {
  if (!c) return 'sem registro';
  const f = Number(c.feitas) || 0, v = Number(c.vendasCom) || 0;
  return f + ' → ' + v + (f ? ' (' + Math.round((v / f) * 100) + '%)' : '');
}

const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

// Semanas: [{ week, feitas, naoFeitas, vendasCom, vendasSem }] das últimas N semanas fechadas, em ordem.
// Devolve o estado da aula: em treino, automática ou trocar a ação. Falta dado nunca vira zero.
function avaliar(semanas, limites) {
  const L = { ...LIMITES_PADRAO, ...(limites || {}) };
  const ult = (semanas || []).slice(-L.semanas);
  const linhas = ult.map((s) => {
    const eleg = (s.feitas || 0) + (s.naoFeitas || 0);
    return { ...s, elegiveis: eleg, taxa: eleg >= L.minPorSemana ? pct(s.feitas || 0, eleg) : null };
  });
  const semDado = linhas.filter((s) => s.taxa == null).length;
  const marca = linhas.length >= L.semanas && semDado === 0 && linhas.every((s) => s.taxa >= L.taxaMin);
  const sum = (k) => linhas.reduce((a, s) => a + (s[k] || 0), 0);
  const convCom = pct(sum('vendasCom'), sum('feitas'));
  const convSem = pct(sum('vendasSem'), sum('naoFeitas'));
  let estado = 'em treino', motivo;
  if (linhas.length < L.semanas) motivo = 'Ainda não fechou ' + L.semanas + ' semanas com esta aula (' + linhas.length + ' de ' + L.semanas + ').';
  else if (semDado) motivo = semDado + ' semana(s) com menos de ' + L.minPorSemana + ' atendimentos marcados: falta dado.';
  else if (!marca) motivo = 'Marca em menos de ' + L.taxaMin + '% dos atendimentos em alguma das ' + L.semanas + ' semanas.';
  else if (convCom == null || convSem == null) motivo = 'Faz sem lembrete, mas falta dado para comparar com e sem a ação.';
  else if (convCom > convSem) { estado = 'automatica'; motivo = 'Faz sem lembrete e o número mexe: ' + convCom + '% com a ação contra ' + convSem + '% sem.'; }
  else { estado = 'trocar a ação'; motivo = 'Faz sem lembrete, mas o número não mexe: ' + convCom + '% com a ação contra ' + convSem + '% sem. Trocar a ação, não repetir mais.'; }
  return { estado, motivo, marca, convCom, convSem, semanas: linhas };
}

// Meta do mês trava no dia 1: depois disso, mudar exige justificativa.
function metaTravada(month, today) {
  const cur = String(today).slice(0, 7);
  if (month < cur) return true;
  if (month > cur) return false;
  return Number(String(today).slice(8, 10)) > 1;
}

// Linhas do fechamento do dia: as ações aparecem mesmo sem venda. Só o esforço, nada negativo.
function linhasFechamento(rows) {
  return (rows || []).filter((r) => (r.feitas || 0) > 0)
    .sort((a, b) => (b.feitas - a.feitas) || String(a.name).localeCompare(String(b.name)))
    .map((r) => '  • ' + r.name + ': ' + r.feitas + ' ' + (r.feitas === 1 ? 'ação' : 'ações') + (r.vendasCom ? ' → ' + r.vendasCom + ' ' + (r.vendasCom === 1 ? 'venda' : 'vendas') : ''));
}

const primeiroNome = (n) => String(n || '').trim().split(/\s+/)[0] || 'Vendedor';
// Frase só positiva para o grupo ou a reunião.
function fraseDestaque(r) {
  if (!r) return null;
  const quem = 'O ' + primeiroNome(r.name);
  if (r.vendasCom > 0) return quem + ' fez a ação "' + r.titulo + '" ontem e fechou ' + (r.vendasCom === 1 ? 'uma venda' : r.vendasCom === 2 ? 'duas vendas' : r.vendasCom + ' vendas') + ' assim.';
  if (r.feitas > 0) return quem + ' fez a ação "' + r.titulo + '" ' + (r.feitas === 1 ? 'uma vez' : r.feitas + ' vezes') + ' ontem.';
  return null;
}

// Segunda-feira da semana do dia (semana de segunda a domingo).
function weekOf(day) {
  const dow = new Date(day + 'T12:00:00Z').getUTCDay(); // 0 dom
  return addDays(day, dow === 0 ? -6 : 1 - dow);
}

// =====================================================================
// BANCO
// =====================================================================
async function getConfig(prisma, key, fallback) {
  await ensureSchema(prisma);
  const r = await prisma.$queryRawUnsafe(`SELECT "value" FROM "EscolaConfig" WHERE "key" = $1`, key);
  return r[0] ? r[0].value : fallback;
}
async function setConfig(prisma, key, value, userId) {
  await ensureSchema(prisma);
  await prisma.$executeRawUnsafe(`INSERT INTO "EscolaConfig" ("key","value","updatedById","updatedAt") VALUES ($1,$2::jsonb,$3,NOW())
    ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "updatedById" = EXCLUDED."updatedById", "updatedAt" = NOW()`, key, JSON.stringify(value), userId || null);
}
async function limites(prisma) {
  const v = await getConfig(prisma, 'limites', {});
  return { ...LIMITES_PADRAO, ...(v || {}) };
}
async function saveLimites(prisma, raw, userId) {
  const n = (v, min, max) => { const x = Number(v); if (!Number.isFinite(x) || x < min || x > max) throw fail('Limite fora do intervalo.'); return Math.round(x); };
  const v = { taxaMin: n(raw.taxaMin, 1, 100), semanas: n(raw.semanas, 1, 12), minPorSemana: n(raw.minPorSemana, 1, 200), janelaMin: n(raw.janelaMin, 5, 240) };
  await setConfig(prisma, 'limites', v, userId);
  return v;
}

// ---------- aulas ----------
async function aulas(prisma, { publicadas = false } = {}) {
  await ensureSchema(prisma);
  return prisma.$queryRawUnsafe(`SELECT * FROM "EscolaAula" ${publicadas ? `WHERE "status" = 'publicada'` : `WHERE "status" <> 'arquivada'`} ORDER BY "ordem" ASC, "createdAt" ASC`);
}
async function aula(prisma, aid) {
  await ensureSchema(prisma);
  const r = await prisma.$queryRawUnsafe(`SELECT * FROM "EscolaAula" WHERE "id" = $1`, String(aid || ''));
  return r[0] || null;
}
function cleanAula(raw) {
  const a = raw || {};
  return { titulo: txt(a.titulo, 120), oQueE: txt(a.oQueE, 2000), pesquisa: txt(a.pesquisa, 300), gatilho: txt(a.gatilho, 400),
    acao: txt(a.acao, 1000), numero: txt(a.numero, 300), ordem: Number.isInteger(Number(a.ordem)) ? Number(a.ordem) : null };
}
// Salva rascunho ou edita. Aula publicada que fica sem um dos 4 campos é recusada (não despublica sozinha).
async function saveAula(prisma, raw, userId) {
  const a = cleanAula(raw);
  if (!a.titulo) throw fail('Dê um título curto à aula.');
  const cur = raw.id ? await aula(prisma, raw.id) : null;
  if (raw.id && !cur) throw fail('Aula não encontrada.');
  if (cur && cur.status === 'publicada') {
    const c = checarAula(a);
    if (!c.ok) throw fail('Aula publicada não pode ficar sem: ' + c.falta.join(', ') + '.');
  }
  if (cur) {
    // Mudou o gatilho ou a ação: a medição da aula recomeça daqui.
    const mudou = cur.gatilho !== a.gatilho || cur.acao !== a.acao;
    await prisma.$executeRawUnsafe(`UPDATE "EscolaAula" SET "titulo"=$2,"oQueE"=$3,"pesquisa"=$4,"gatilho"=$5,"acao"=$6,"numero"=$7,
      "ordem"=COALESCE($8,"ordem"),"updatedById"=$9,"updatedAt"=NOW() ${mudou ? `,"acaoDesde"=NOW()` : ''} WHERE "id"=$1`,
      cur.id, a.titulo, a.oQueE, a.pesquisa, a.gatilho, a.acao, a.numero, a.ordem, userId || null);
    return aula(prisma, cur.id);
  }
  const max = await prisma.$queryRawUnsafe(`SELECT COALESCE(MAX("ordem"),0)::int AS m FROM "EscolaAula"`);
  const nid = id();
  await prisma.$executeRawUnsafe(`INSERT INTO "EscolaAula" ("id","ordem","titulo","oQueE","pesquisa","gatilho","acao","numero","updatedById") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    nid, a.ordem != null ? a.ordem : (max[0] ? max[0].m : 0) + 1, a.titulo, a.oQueE, a.pesquisa, a.gatilho, a.acao, a.numero, userId || null);
  return aula(prisma, nid);
}
async function publicarAula(prisma, aid) {
  const a = await aula(prisma, aid);
  if (!a) throw fail('Aula não encontrada.');
  const c = checarAula(a);
  if (!c.ok) throw fail('A aula não publica sem os 4 campos. Falta: ' + c.falta.join(', ') + '.', { falta: c.falta });
  await prisma.$executeRawUnsafe(`UPDATE "EscolaAula" SET "status"='publicada',"publicadaAt"=COALESCE("publicadaAt",NOW()),"updatedAt"=NOW() WHERE "id"=$1`, a.id);
  return aula(prisma, a.id);
}
async function arquivarAula(prisma, aid) {
  const em = await prisma.$queryRawUnsafe(`SELECT COUNT(*)::int AS n FROM "EscolaAulaVendedor" WHERE "aulaId"=$1 AND "status"='ATIVA'`, String(aid || ''));
  if (em[0] && em[0].n) throw fail('Tem vendedor com esta aula ativa. Troque a aula dele primeiro (com o porquê).');
  await prisma.$executeRawUnsafe(`UPDATE "EscolaAula" SET "status"='arquivada',"updatedAt"=NOW() WHERE "id"=$1`, String(aid || ''));
}

// ---------- aula do vendedor (trilha) ----------
async function aulasDoVendedor(prisma, sellerId) {
  await ensureSchema(prisma);
  return prisma.$queryRawUnsafe(`SELECT * FROM "EscolaAulaVendedor" WHERE "sellerId"=$1 ORDER BY "createdAt" ASC`, sellerId);
}
async function aviso(prisma, { sellerId, tipo, texto, motivo, byId }) {
  await ensureSchema(prisma);
  await prisma.$executeRawUnsafe(`INSERT INTO "EscolaAviso" ("id","sellerId","tipo","texto","motivo","byId") VALUES ($1,$2,$3,$4,$5,$6)`,
    id(), sellerId, tipo, txt(texto, 600), motivo ? txt(motivo, 1000) : null, byId || null);
}
async function avisos(prisma, sellerId, { dias = 45 } = {}) {
  await ensureSchema(prisma);
  return prisma.$queryRawUnsafe(`SELECT "tipo","texto","motivo","createdAt" FROM "EscolaAviso" WHERE "sellerId"=$1 AND "createdAt" > NOW() - ($2::int * INTERVAL '1 day') ORDER BY "createdAt" DESC LIMIT 20`, sellerId, dias);
}
// Próxima aula publicada da trilha que o vendedor ainda não fez.
async function proximaAula(prisma, sellerId) {
  const feitas = new Set((await aulasDoVendedor(prisma, sellerId)).filter((r) => r.status !== 'TROCADA').map((r) => r.aulaId));
  return (await aulas(prisma, { publicadas: true })).find((a) => !feitas.has(a.id)) || null;
}
async function ativar(prisma, sellerId, aulaId, { motivo, byId, now = new Date() } = {}) {
  try {
    await prisma.$executeRawUnsafe(`INSERT INTO "EscolaAulaVendedor" ("id","sellerId","aulaId","status","startDay","motivo","byId") VALUES ($1,$2,$3,'ATIVA',$4::date,$5,$6)`,
      id(), sellerId, aulaId, ymd(now), motivo || null, byId || null);
  } catch (e) { if (!/unique|duplicate/i.test(String(e.message))) throw e; } // dois toques ao mesmo tempo: fica a que entrou
}
async function ativaDe(prisma, sellerId) {
  const r = await prisma.$queryRawUnsafe(`SELECT * FROM "EscolaAulaVendedor" WHERE "sellerId"=$1 AND "status"='ATIVA' LIMIT 1`, sellerId);
  return r[0] || null;
}
// Garante uma aula ativa: se o vendedor não tem nenhuma, entra a primeira da trilha que falta.
async function garantirAtiva(prisma, sellerId, { now = new Date() } = {}) {
  let a = await ativaDe(prisma, sellerId);
  if (a) return a;
  const prox = await proximaAula(prisma, sellerId);
  if (!prox) return null;
  await ativar(prisma, sellerId, prox.id, { motivo: null, now });
  return ativaDe(prisma, sellerId);
}
// Trocar a aula exige o porquê escrito, visível ao vendedor.
async function trocarAula(prisma, { sellerId, aulaId, motivo, byId, now = new Date() }) {
  const why = txt(motivo, 1000);
  if (why.length < 10) throw fail('Escreva o porquê da troca. O vendedor vai ler.');
  const nova = await aula(prisma, aulaId);
  if (!nova || nova.status !== 'publicada') throw fail('Escolha uma aula publicada.');
  const atual = await ativaDe(prisma, sellerId);
  if (atual && atual.aulaId === nova.id) throw fail('Esta já é a aula ativa do vendedor.');
  const antes = atual ? await aula(prisma, atual.aulaId) : null;
  await prisma.$transaction(async (tx) => {
    if (atual) await tx.$executeRawUnsafe(`UPDATE "EscolaAulaVendedor" SET "status"='TROCADA',"endedAt"=$2,"motivo"=$3,"byId"=$4 WHERE "id"=$1 AND "status"='ATIVA'`, atual.id, now, why, byId || null);
    await tx.$executeRawUnsafe(`INSERT INTO "EscolaAulaVendedor" ("id","sellerId","aulaId","status","startDay","motivo","byId") VALUES ($1,$2,$3,'ATIVA',$4::date,$5,$6)`,
      id(), sellerId, nova.id, ymd(now), why, byId || null);
  });
  await aviso(prisma, { sellerId, tipo: 'aula', texto: (antes ? 'Sua aula mudou de "' + antes.titulo + '" para "' : 'Sua aula agora é "') + nova.titulo + '".', motivo: why, byId });
}

// ---------- toques do atendimento ----------
async function salesMs(prisma, sellerId, day) {
  const rows = await prisma.sale.findMany({ where: { sellerId, status: { not: 'canceled' }, createdAt: { gte: dayStart(day), lt: dayStart(addDays(day, 1)) } }, select: { createdAt: true } });
  return rows.map((s) => new Date(s.createdAt).getTime());
}
async function linhaDoDia(prisma, sellerId, day, aulaId) {
  const r = await prisma.$queryRawUnsafe(`SELECT * FROM "EscolaAcaoDia" WHERE "sellerId"=$1 AND "day"=$2::date AND "aulaId"=$3`, sellerId, day, aulaId);
  return r[0] || null;
}
// Um toque: 'f' = fiz a ação, 'n' = o momento aconteceu e não fiz.
async function tocar(prisma, { sellerId, tipo, now = new Date() }) {
  if (!['f', 'n'].includes(tipo)) throw fail('Toque inválido.');
  const at = await garantirAtiva(prisma, sellerId, { now });
  if (!at) throw fail('Você ainda não tem aula ativa.');
  const day = ymd(now);
  const toque = JSON.stringify([[now.getTime(), tipo]]);
  await prisma.$executeRawUnsafe(`INSERT INTO "EscolaAcaoDia" ("sellerId","day","aulaId","feitas","naoFeitas","toques") VALUES ($1,$2::date,$3,$4,$5,$6::jsonb)
    ON CONFLICT ("sellerId","day","aulaId") DO UPDATE SET "feitas" = "EscolaAcaoDia"."feitas" + $4, "naoFeitas" = "EscolaAcaoDia"."naoFeitas" + $5,
      "toques" = COALESCE("EscolaAcaoDia"."toques",'[]'::jsonb) || $6::jsonb`,
    sellerId, day, at.aulaId, tipo === 'f' ? 1 : 0, tipo === 'n' ? 1 : 0, toque);
  return hoje(prisma, sellerId, { now });
}
// Toque errado: desfaz o último de hoje.
async function desfazer(prisma, { sellerId, now = new Date() }) {
  const at = await ativaDe(prisma, sellerId);
  if (!at) throw fail('Você ainda não tem aula ativa.');
  const day = ymd(now);
  const r = await linhaDoDia(prisma, sellerId, day, at.aulaId);
  const t = r && Array.isArray(r.toques) ? r.toques : [];
  if (!t.length) throw fail('Nada para desfazer hoje.');
  const last = t[t.length - 1];
  await prisma.$executeRawUnsafe(`UPDATE "EscolaAcaoDia" SET "toques" = $4::jsonb, "feitas" = GREATEST(0,"feitas" - $5), "naoFeitas" = GREATEST(0,"naoFeitas" - $6)
    WHERE "sellerId"=$1 AND "day"=$2::date AND "aulaId"=$3`, sellerId, day, at.aulaId, JSON.stringify(t.slice(0, -1)), last[1] === 'f' ? 1 : 0, last[1] === 'n' ? 1 : 0);
  return hoje(prisma, sellerId, { now });
}
// Contagem de um dia: aberto calcula ao vivo com as vendas; fechado já está gravado.
async function contarDia(prisma, row, L) {
  if (row.fechado) return { feitas: row.feitas, naoFeitas: row.naoFeitas, vendasCom: row.vendasCom, vendasSem: row.vendasSem };
  return atribuir(row.toques || [], await salesMs(prisma, row.sellerId, asDay(row.day)), L.janelaMin * 60000);
}
// Fecha os dias passados: grava as vendas ligadas e apaga os horários dos toques.
async function fecharDias(prisma, { now = new Date(), sellerId = null } = {}) {
  await ensureSchema(prisma);
  const L = await limites(prisma);
  const today = ymd(now);
  const rows = await prisma.$queryRawUnsafe(`SELECT * FROM "EscolaAcaoDia" WHERE "fechado" = false AND "day" < $1::date ${sellerId ? `AND "sellerId" = $2` : ''}`, ...(sellerId ? [today, sellerId] : [today]));
  for (const r of rows) {
    const c = await contarDia(prisma, r, L);
    await prisma.$executeRawUnsafe(`UPDATE "EscolaAcaoDia" SET "feitas"=$4,"naoFeitas"=$5,"vendasCom"=$6,"vendasSem"=$7,"toques"=NULL,"fechado"=true
      WHERE "sellerId"=$1 AND "day"=$2::date AND "aulaId"=$3 AND "fechado"=false`, r.sellerId, asDay(r.day), r.aulaId, c.feitas, c.naoFeitas, c.vendasCom, c.vendasSem);
  }
  return rows.length;
}
async function hoje(prisma, sellerId, { now = new Date() } = {}) {
  const at = await ativaDe(prisma, sellerId);
  if (!at) return null;
  const r = await linhaDoDia(prisma, sellerId, ymd(now), at.aulaId);
  if (!r) return { day: ymd(now), registro: false, feitas: 0, naoFeitas: 0, vendasCom: 0, vendasSem: 0, linha: 'sem registro' };
  const c = await contarDia(prisma, r, await limites(prisma));
  return { day: ymd(now), registro: true, ...c, linha: linhaDia(c) };
}

// Semanas fechadas da aula ativa (desde o começo dela e desde a última mudança da ação).
async function semanasDaAula(prisma, at, a, { now = new Date() } = {}) {
  const desde = [asDay(at.startDay), a && a.acaoDesde ? ymd(a.acaoDesde) : '0000-00-00'].sort().pop();
  const primeiraSemana = weekOf(desde) === desde ? desde : addDays(weekOf(desde), 7); // só semana inteira
  const estaSemana = weekOf(ymd(now));
  const rows = await prisma.$queryRawUnsafe(`SELECT "day","feitas","naoFeitas","vendasCom","vendasSem","fechado" FROM "EscolaAcaoDia"
    WHERE "sellerId"=$1 AND "aulaId"=$2 AND "day" >= $3::date AND "day" < $4::date`, at.sellerId, at.aulaId, primeiraSemana, estaSemana);
  const out = [];
  for (let w = primeiraSemana; w < estaSemana; w = addDays(w, 7)) out.push({ week: w, feitas: 0, naoFeitas: 0, vendasCom: 0, vendasSem: 0 });
  for (const r of rows) {
    const s = out.find((x) => x.week === weekOf(asDay(r.day)));
    if (!s) continue;
    s.feitas += r.feitas; s.naoFeitas += r.naoFeitas; s.vendasCom += r.vendasCom; s.vendasSem += r.vendasSem;
  }
  return out;
}
// Avalia a aula ativa. Virou automática: fecha, avisa e libera a próxima da trilha.
async function avaliarVendedor(prisma, sellerId, { now = new Date() } = {}) {
  await fecharDias(prisma, { now, sellerId });
  const at = await ativaDe(prisma, sellerId);
  if (!at) return null;
  const a = await aula(prisma, at.aulaId);
  const L = await limites(prisma);
  const sem = await semanasDaAula(prisma, at, a, { now });
  const av = avaliar(sem, L);
  if (av.estado === 'automatica') {
    const n = await prisma.$executeRawUnsafe(`UPDATE "EscolaAulaVendedor" SET "status"='AUTOMATICA',"endedAt"=$2,"motivo"=$3 WHERE "id"=$1 AND "status"='ATIVA'`, at.id, now, av.motivo);
    if (n) {
      const prox = await proximaAula(prisma, sellerId);
      if (prox) await ativar(prisma, sellerId, prox.id, { motivo: 'Liberada: "' + (a ? a.titulo : 'aula anterior') + '" virou automática.', now });
      await aviso(prisma, { sellerId, tipo: 'automatica', texto: '"' + (a ? a.titulo : 'A aula') + '" virou automática.' + (prox ? ' Próxima aula: "' + prox.titulo + '".' : ' Você terminou a trilha.'), motivo: av.motivo });
    }
  }
  return { ...av, aulaVendedorId: at.id, aulaId: at.aulaId, startDay: asDay(at.startDay), semanas: av.semanas.length ? av.semanas : sem };
}

// Curva semanal (8 semanas, a atual incluída) do vendedor, todas as aulas.
async function curva(prisma, sellerId, { now = new Date(), semanas = 8 } = {}) {
  const L = await limites(prisma);
  const fim = weekOf(ymd(now));
  const ini = addDays(fim, -7 * (semanas - 1));
  const rows = await prisma.$queryRawUnsafe(`SELECT * FROM "EscolaAcaoDia" WHERE "sellerId"=$1 AND "day" >= $2::date`, sellerId, ini);
  const out = [];
  for (let w = ini; w <= fim; w = addDays(w, 7)) out.push({ week: w, registro: false, feitas: 0, naoFeitas: 0, vendasCom: 0, vendasSem: 0 });
  for (const r of rows) {
    const s = out.find((x) => x.week === weekOf(asDay(r.day))); if (!s) continue;
    const c = await contarDia(prisma, r, L);
    s.registro = true; s.feitas += c.feitas; s.naoFeitas += c.naoFeitas; s.vendasCom += c.vendasCom; s.vendasSem += c.vendasSem;
  }
  return out.map((s) => ({ ...s, linha: s.registro ? linhaDia(s) : 'sem registro', taxa: s.registro ? pct(s.feitas, s.feitas + s.naoFeitas) : null }));
}

// ---------- progresso (o que puxa o vendedor) ----------
async function getPuxa(prisma, sellerId) {
  await ensureSchema(prisma);
  const r = await prisma.$queryRawUnsafe(`SELECT "tipo" FROM "EscolaPuxa" WHERE "sellerId"=$1`, sellerId);
  return r[0] ? r[0].tipo : null;
}
async function setPuxa(prisma, sellerId, tipo, userId) {
  await ensureSchema(prisma);
  if (tipo == null || tipo === '') { await prisma.$executeRawUnsafe(`DELETE FROM "EscolaPuxa" WHERE "sellerId"=$1`, sellerId); return null; }
  if (!PUXA[tipo]) throw fail('Escolha ganho, cliente ou melhorar.');
  await prisma.$executeRawUnsafe(`INSERT INTO "EscolaPuxa" ("sellerId","tipo","updatedById","updatedAt") VALUES ($1,$2,$3,NOW())
    ON CONFLICT ("sellerId") DO UPDATE SET "tipo"=EXCLUDED."tipo","updatedById"=EXCLUDED."updatedById","updatedAt"=NOW()`, sellerId, tipo, userId || null);
  return tipo;
}
// Comissão e clientes que voltaram: mesmo cálculo do ranking (rankingCommission + recompra).
async function ganhoECliente(prisma, sellerId, from, to) {
  const { calculateRankingCommissions } = require('./rankingCommission');
  const recompra = require('./recompra');
  const sales = await prisma.sale.findMany({ where: { sellerId, status: { not: 'canceled' }, createdAt: { gte: from, lt: to } },
    select: { id: true, sellerId: true, storeId: true, createdAt: true, totalAmount: true, status: true,
      items: { select: { id: true, productName: true, quantity: true, brand: true, category: true, totalPrice: true, product: { select: { name: true, brand: true, category: true } } } } } });
  const rule = recompra.config();
  const ids = await recompra.recompraSaleIds(prisma, [sellerId], rule).catch(() => new Set());
  const c = calculateRankingCommissions(sales, { start: from, end: to, recompraSaleIds: ids, recompraPct: rule.pct }).get(sellerId);
  return { ganho: c ? c.earnedAmount : 0, cliente: c ? c.recompraCount : 0, vendas: sales.length };
}
async function progresso(prisma, sellerId, { now = new Date() } = {}) {
  const tipo = await getPuxa(prisma, sellerId);
  const today = ymd(now);
  const mes = today.slice(0, 7);
  const [y, m] = mes.split('-').map(Number);
  const antMes = `${m === 1 ? y - 1 : y}-${String(m === 1 ? 12 : m - 1).padStart(2, '0')}`;
  const diaMes = Number(today.slice(8, 10));
  const fimAnt = (() => { const ultimo = new Date(Date.UTC(m === 1 ? y - 1 : y, m === 1 ? 12 : m - 1, 0)).getUTCDate(); return Math.min(diaMes, ultimo); })();
  const atual = await ganhoECliente(prisma, sellerId, dayStart(mes + '-01'), new Date(now.getTime() + 1));
  const antes = await ganhoECliente(prisma, sellerId, dayStart(antMes + '-01'), dayStart(addDays(`${antMes}-${String(fimAnt).padStart(2, '0')}`, 1)));
  const cv = await curva(prisma, sellerId, { now, semanas: 2 });
  const [semAnt, semAtual] = cv;
  return {
    tipo, label: tipo ? PUXA[tipo] : null, ate: today,
    ganho: { atual: atual.ganho, antes: antes.ganho, rotulo: 'Comissão do mês até hoje', comparado: 'mesmo dia do mês passado' },
    cliente: { atual: atual.cliente, antes: antes.cliente, rotulo: 'Clientes que voltaram no mês', comparado: 'mesmo dia do mês passado' },
    melhorar: { atual: semAtual ? semAtual.taxa : null, antes: semAnt ? semAnt.taxa : null, rotulo: 'Atendimentos com a ação nesta semana (%)', comparado: 'semana passada' },
  };
}

// ---------- telas ----------
function publicAula(a) {
  return a && { id: a.id, ordem: a.ordem, titulo: a.titulo, oQueE: a.oQueE, pesquisa: a.pesquisa, gatilho: a.gatilho, acao: a.acao, numero: a.numero, status: a.status };
}
// Tela do vendedor: só os números dele.
async function painelVendedor(prisma, sellerId, { now = new Date() } = {}) {
  await ensureSchema(prisma);
  await garantirAtiva(prisma, sellerId, { now });
  const av = await avaliarVendedor(prisma, sellerId, { now });
  const at = await ativaDe(prisma, sellerId);
  const a = at ? await aula(prisma, at.aulaId) : null;
  const trilha = await aulas(prisma, { publicadas: true });
  const minhas = await aulasDoVendedor(prisma, sellerId);
  const L = await limites(prisma);
  return {
    today: ymd(now), limites: L,
    aula: a ? { ...publicAula(a), desde: asDay(at.startDay), motivo: at.motivo } : null,
    avaliacao: av && at && av.aulaVendedorId === at.id ? { estado: av.estado === 'trocar a ação' ? 'em ajuste' : av.estado, motivo: av.estado === 'trocar a ação' ? 'O dono vai ajustar a ação desta aula.' : av.motivo, semanas: av.semanas } : null,
    hoje: await hoje(prisma, sellerId, { now }),
    curva: await curva(prisma, sellerId, { now }),
    trilha: trilha.map((t) => {
      const r = minhas.filter((x) => x.aulaId === t.id).pop();
      return { id: t.id, ordem: t.ordem, titulo: t.titulo, estado: r ? (r.status === 'ATIVA' ? 'ativa' : r.status === 'AUTOMATICA' ? 'automática' : 'trocada') : 'a fazer' };
    }),
    avisos: await avisos(prisma, sellerId),
    progresso: await progresso(prisma, sellerId, { now }).catch((e) => { console.error('[escolaAulas/progresso]', e.message); return null; }),
  };
}

// Painel do dono: por vendedor, estado da aula, alerta de trocar a ação, puxa, frase do dia.
async function painelDono(prisma, { now = new Date() } = {}) {
  await ensureSchema(prisma);
  await fecharDias(prisma, { now });
  const sellers = await prisma.user.findMany({ where: { role: 'seller', active: true }, select: { id: true, name: true, store: { select: { id: true, name: true } } }, orderBy: { name: 'asc' } });
  const lista = await aulas(prisma);
  const porId = new Map(lista.map((a) => [a.id, a]));
  const rows = [];
  for (const u of sellers) {
    const av = await avaliarVendedor(prisma, u.id, { now });
    const at = await ativaDe(prisma, u.id);
    rows.push({ seller: { id: u.id, name: u.name, store: u.store ? u.store.name : null },
      aula: at && porId.get(at.aulaId) ? { id: at.aulaId, titulo: porId.get(at.aulaId).titulo, desde: asDay(at.startDay) } : null,
      avaliacao: av && at && av.aulaVendedorId === at.id ? av : null,
      hoje: await hoje(prisma, u.id, { now }), puxa: await getPuxa(prisma, u.id) });
  }
  return { today: ymd(now), limites: await limites(prisma), puxaOpcoes: PUXA,
    aulas: lista.map((a) => ({ ...publicAula(a), checagem: checarAula(a) })), sellers: rows, destaque: await destaque(prisma, { now }) };
}

// Frase do dia para o grupo ou a reunião (dia anterior), só positiva.
async function destaque(prisma, { now = new Date() } = {}) {
  await fecharDias(prisma, { now });
  const ontem = addDays(ymd(now), -1);
  const rows = await prisma.$queryRawUnsafe(`SELECT d."sellerId", d."feitas", d."vendasCom", a."titulo" FROM "EscolaAcaoDia" d JOIN "EscolaAula" a ON a."id" = d."aulaId" WHERE d."day" = $1::date AND d."feitas" > 0`, ontem);
  if (!rows.length) return { day: ontem, frase: null, outras: [] };
  const users = await prisma.user.findMany({ where: { id: { in: rows.map((r) => r.sellerId) } }, select: { id: true, name: true } });
  const nome = new Map(users.map((u) => [u.id, u.name]));
  const ord = rows.map((r) => ({ ...r, name: nome.get(r.sellerId) || 'Vendedor' })).sort((a, b) => (b.vendasCom - a.vendasCom) || (b.feitas - a.feitas));
  return { day: ontem, frase: fraseDestaque(ord[0]), outras: ord.slice(1, 4).map(fraseDestaque).filter(Boolean) };
}

// Fechamento do dia (relatório das 21h no grupo de vendas): ações de hoje por vendedor, mesmo sem venda.
async function fechamentoHoje(prisma, { now = new Date() } = {}) {
  await ensureSchema(prisma);
  const L = await limites(prisma);
  const rows = await prisma.$queryRawUnsafe(`SELECT * FROM "EscolaAcaoDia" WHERE "day" = $1::date`, ymd(now));
  if (!rows.length) return [];
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.sellerId))] } }, select: { id: true, name: true } });
  const nome = new Map(users.map((u) => [u.id, u.name]));
  const by = new Map();
  for (const r of rows) {
    const c = await contarDia(prisma, r, L);
    const acc = by.get(r.sellerId) || { name: nome.get(r.sellerId) || 'Vendedor', feitas: 0, vendasCom: 0 };
    acc.feitas += c.feitas; acc.vendasCom += c.vendasCom; by.set(r.sellerId, acc);
  }
  return linhasFechamento([...by.values()]);
}

// ---------- meta do mês (trava no dia 1) ----------
// Recebe as metas que o painel quer gravar e diz quais mudam num mês travado.
async function checarMudancaMeta(prisma, { month, goals, today }) {
  if (!metaTravada(month, today)) return [];
  const atual = new Map((await prisma.$queryRawUnsafe(`SELECT "sellerId","goalCents" FROM "SellerMonthlyGoal" WHERE "month" = $1`, month).catch(() => [])).map((g) => [g.sellerId, Number(g.goalCents)]));
  return (goals || []).map((g) => {
    const para = g.goalCents == null || g.goalCents === '' ? null : Math.round(Number(g.goalCents));
    const de = atual.has(String(g.sellerId)) ? atual.get(String(g.sellerId)) : null;
    return de === para ? null : { sellerId: String(g.sellerId), de, para };
  }).filter(Boolean);
}
async function registrarMudancaMeta(prisma, { month, mudancas, justificativa, byId }) {
  const brl = (c) => (c == null ? 'sem meta' : (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
  const mm = month.split('-').reverse().join('/');
  for (const x of mudancas) {
    await aviso(prisma, { sellerId: x.sellerId, tipo: 'meta', texto: 'Sua meta de ' + mm + ' mudou de ' + brl(x.de) + ' para ' + brl(x.para) + '.', motivo: justificativa, byId });
  }
}

// ---------- checklist semanal do dono ----------
async function checklist(prisma, { week }) {
  await ensureSchema(prisma);
  const w = weekOf(week);
  const stores = await prisma.store.findMany({ where: { active: true }, select: { id: true, name: true, code: true }, orderBy: { code: 'asc' } });
  const rows = await prisma.$queryRawUnsafe(`SELECT "storeId","answers" FROM "EscolaChecklist" WHERE "week" = $1::date`, w);
  const by = new Map(rows.map((r) => [r.storeId, r.answers || {}]));
  return { week: w, itens: CHECKLIST, lojas: stores.map((s) => ({ id: s.id, name: s.name, answers: by.get(s.id) || {} })) };
}
// Cada "não" vira tarefa na agenda (id fixo: não duplica). Virou "sim" e a tarefa não foi feita: sai.
async function saveChecklist(prisma, { storeId, week, answers, byId }) {
  await ensureSchema(prisma);
  const w = weekOf(week);
  const store = await prisma.store.findUnique({ where: { id: String(storeId || '') }, select: { id: true, name: true } });
  if (!store) throw fail('Loja não encontrada.');
  const clean = {};
  for (const it of CHECKLIST) { const v = (answers || {})[it.key]; if (v === 'sim' || v === 'nao') clean[it.key] = v; }
  await prisma.$executeRawUnsafe(`INSERT INTO "EscolaChecklist" ("storeId","week","answers","byId","updatedAt") VALUES ($1,$2::date,$3::jsonb,$4,NOW())
    ON CONFLICT ("storeId","week") DO UPDATE SET "answers"=EXCLUDED."answers","byId"=EXCLUDED."byId","updatedAt"=NOW()`, store.id, w, JSON.stringify(clean), byId || null);
  let tarefas = 0;
  for (const it of CHECKLIST) {
    const tid = `esc-chk-${store.id}-${w}-${it.key}`.slice(0, 190);
    if (clean[it.key] === 'nao') {
      await prisma.agendaActivity.upsert({ where: { id: tid },
        create: { id: tid, title: 'Escola · ' + store.name + ': ' + it.label, type: 'outro', date: dayStart(w), storeId: store.id, note: 'Checklist semanal da Escola (' + it.grupo + '): veio "não" na semana de ' + w.split('-').reverse().join('/') + '.' },
        update: {} });
      tarefas += 1;
    } else {
      await prisma.agendaActivity.deleteMany({ where: { id: tid, done: false } });
    }
  }
  return { week: w, answers: clean, tarefas };
}

// ---------- Relatório pro Claude (sem nome, CPF ou telefone de cliente) ----------
async function relatorioClaude(prisma, { now = new Date() } = {}) {
  const P = await painelDono(prisma, { now });
  const L = [];
  L.push('# Escola — aulas e ações (' + P.today + ')');
  L.push('Limites: marca em ≥ ' + P.limites.taxaMin + '% dos atendimentos por ' + P.limites.semanas + ' semanas (mín. ' + P.limites.minPorSemana + '/semana); venda ligada ao toque até ' + P.limites.janelaMin + ' min depois.');
  L.push('');
  L.push('## Aulas');
  for (const a of P.aulas) L.push('- [' + a.status + '] ' + a.ordem + '. ' + a.titulo + (a.checagem.ok ? '' : ' (falta: ' + a.checagem.falta.join(', ') + ')'));
  L.push('');
  L.push('## Vendedores');
  for (const s of P.sellers) {
    const av = s.avaliacao;
    L.push('- ' + s.seller.name + (s.seller.store ? ' (' + s.seller.store + ')' : '') + ': ' + (s.aula ? 'aula "' + s.aula.titulo + '" desde ' + s.aula.desde : 'sem aula ativa')
      + ' · hoje ' + (s.hoje ? s.hoje.linha : 'sem registro') + (av ? ' · ' + av.estado + ': ' + av.motivo : ''));
  }
  if (P.destaque && P.destaque.frase) { L.push(''); L.push('## Destaque de ontem'); L.push(P.destaque.frase); }
  return L.join('\n');
}

module.exports = {
  LIMITES_PADRAO, CHECKLIST, PUXA, ensureSchema,
  checarAula, atribuir, linhaDia, avaliar, metaTravada, linhasFechamento, fraseDestaque, weekOf,
  getConfig, setConfig, limites, saveLimites, aulas, aula, saveAula, publicarAula, arquivarAula,
  garantirAtiva, trocarAula, tocar, desfazer, fecharDias, hoje, avaliarVendedor, curva, getPuxa, setPuxa, progresso,
  painelVendedor, painelDono, destaque, fechamentoHoje, checarMudancaMeta, registrarMudancaMeta, aviso, avisos,
  checklist, saveChecklist, relatorioClaude, ymd, addDays,
};
