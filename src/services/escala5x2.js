// Agenda Escala 5x2 (dono 14/12/2026).
// O vendedor escolhe, semana a semana, os dias em que quer trabalhar e o horário (abertura ou
// fechamento). A escolha fica como PEDIDO até a empresa confirmar; confirmada, vira a escala.
//
// Regras fixadas pelo dono:
//  - A folga conta por SEMANA (segunda a domingo), não por mês.
//  - Semana cheia: 5 dias de trabalho, 2 folgas. Dia em que a loja não abre (25/12) já é uma das folgas.
//  - Semana de 16 a 20/12/2026 (a regra começa no dia 16): 4 dias de trabalho, 1 folga.
//  - Domingo trabalha UMA pessoa por loja. Quem trabalha o domingo folga o sábado.
//  - Nos outros dias a loja precisa de pelo menos 2 pessoas (a empresa confere antes de confirmar).
//  - O intervalo não é escolhido: é o do turno.
//  - Liberado: de 16/12/2026 a 31/01/2027.
// Tabela por SQL aditivo/idempotente (o deploy não roda prisma db push).

const crypto = require('crypto');
const storeHours = require('./storeHours');

const INICIO = process.env.ESCALA5X2_INICIO || '2026-12-16';
const FIM = process.env.ESCALA5X2_FIM || '2027-01-31';
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_SEGUIDOS = 6; // ninguém passa de 6 dias seguidos de trabalho

// Dias em que as lojas não abrem. Mudar sem deploy: ESCALA5X2_FECHADO="2026-12-25,2027-01-01".
function fechados() {
  const env = String(process.env.ESCALA5X2_FECHADO || '').split(',').map((s) => s.trim()).filter((s) => YMD_RE.test(s));
  return new Set(env.length ? env : ['2026-12-25']);
}
// Dias em que a loja fecha mais cedo (dono: 24 e 31/12 até 19:00).
const FECHA_CEDO = { '2026-12-24': '19:00', '2026-12-31': '19:00' };

// Turnos de cada loja: [entrada, saída, intervalo início, intervalo fim]. Loja com um turno só não tem t2.
const TURNOS = {
  LOJA07: { nome: 'Manaíra (Liv Mall)', abre: '09:00', fecha: '21:00', t1: ['09:00', '18:00', '13:00', '14:00'], t2: ['12:00', '21:00', '16:00', '17:00'] },
  LOJA06: { nome: 'Tambiá', abre: '09:00', fecha: '21:00', t1: ['09:00', '18:00', '13:00', '14:00'], t2: ['12:00', '21:00', '16:00', '17:00'] },
  LOJA02: { nome: 'Bessa (Parahyba Mall)', abre: '10:00', fecha: '22:00', t1: ['10:00', '19:00', '14:00', '15:00'], t2: ['13:00', '22:00', '17:00', '18:00'] },
  LOJA05: { nome: 'Pirâmide', abre: '10:00', fecha: '21:00', t1: ['10:00', '19:00', '13:00', '14:00'], t2: ['12:00', '21:00', '16:00', '17:00'] },
  LOJA03: { nome: 'Campina Grande', abre: '14:40', fecha: '22:00', t1: ['14:40', '22:00', '18:00', '19:00'] },
  LOJA01: { nome: 'Baratão dos Esportes', abre: '08:00', fecha: '17:00', t1: ['08:00', '17:00', '11:00', '12:00'] },
};

const REGRAS = [
  'A folga conta por semana, de segunda a domingo.',
  'Em cada semana você escolhe 5 dias de trabalho e folga 2.',
  'Na semana de 16 a 20 de dezembro são 4 dias de trabalho e 1 folga.',
  'Dia 25/12 a loja não abre: já é uma das folgas daquela semana.',
  'Domingo trabalha uma pessoa só por loja. Quem marcar primeiro fica com o domingo.',
  'Quem trabalha o domingo folga o sábado.',
  'Nos outros dias a loja precisa de pelo menos 2 pessoas. A empresa pode pedir ajuste.',
  'Você escolhe o dia e o horário (abertura ou fechamento). O intervalo é o do turno.',
  'Dias 24 e 31/12 a loja fecha às 19:00.',
  'A sua escolha só vale depois que a empresa confirmar.',
];

