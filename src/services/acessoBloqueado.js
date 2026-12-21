// BLOQUEIO TOTAL DE PESSOA (ordem do dono 21/12/2026): conta, telefone e CPF.
// 1. Todas as contas da pessoa ficam active=false — o login e as sessões já abertas caem no próximo
//    pedido, porque o middleware de acesso confere User.active no banco.
// 2. Telefone e CPF entram na lista de bloqueio: nenhum caminho cria conta com eles, passa outra conta
//    para eles nem reativa a conta (trava no Prisma).
// Nada é apagado: vendas, ponto, folha e histórico ficam como estão. Só o titular/admin geral desbloqueia.
const crypto = require('crypto');

const CACHE_MS = 60 * 1000;
const MSG = 'Acesso não autorizado. Procure a administração.';
let ready = null;
let cache = null; // { at, phones:Set, cpfs:Set, users:Set }

const digits = (v) => String(v == null ? '' : v).replace(/\D/g, '');

// DDD + 8 últimos dígitos: o mesmo número com/sem 55 e com/sem o 9 é a mesma pessoa.
function phoneKey(v) {
  let d = digits(v);
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) d = d.slice(2);
  if (d.length !== 10 && d.length !== 11) return null;
  return d.slice(0, 2) + d.slice(-8);
}
function cpfKey(v) { const d = digits(v); return d.length === 11 ? d : null; }
function httpErr(status, message) { const e = new Error(message); e.status = status; e.statusCode = status; e.code = 'ACESSO_BLOQUEADO'; return e; }

