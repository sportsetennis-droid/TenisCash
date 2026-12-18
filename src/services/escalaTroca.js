// Escala publicada das lojas + troca de dia entre colaboradores (dono 18/12/2026).
// - A escala base (semana a semana, por loja) fica no banco ("EscalaBase"), enviada pelo admin. Nada de nome de funcionário no código.
// - Cada colaborador clica num dia em que trabalha e pede a troca: nova data e horário, sozinho ou combinando com um colega.
// - Sem colega: a troca fica registrada na hora. Com colega: o colega recebe ao entrar e aceita ou recusa; tudo fica registrado.

const crypto = require('crypto');

let ready = null;
function ensureSchema(prisma) {
  if (!ready) {
    ready = (async () => {
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "EscalaBase" (
        "id" TEXT PRIMARY KEY, "dados" JSONB NOT NULL, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT NOW(), "updatedBy" TEXT)`);
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "EscalaTroca" (
        "id" TEXT PRIMARY KEY, "loja" TEXT NOT NULL,
        "solicitanteNome" TEXT NOT NULL, "solicitanteId" TEXT NOT NULL,
        "data" TEXT NOT NULL, "horarioAtual" TEXT NOT NULL,
        "novaData" TEXT, "novoHorario" TEXT,
        "colegaNome" TEXT, "colegaId" TEXT,
        "motivo" TEXT, "status" TEXT NOT NULL,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT NOW(),
        "respondidoEm" TIMESTAMP(3), "respondidoPor" TEXT)`);
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "EscalaTroca_loja" ON "EscalaTroca" ("loja", "createdAt")`);
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}

const VALE = ['aceita', 'registrada']; // trocas que mudam a escala
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const tokens = (s) => norm(s).split(/[^a-z]+/).filter(Boolean);
const hojeYmd = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10); // America/Fortaleza (UTC-3 fixo)
const isYmd = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isHora = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const min = (h) => +h.slice(0, 2) * 60 + +h.slice(3, 5);

// minutos trabalhados de um horário "HH:MM – HH:MM" (desconta 1 h de almoço acima de 6 h)
function minutosDe(h) {
  const m = /^(\d{2}:\d{2}) – (\d{2}:\d{2})$/.exec(h || '');
  if (!m) return 0;
  const t = min(m[2]) - min(m[1]);
  return t > 360 ? t - 60 : Math.max(0, t);
}

function clone(x) { return JSON.parse(JSON.stringify(x)); }

// Aplica as trocas válidas na base. Função pura.
function aplicar(base, trocas) {
  const lojas = clone(base.lojas || []);
  const dia = (loja, nome, ymd) => {
    const L = lojas.find((l) => l.k === loja); if (!L) return null;
    for (const s of L.semanas) for (const p of s.pessoas) if (p.nome === nome) { const d = p.dias.find((x) => x.d === ymd); if (d) return d; }
    return null;
  };
  const trabalha = (d, h, obs) => Object.assign(d, { folga: false, h, obs });
  const folga = (d, obs) => Object.assign(d, { folga: true, h: 'Folga', obs });
  for (const t of trocas.filter((x) => VALE.includes(x.status)).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))) {
    const com = t.colegaNome ? ' com ' + t.colegaNome : '';
    const a = dia(t.loja, t.solicitanteNome, t.data);
    if (a) folga(a, 'troca' + com);
    if (t.novaData) { const b = dia(t.loja, t.solicitanteNome, t.novaData); if (b) trabalha(b, t.novoHorario, 'troca' + com); }
    if (t.colegaNome) {
      const c = dia(t.loja, t.colegaNome, t.data); if (c) trabalha(c, t.horarioAtual, 'troca com ' + t.solicitanteNome);
      if (t.novaData && t.novaData !== t.data) { const e = dia(t.loja, t.colegaNome, t.novaData); if (e && !e.folga) folga(e, 'troca com ' + t.solicitanteNome); }
    }
  }
  for (const L of lojas) for (const s of L.semanas) for (const p of s.pessoas) {
    p.horas = p.dias.reduce((acc, d) => acc + (d.folga ? 0 : (d.h === 'Domingo' ? 480 : minutosDe(d.h))), 0);
    p.folgas = p.dias.filter((d) => d.folga).length;
  }
  return lojas;
}

async function carregarBase(prisma) {
  await ensureSchema(prisma);
  const r = await prisma.$queryRawUnsafe(`SELECT "dados", "updatedAt" FROM "EscalaBase" WHERE "id" = 'atual'`);
  return r[0] ? { ...r[0].dados, atualizadaEm: r[0].updatedAt } : { lojas: [] };
}

async function listarTrocas(prisma, { loja = null } = {}) {
  await ensureSchema(prisma);
  return loja
    ? prisma.$queryRawUnsafe(`SELECT * FROM "EscalaTroca" WHERE "loja" = $1 ORDER BY "createdAt" DESC`, loja)
    : prisma.$queryRawUnsafe(`SELECT * FROM "EscalaTroca" ORDER BY "createdAt" DESC`);
}

// Quem é o usuário na escala (pelo userId gravado na base quando o admin enviou).
function pessoaDoUsuario(base, userId) {
  for (const L of base.lojas || []) for (const p of L.equipe || []) if (p.userId && p.userId === userId) return { loja: L.k, nome: p.nome };
  return null;
}

// Liga cada nome da escala a um usuário ativo da equipe: primeiro nome igual a uma palavra do nome do cadastro,
// preferindo a loja do cadastro. Sem um candidato só, fica sem ligação (o admin informa em "ligar").
async function ligarUsuarios(prisma, base, ligar = {}) {
  const users = await prisma.user.findMany({
    where: { active: true, role: { in: ['seller', 'manager'] } },
    select: { id: true, name: true, role: true, store: { select: { code: true } } },
  });
  const semLigacao = [];
  for (const L of base.lojas) {
    const nomes = [...new Set(L.semanas.flatMap((s) => s.pessoas.map((p) => p.nome)))];
    L.equipe = nomes.map((nome) => {
      const chave = L.k + '/' + nome;
      if (ligar[chave]) { const u = users.find((x) => x.id === ligar[chave]); if (u) return { nome, userId: u.id, cadastro: u.name }; }
      if (/^colaborador/i.test(nome)) return { nome, userId: null };
      const primeiro = tokens(nome)[0];
      let c = users.filter((u) => tokens(u.name).includes(primeiro));
      if (c.length > 1) { const mesma = c.filter((u) => u.store && u.store.code === L.code); if (mesma.length) c = mesma; }
      if (c.length > 1) { const inicio = c.filter((u) => tokens(u.name)[0] === primeiro); if (inicio.length) c = inicio; }
      if (c.length === 1) return { nome, userId: c[0].id, cadastro: c[0].name };
      semLigacao.push({ chave, candidatos: c.map((u) => ({ id: u.id, nome: u.name, loja: u.store && u.store.code })) });
      return { nome, userId: null };
    });
  }
  return semLigacao;
}

async function salvarBase(prisma, dados, adminId, ligar) {
  await ensureSchema(prisma);
  if (!dados || !Array.isArray(dados.lojas) || !dados.lojas.length) return { error: 'Escala vazia.' };
  for (const L of dados.lojas) if (!L.k || !L.nome || !Array.isArray(L.semanas)) return { error: 'Loja sem k, nome ou semanas.' };
  const semLigacao = await ligarUsuarios(prisma, dados, ligar || {});
  await prisma.$executeRawUnsafe(
    `INSERT INTO "EscalaBase" ("id", "dados", "updatedAt", "updatedBy") VALUES ('atual', $1::jsonb, NOW(), $2)
     ON CONFLICT ("id") DO UPDATE SET "dados" = EXCLUDED."dados", "updatedAt" = NOW(), "updatedBy" = EXCLUDED."updatedBy"`,
    JSON.stringify(dados), adminId);
  return { ok: true, lojas: dados.lojas.length, equipe: dados.lojas.map((L) => ({ loja: L.nome, pessoas: L.equipe.map((p) => p.nome + (p.userId ? ' → ' + p.cadastro : ' (sem ligação)')) })), semLigacao };
}

function acharDia(lojas, loja, nome, ymd) {
  const L = lojas.find((l) => l.k === loja); if (!L) return null;
  for (const s of L.semanas) for (const p of s.pessoas) if (p.nome === nome) { const d = p.dias.find((x) => x.d === ymd); if (d) return d; }
  return null;
}

// Pedido de troca. eu = { loja, nome }, userId do token.
async function pedir(prisma, eu, userId, b) {
  const base = await carregarBase(prisma);
  const trocas = await listarTrocas(prisma, { loja: eu.loja });
  const vig = aplicar(base, trocas);
  const L = vig.find((l) => l.k === eu.loja);
  const hoje = hojeYmd();
  if (!isYmd(b.data) || b.data < hoje) return { error: 'Escolha um dia de hoje em diante.' };
  const meu = acharDia(vig, eu.loja, eu.nome, b.data);
  if (!meu || meu.folga) return { error: 'Você não trabalha neste dia.' };
  let novaData = null, novoHorario = null;
  if (b.novaData) {
    if (!isYmd(b.novaData) || b.novaData < hoje) return { error: 'A nova data tem que ser de hoje em diante.' };
    if (!acharDia(vig, eu.loja, eu.nome, b.novaData)) return { error: 'A nova data está fora da escala.' };
    if (!isHora(b.entrada) || !isHora(b.saida) || min(b.saida) <= min(b.entrada)) return { error: 'Informe o horário de entrada e de saída.' };
    if (min(b.entrada) < min(L.abre) || min(b.saida) > min(L.fecha)) return { error: `O horário tem que ficar dentro do horário da loja (${L.abre} – ${L.fecha}).` };
    novaData = b.novaData; novoHorario = b.entrada + ' – ' + b.saida;
    if (novaData !== b.data) { const n = acharDia(vig, eu.loja, eu.nome, novaData); if (n && !n.folga) return { error: 'Você já trabalha na nova data. Escolha um dia de folga.' }; }
  }
  let colegaNome = null, colegaId = null;
  if (b.colega) {
    const eq = (base.lojas.find((l) => l.k === eu.loja) || {}).equipe || [];
    const c = eq.find((p) => p.nome === b.colega);
    if (!c || c.nome === eu.nome) return { error: 'Escolha um colega da sua loja.' };
    if (!c.userId) return { error: `${c.nome} ainda não tem cadastro ligado à escala. Fale com a empresa.` };
    const dc = acharDia(vig, eu.loja, c.nome, b.data);
    if (dc && !dc.folga) return { error: `${c.nome} já trabalha em ${b.data.slice(8)}/${b.data.slice(5, 7)}. Escolha um colega que está de folga nesse dia.` };
    colegaNome = c.nome; colegaId = c.userId;
  }
  if (!novaData && !colegaNome) return { error: 'Escolha a nova data e o horário, ou um colega para ficar no seu lugar.' };
  const pendente = trocas.find((t) => t.status === 'aguardando' && t.solicitanteNome === eu.nome && t.data === b.data);
  if (pendente) return { error: 'Você já tem um pedido aguardando para este dia.' };
  const id = crypto.randomUUID();
  const status = colegaNome ? 'aguardando' : 'registrada';
  const motivo = typeof b.motivo === 'string' ? b.motivo.trim().slice(0, 300) : null;
  await prisma.$executeRawUnsafe(
    `INSERT INTO "EscalaTroca" ("id","loja","solicitanteNome","solicitanteId","data","horarioAtual","novaData","novoHorario","colegaNome","colegaId","motivo","status")
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    id, eu.loja, eu.nome, userId, b.data, meu.h === 'Domingo' ? (L.abre + ' – ' + L.fecha) : meu.h, novaData, novoHorario, colegaNome, colegaId, motivo || null, status);
  return { ok: true, id, status };
}

// aceitar / recusar (colega) · cancelar (quem pediu, enquanto aguarda; ou o admin)
async function responder(prisma, { id, acao, userId, eu, admin }) {
  await ensureSchema(prisma);
  const r = await prisma.$queryRawUnsafe(`SELECT * FROM "EscalaTroca" WHERE "id" = $1`, id);
  const t = r[0]; if (!t) return { error: 'Pedido não encontrado.' };
  let novo = null;
  if (acao === 'aceitar' || acao === 'recusar') {
    if (t.status !== 'aguardando') return { error: 'Este pedido já foi respondido.' };
    if (!eu || eu.loja !== t.loja || eu.nome !== t.colegaNome) return { error: 'Só o colega convidado pode responder.' };
    novo = acao === 'aceitar' ? 'aceita' : 'recusada';
  } else if (acao === 'cancelar') {
    const dono = eu && eu.loja === t.loja && eu.nome === t.solicitanteNome;
    if (!admin && !(dono && t.status === 'aguardando')) return { error: 'Só quem pediu (enquanto aguarda) ou a empresa pode cancelar.' };
    if (t.status === 'cancelada' || t.status === 'recusada') return { error: 'Este pedido já está encerrado.' };
    novo = 'cancelada';
  } else return { error: 'Ação inválida.' };
  await prisma.$executeRawUnsafe(`UPDATE "EscalaTroca" SET "status" = $1, "respondidoEm" = NOW(), "respondidoPor" = $2 WHERE "id" = $3`, novo, userId, id);
  return { ok: true, status: novo };
}

async function visao(prisma, { userId, admin }) {
  const base = await carregarBase(prisma);
  const eu = pessoaDoUsuario(base, userId);
  const trocas = await listarTrocas(prisma, admin ? {} : { loja: eu ? eu.loja : '__nenhuma__' });
  const lojas = aplicar(base, trocas);
  const minhas = (admin ? lojas : lojas.filter((l) => eu && l.k === eu.loja)).map(({ equipe, ...L }) => ({ ...L, nomes: (equipe || []).map((p) => p.nome) }));
  const pub = (t) => ({ id: t.id, loja: t.loja, solicitante: t.solicitanteNome, data: t.data, horarioAtual: t.horarioAtual, novaData: t.novaData, novoHorario: t.novoHorario, colega: t.colegaNome, motivo: t.motivo, status: t.status, criadoEm: t.createdAt, respondidoEm: t.respondidoEm });
  return {
    eu, admin, hoje: hojeYmd(), atualizadaEm: base.atualizadaEm || null,
    lojas: minhas,
    pendentes: eu ? trocas.filter((t) => t.status === 'aguardando' && t.loja === eu.loja && t.colegaNome === eu.nome).map(pub) : [],
    trocas: trocas.filter((t) => admin || (eu && (t.solicitanteNome === eu.nome || t.colegaNome === eu.nome))).map(pub),
  };
}

async function contarPendentes(prisma, userId) {
  const base = await carregarBase(prisma);
  const eu = pessoaDoUsuario(base, userId);
  if (!eu) return 0;
  const r = await prisma.$queryRawUnsafe(`SELECT COUNT(*)::int AS n FROM "EscalaTroca" WHERE "status" = 'aguardando' AND "loja" = $1 AND "colegaNome" = $2`, eu.loja, eu.nome);
  return r[0] ? r[0].n : 0;
}

module.exports = { ensureSchema, aplicar, minutosDe, carregarBase, salvarBase, pessoaDoUsuario, pedir, responder, visao, contarPendentes };