function hojeYmd() { return new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10); }
function addDias(ymd, n) { const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function diaSemana(ymd) { return (new Date(ymd + 'T12:00:00Z').getUTCDay() + 6) % 7; } // 0 = seg ... 6 = dom
function segundaDe(ymd) { return addDias(ymd, -diaSemana(ymd)); }
const min = (h) => { const [a, b] = h.split(':').map(Number); return a * 60 + b; };

// Semanas liberadas: [{ inicio (segunda), dias: [ymd dentro do período], abertos, trabalhar, folgas }]
function semanas() {
  const fech = fechados();
  const out = [];
  for (let seg = segundaDe(INICIO); seg <= FIM; seg = addDias(seg, 7)) {
    const dias = [];
    for (let i = 0; i < 7; i++) { const d = addDias(seg, i); if (d >= INICIO && d <= FIM) dias.push(d); }
    const abertos = dias.filter((d) => !fech.has(d));
    const nFechados = dias.length - abertos.length;
    // Semana cheia: 2 folgas, e dia fechado já conta. Semana em que a regra começa no meio: 1 folga.
    const folgas = dias.length < 7 ? Math.max(0, 1 - nFechados) : Math.max(0, 2 - nFechados);
    out.push({ inicio: seg, fim: addDias(seg, 6), dias, abertos, trabalhar: Math.max(0, abertos.length - folgas), folgas });
  }
  return out;
}
function semanaDe(inicio) { return semanas().find((s) => s.inicio === inicio) || null; }

function lojaTurnos(store) { const code = storeHours.codeOf(store); return code && TURNOS[code] ? { code, ...TURNOS[code] } : null; }

// Horário de um turno num dia: { start, end, breakStart, breakEnd } (ou null no domingo: horário de domingo ainda não informado).
function horarioDoTurno(loja, turno, ymd) {
  if (turno === 'D') return null;
  const t = ((turno === '2' && loja.t2) ? loja.t2 : loja.t1).slice();
  let breakStart = t[2], breakEnd = t[3];
  const cedo = FECHA_CEDO[ymd];
  if (cedo && min(t[1]) > min(cedo)) {
    t[1] = cedo;
    if (min(breakEnd) > min(cedo) - 30 || min(t[1]) - min(t[0]) <= 360) { breakStart = null; breakEnd = null; } // turno curto: intervalo de 15 min, sem hora fixa
  }
  return { start: t[0], end: t[1], breakStart, breakEnd };
}

let ready = null;
function ensureSchema(prisma) {
  if (!ready) {
    ready = (async () => {
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "Escala5x2Dia" (
        "id" TEXT PRIMARY KEY, "sellerId" TEXT NOT NULL, "storeId" TEXT NOT NULL, "date" TEXT NOT NULL,
        "turno" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'pedido',
        "confirmedAt" TIMESTAMP(3), "confirmedBy" TEXT,
        "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT NOW())`);
      await prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "Escala5x2Dia_seller_date" ON "Escala5x2Dia" ("sellerId", "date")`);
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "Escala5x2Dia_store_date" ON "Escala5x2Dia" ("storeId", "date")`);
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}

// Confere a escolha de UMA semana. Função pura (testável sem banco).
//  escolha: [{ date, turno }]   vizinhos: Set de datas que o vendedor já trabalha fora desta semana
//  domingoOcupado: nome de quem já ficou com o domingo desta semana na loja (ou null)
function validarSemana({ semana, loja, escolha, hoje, vizinhos = new Set(), domingoOcupado = null }) {
  if (!semana) return 'Semana fora do período liberado.';
  if (!Array.isArray(escolha)) return 'Escolha inválida.';
  const vistos = new Set();
  for (const e of escolha) {
    const date = String(e && e.date || ''), turno = String(e && e.turno || '');
    if (!semana.dias.includes(date)) return 'Tem dia fora desta semana.';
    if (!semana.abertos.includes(date)) return `Dia ${date.slice(8)}/${date.slice(5, 7)} a loja não abre.`;
    if (date < hoje) return `Dia ${date.slice(8)}/${date.slice(5, 7)} já passou.`;
    if (vistos.has(date)) return 'Dia repetido.';
    vistos.add(date);
    const dom = diaSemana(date) === 6;
    if (dom && turno !== 'D') return 'No domingo o horário é o da loja.';
    if (!dom && turno !== '1' && turno !== '2') return 'Escolha abertura ou fechamento.';
    if (!dom && turno === '2' && !loja.t2) return 'Sua loja tem um horário só.';
    if (dom && domingoOcupado) return `O domingo ${date.slice(8)}/${date.slice(5, 7)} já é de ${domingoOcupado}.`;
  }
  if (escolha.length !== semana.trabalhar) {
    return `Nesta semana são ${semana.trabalhar} dias de trabalho e ${semana.folgas} folga${semana.folgas === 1 ? '' : 's'}. Você marcou ${escolha.length}.`;
  }
  const domingo = semana.dias.find((d) => diaSemana(d) === 6), sabado = semana.dias.find((d) => diaSemana(d) === 5);
  if (domingo && sabado && vistos.has(domingo) && vistos.has(sabado)) return 'Quem trabalha o domingo folga o sábado.';
  // Dias seguidos, contando o que já está marcado nas semanas vizinhas.
  const trab = new Set([...vizinhos, ...vistos]);
  let seguidos = 0;
  for (let d = addDias(semana.inicio, -7); d <= addDias(semana.fim, 7); d = addDias(d, 1)) {
    seguidos = trab.has(d) ? seguidos + 1 : 0;
    if (seguidos > MAX_SEGUIDOS) return `Ficaram mais de ${MAX_SEGUIDOS} dias seguidos de trabalho. Mude uma folga de lugar.`;
  }
  return null;
}

async function linhas(prisma, { sellerId = null, storeId = null, de = INICIO, ate = FIM } = {}) {
  await ensureSchema(prisma);
  return prisma.$queryRaw`SELECT "id","sellerId","storeId","date","turno","status" FROM "Escala5x2Dia"
    WHERE "date" >= ${de} AND "date" <= ${ate}
      AND (${sellerId}::text IS NULL OR "sellerId" = ${sellerId})
      AND (${storeId}::text IS NULL OR "storeId" = ${storeId}) ORDER BY "date"`;
}

// Tudo o que a tela do vendedor precisa.
async function agendaDoVendedor(prisma, user) {
  const loja = lojaTurnos(user.store);
  if (!loja) return { error: 'Sua loja ainda não tem horário cadastrado na Escala 5x2. Fale com a empresa.' };
  const hoje = hojeYmd();
  const todas = await linhas(prisma, { storeId: user.storeId });
  const minhas = new Map(todas.filter((r) => r.sellerId === user.id).map((r) => [r.date, r]));
  const outrosDom = todas.filter((r) => r.sellerId !== user.id && r.turno === 'D');
  const nomes = outrosDom.length ? new Map((await prisma.user.findMany({ where: { id: { in: [...new Set(outrosDom.map((r) => r.sellerId))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name])) : new Map();
  const fech = fechados();
  const sem = semanas().map((s) => {
    const meus = s.dias.filter((d) => minhas.has(d));
    const status = meus.length ? (meus.every((d) => minhas.get(d).status === 'confirmado') ? 'confirmado' : 'pedido') : 'aberta';
    return {
      inicio: s.inicio, fim: s.fim, trabalhar: s.trabalhar, folgas: s.folgas, status,
      passou: s.fim < hoje,
      dias: s.dias.map((d) => {
        const dom = diaSemana(d) === 6, r = minhas.get(d), outro = dom ? outrosDom.find((o) => o.date === d) : null;
        const turno = r ? r.turno : null;
        return {
          date: d, wd: diaSemana(d), fechado: fech.has(d), passado: d < hoje, fechaCedo: FECHA_CEDO[d] || null,
          turno, horario: turno ? horarioDoTurno(loja, turno, d) : null,
          domingoDe: outro ? (nomes.get(outro.sellerId) || 'outra pessoa') : null,
        };
      }),
    };
  });
  return {
    vendedor: { nome: user.name, loja: loja.nome }, hoje, regras: REGRAS,
    turnos: { t1: loja.t1, t2: loja.t2 || null, abre: loja.abre, fecha: loja.fecha },
    semanas: sem,
  };
}

// O vendedor envia a escolha de uma semana (fica como pedido).
async function salvarSemana(prisma, user, inicio, escolha) {
  const loja = lojaTurnos(user.store);
  if (!loja) return { error: 'Sua loja ainda não tem horário cadastrado na Escala 5x2.' };
  const semana = semanaDe(String(inicio || ''));
  if (!semana) return { error: 'Semana fora do período liberado.' };
  const hoje = hojeYmd();
  const limpa = (Array.isArray(escolha) ? escolha : []).slice(0, 7).map((e) => ({ date: String(e && e.date || ''), turno: String(e && e.turno || '') }));
  await ensureSchema(prisma);
  try {
    return await prisma.$transaction(async (tx) => {
      const daLoja = await tx.$queryRaw`SELECT "sellerId","date","turno","status" FROM "Escala5x2Dia"
        WHERE "storeId" = ${user.storeId} AND "date" >= ${addDias(semana.inicio, -7)} AND "date" <= ${addDias(semana.fim, 7)}`;
      const meus = daLoja.filter((r) => r.sellerId === user.id);
      if (meus.some((r) => r.status === 'confirmado' && semana.dias.includes(r.date))) return { error: 'Esta semana já foi confirmada pela empresa. Para mudar, fale com a empresa.' };
      const domingo = semana.dias.find((d) => diaSemana(d) === 6);
      const outro = domingo ? daLoja.find((r) => r.sellerId !== user.id && r.date === domingo && r.turno === 'D') : null;
      let domingoOcupado = null;
      if (outro) { const u = await tx.user.findUnique({ where: { id: outro.sellerId }, select: { name: true } }); domingoOcupado = (u && u.name) || 'outra pessoa'; }
      const vizinhos = new Set(meus.filter((r) => !semana.dias.includes(r.date)).map((r) => r.date));
      const erro = validarSemana({ semana, loja, escolha: limpa, hoje, vizinhos, domingoOcupado });
      if (erro) return { error: erro };
      await tx.$executeRaw`DELETE FROM "Escala5x2Dia" WHERE "sellerId" = ${user.id} AND "date" >= ${semana.inicio} AND "date" <= ${semana.fim}`;
      for (const e of limpa) {
        await tx.$executeRaw`INSERT INTO "Escala5x2Dia" ("id","sellerId","storeId","date","turno","status","updatedAt")
          VALUES (${crypto.randomUUID()}, ${user.id}, ${user.storeId}, ${e.date}, ${e.turno}, 'pedido', NOW())`;
      }
      return { ok: true, dias: limpa.length };
    });
  } catch (err) {
    if (/Escala5x2Dia_seller_date|unique/i.test(String(err && err.message))) return { error: 'Não foi possível salvar. Tente de novo.' };
    throw err;
  }
}

// ---------- Empresa ----------
// Quadro de uma semana: por loja, quem escolheu o quê e o que falta.
async function quadroDaSemana(prisma, inicio) {
  const semana = semanaDe(String(inicio || '')) || semanas().find((s) => s.fim >= hojeYmd()) || semanas()[0];
  const fech = fechados();
  const [lojas, vendedores, rows] = await Promise.all([
    prisma.store.findMany({ select: { id: true, code: true, name: true } }),
    prisma.user.findMany({ where: { role: 'seller', active: true, storeId: { not: null } }, select: { id: true, name: true, storeId: true }, orderBy: { name: 'asc' } }),
    linhas(prisma, { de: semana.inicio, ate: semana.fim }),
  ]);
  const quadro = [];
  for (const st of lojas) {
    const loja = lojaTurnos(st);
    if (!loja) continue;
    const equipe = vendedores.filter((v) => v.storeId === st.id);
    const daLoja = rows.filter((r) => r.storeId === st.id);
    const pessoas = equipe.map((v) => {
      const meus = daLoja.filter((r) => r.sellerId === v.id);
      return {
        id: v.id, nome: v.name, dias: Object.fromEntries(meus.map((r) => [r.date, r.turno])),
        total: meus.length, status: meus.length ? (meus.every((r) => r.status === 'confirmado') ? 'confirmado' : 'pedido') : 'sem escolha',
      };
    });
    const avisos = [];
    for (const d of semana.abertos) {
      const n = daLoja.filter((r) => r.date === d).length, rot = `${d.slice(8)}/${d.slice(5, 7)}`;
      if (diaSemana(d) === 6) { if (n === 0) avisos.push(`Domingo ${rot} sem ninguém.`); else if (n > 1) avisos.push(`Domingo ${rot} com ${n} pessoas.`); }
      else if (n < 2) avisos.push(`Dia ${rot} com ${n === 0 ? 'ninguém' : 'uma pessoa só'}.`);
    }
    for (const p of pessoas) {
      if (p.status === 'sem escolha') avisos.push(`${p.nome} ainda não escolheu.`);
      else if (p.total !== semana.trabalhar) avisos.push(`${p.nome} está com ${p.total} dias (o certo são ${semana.trabalhar}).`);
      const sab = semana.dias.find((d) => diaSemana(d) === 5), dom = semana.dias.find((d) => diaSemana(d) === 6);
      if (sab && dom && p.dias[sab] && p.dias[dom]) avisos.push(`${p.nome} está no sábado e no domingo.`);
    }
    quadro.push({ storeId: st.id, code: loja.code, loja: loja.nome, turnos: { t1: loja.t1, t2: loja.t2 || null }, pessoas, avisos,
      status: pessoas.length && pessoas.every((p) => p.status === 'confirmado') ? 'confirmada' : 'aberta' });
  }
  quadro.sort((a, b) => a.code.localeCompare(b.code));
  return {
    semana: { inicio: semana.inicio, fim: semana.fim, trabalhar: semana.trabalhar, folgas: semana.folgas,
      dias: semana.dias.map((d) => ({ date: d, wd: diaSemana(d), fechado: fech.has(d), fechaCedo: FECHA_CEDO[d] || null })) },
    semanas: semanas().map((s) => ({ inicio: s.inicio, fim: s.fim })), lojas: quadro,
  };
}

// A empresa marca ou tira um dia de um vendedor (turno null = folga). Não passa pela conta do vendedor.
async function definirDia(prisma, { sellerId, date, turno }) {
  await ensureSchema(prisma);
  date = String(date || '');
  if (!YMD_RE.test(date) || date < INICIO || date > FIM) return { error: 'Dia fora do período liberado.' };
  if (fechados().has(date)) return { error: 'Neste dia a loja não abre.' };
  const u = await prisma.user.findUnique({ where: { id: String(sellerId || '') }, select: { id: true, role: true, active: true, storeId: true, store: { select: { code: true, name: true } } } });
  if (!u || u.role !== 'seller' || !u.active || !u.storeId) return { error: 'Vendedor não encontrado.' };
  const loja = lojaTurnos(u.store);
  if (!loja) return { error: 'Loja sem horário cadastrado.' };
  if (turno == null || turno === '') { await prisma.$executeRaw`DELETE FROM "Escala5x2Dia" WHERE "sellerId" = ${u.id} AND "date" = ${date}`; return { ok: true }; }
  turno = String(turno);
  const dom = diaSemana(date) === 6;
  if (dom ? turno !== 'D' : !(turno === '1' || (turno === '2' && loja.t2))) return { error: 'Horário inválido para este dia.' };
  await prisma.$executeRaw`INSERT INTO "Escala5x2Dia" ("id","sellerId","storeId","date","turno","status","updatedAt")
    VALUES (${crypto.randomUUID()}, ${u.id}, ${u.storeId}, ${date}, ${turno}, 'pedido', NOW())
    ON CONFLICT ("sellerId","date") DO UPDATE SET "turno" = EXCLUDED."turno", "storeId" = EXCLUDED."storeId", "status" = 'pedido', "confirmedAt" = NULL, "confirmedBy" = NULL, "updatedAt" = NOW()`;
  return { ok: true };
}

// Confirma (ou reabre) a semana de uma loja. Confirmada, a escala passa para a escala informada do
// vendedor (SellerSelfShift), que é a que a agenda do grupo e os avisos já leem.
async function confirmarSemana(prisma, { storeId, inicio, adminId, confirmar = true }) {
  const semana = semanaDe(String(inicio || ''));
  if (!semana) return { error: 'Semana fora do período liberado.' };
  const st = await prisma.store.findUnique({ where: { id: String(storeId || '') }, select: { id: true, code: true, name: true } });
  const loja = st && lojaTurnos(st);
  if (!loja) return { error: 'Loja não encontrada.' };
  const rows = (await linhas(prisma, { storeId: st.id, de: semana.inicio, ate: semana.fim }));
  if (!rows.length) return { error: 'Ninguém desta loja escolheu esta semana ainda.' };
  const selfSchedule = require('./selfSchedule');
  await selfSchedule.ensureSchema(prisma);
  await prisma.$transaction(async (tx) => {
    if (!confirmar) {
      await tx.$executeRaw`UPDATE "Escala5x2Dia" SET "status" = 'pedido', "confirmedAt" = NULL, "confirmedBy" = NULL, "updatedAt" = NOW()
        WHERE "storeId" = ${st.id} AND "date" >= ${semana.inicio} AND "date" <= ${semana.fim}`;
      return;
    }
    await tx.$executeRaw`UPDATE "Escala5x2Dia" SET "status" = 'confirmado', "confirmedAt" = NOW(), "confirmedBy" = ${adminId || null}, "updatedAt" = NOW()
      WHERE "storeId" = ${st.id} AND "date" >= ${semana.inicio} AND "date" <= ${semana.fim}`;
    for (const sellerId of new Set(rows.map((r) => r.sellerId))) {
      await tx.$executeRaw`DELETE FROM "SellerSelfShift" WHERE "sellerId" = ${sellerId} AND "date" >= ${semana.dias[0]} AND "date" <= ${semana.dias[semana.dias.length - 1]}`;
    }
    for (const r of rows) {
      const h = horarioDoTurno(loja, r.turno, r.date);
      if (!h) continue; // domingo: horário ainda não informado pelo dono
      await tx.$executeRaw`INSERT INTO "SellerSelfShift" ("id","sellerId","storeId","date","start","end","breakStart","breakEnd","updatedAt")
        VALUES (${crypto.randomUUID()}, ${r.sellerId}, ${st.id}, ${r.date}, ${h.start}, ${h.end}, ${h.breakStart}, ${h.breakEnd}, NOW())`;
    }
  });
  return { ok: true, dias: rows.length };
}

module.exports = {
  INICIO, FIM, TURNOS, REGRAS, semanas, semanaDe, diaSemana, horarioDoTurno, lojaTurnos, validarSemana,
  ensureSchema, agendaDoVendedor, salvarSemana, quadroDaSemana, definirDia, confirmarSemana,
};