function ensureSchema(prisma) {
  if (!ready) {
    ready = prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "BlockedPerson" (
      "id" TEXT PRIMARY KEY, "userIds" TEXT[] NOT NULL DEFAULT '{}', "phoneKey" TEXT, "cpf" TEXT, "note" TEXT,
      "blockedById" TEXT, "blockedAt" TIMESTAMP(3) NOT NULL DEFAULT NOW(), "unblockedById" TEXT, "unblockedAt" TIMESTAMP(3))`)
      .catch((e) => { ready = null; throw e; });
  }
  return ready;
}

async function load(prisma, force) {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache;
  await ensureSchema(prisma);
  const rows = await prisma.$queryRaw`SELECT "userIds","phoneKey","cpf" FROM "BlockedPerson" WHERE "unblockedAt" IS NULL`;
  cache = {
    at: Date.now(),
    phones: new Set(rows.map((r) => r.phoneKey).filter(Boolean)),
    cpfs: new Set(rows.map((r) => r.cpf).filter(Boolean)),
    users: new Set(rows.flatMap((r) => r.userIds || [])),
  };
  return cache;
}

async function isBlocked(prisma, { phone, cpf } = {}) {
  const c = await load(prisma);
  const p = phoneKey(phone); const k = cpfKey(cpf);
  return !!((p && c.phones.has(p)) || (k && c.cpfs.has(k)));
}

const valueOf = (v) => (v && typeof v === 'object' && 'set' in v ? v.set : v);

// Trava central: vale para cadastro, caixa, torneio, RH, site e qualquer caminho futuro.
function instalarTrava(prisma) {
  prisma.$use(async (params, next) => {
    if (params.model === 'User' && ['create', 'createMany', 'update', 'updateMany', 'upsert'].includes(params.action)) {
      const a = params.args || {};
      const rows = params.action === 'upsert' ? [a.create, a.update] : (Array.isArray(a.data) ? a.data : [a.data]);
      const sensitive = rows.filter((r) => r && (valueOf(r.phone) || valueOf(r.cpf) || valueOf(r.active) === true || (valueOf(r.role) && valueOf(r.role) !== 'user')));
      if (sensitive.length) {
        const c = await load(prisma);
        for (const r of sensitive) {
          const p = phoneKey(valueOf(r.phone)); const k = cpfKey(valueOf(r.cpf));
          if ((p && c.phones.has(p)) || (k && c.cpfs.has(k))) throw httpErr(403, MSG);
        }
        // Reativar a conta ou devolver cargo (cadastro do RH, contratação, "Tornar vendedor").
        if (params.action === 'update' && a.where && c.users.size) {
          let uid = a.where.id;
          if (!uid) { const u = await prisma.user.findUnique({ where: a.where, select: { id: true } }); uid = u && u.id; }
          if (uid && c.users.has(uid)) throw httpErr(403, MSG);
        }
      }
    }
    return next(params);
  });
}

// Portas públicas de login/cadastro: recusa antes de mandar código ou responder "conta não existe".
function guard(prisma) {
  return async (req, res, next) => {
    const b = req.body;
    if (!b || typeof b !== 'object') return next();
    try {
      const phones = [b.phone, b.telefone, b.whatsapp]; const cpfs = [b.cpf];
      for (const phone of phones) if (phone && await isBlocked(prisma, { phone })) return res.status(403).json({ error: MSG });
      for (const cpf of cpfs) if (cpf && await isBlocked(prisma, { cpf })) return res.status(403).json({ error: MSG });
    } catch (e) { console.error('[bloqueio] conferência', e.message); } // o active=false e a trava do banco seguem valendo
    return next();
  };
}

async function block(prisma, userId, { note, actorId } = {}) {
  await ensureSchema(prisma);
  const target = await prisma.user.findUnique({ where: { id: String(userId) }, select: { id: true, name: true, phone: true, cpf: true, role: true } });
  if (!target) throw httpErr(404, 'Conta não encontrada');
  if (target.id === actorId) throw httpErr(400, 'Você não pode bloquear a própria conta');
  if (['admin', 'superadmin', 'store'].includes(target.role)) throw httpErr(400, 'Essa conta é administrativa ou de loja. Mude o cargo antes de bloquear.');
  const p = phoneKey(target.phone);
  let k = cpfKey(target.cpf);
  if (!k) { // CPF que a pessoa informou na ficha do RH (a tabela só existe se o RH já rodou)
    const rows = await prisma.$queryRaw`SELECT "data"->>'cpf' AS cpf FROM "HrPersonalData" WHERE "userId"=${target.id}`.catch(() => []);
    k = cpfKey(rows[0] && rows[0].cpf);
  }
  // Outras contas da mesma pessoa: mesmo telefone em outro formato ou mesmo CPF.
  const same = await prisma.$queryRaw`SELECT "id" FROM "User" WHERE "role" NOT IN ('admin','superadmin','store') AND (
      (${k}::text IS NOT NULL AND regexp_replace(COALESCE("cpf",''),'\\D','','g')=${k})
      OR (${p}::text IS NOT NULL AND right(regexp_replace("phone",'\\D','','g'),8)=right(${p}::text,8)))`;
  const ids = new Set([target.id]);
  for (const r of same) {
    const u = await prisma.user.findUnique({ where: { id: r.id }, select: { id: true, phone: true, cpf: true } });
    if (u && ((k && cpfKey(u.cpf) === k) || (p && phoneKey(u.phone) === p))) ids.add(u.id);
  }
  const userIds = [...ids];
  const already = await prisma.$queryRaw`SELECT "id" FROM "BlockedPerson" WHERE "unblockedAt" IS NULL AND ${target.id} = ANY("userIds")`;
  await prisma.$transaction([
    prisma.user.updateMany({ where: { id: { in: userIds } }, data: { active: false } }),
    ...(already.length ? [] : [prisma.$executeRaw`INSERT INTO "BlockedPerson" ("id","userIds","phoneKey","cpf","note","blockedById")
      VALUES (${crypto.randomUUID()}, ${userIds}, ${p}, ${k}, ${note ? String(note).slice(0, 300) : null}, ${actorId || null})`]),
    prisma.adminAction.create({ data: { adminId: actorId, action: 'person_block', targetUserId: target.id, description: `Bloqueio total (conta, telefone e CPF): ${target.name}`, metadata: JSON.stringify({ role: target.role, accounts: userIds.length }) } }),
  ]);
  await load(prisma, true);
  return { ok: true, name: target.name, accounts: userIds.length, phoneBlocked: !!p, cpfBlocked: !!k };
}

async function unblock(prisma, userId, { actorId } = {}) {
  await ensureSchema(prisma);
  const n = await prisma.$executeRaw`UPDATE "BlockedPerson" SET "unblockedAt"=NOW(), "unblockedById"=${actorId || null} WHERE "unblockedAt" IS NULL AND ${String(userId)} = ANY("userIds")`;
  if (!n) throw httpErr(404, 'Pessoa não está bloqueada');
  await load(prisma, true);
  await prisma.user.update({ where: { id: String(userId) }, data: { active: true } });
  await prisma.adminAction.create({ data: { adminId: actorId, action: 'person_unblock', targetUserId: String(userId), description: 'Bloqueio total retirado' } });
  return { ok: true };
}

module.exports = { MSG, phoneKey, cpfKey, ensureSchema, load, isBlocked, instalarTrava, guard, block, unblock };
