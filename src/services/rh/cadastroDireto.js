// Cadastro direto de funcionário novo (dono 18/12/2026): quem entrou sem passar pelas vagas
// recebe um link, preenche a ficha de admissão (dados do eSocial) e segue para mandar os documentos.
// O link é de uma pessoa só: usado uma vez, volta a abrir os documentos dela.
const crypto = require('crypto');
const linkCrypto = require('../payroll/crypto');

const DAYS = 30;
const PREFIX = 'rhcad-';
const ESTADO_CIVIL = ['Solteira(o)', 'Casada(o)', 'União estável', 'Divorciada(o)', 'Separada(o)', 'Viúva(o)'];
const ESCOLARIDADE = ['Fundamental incompleto', 'Fundamental completo', 'Médio incompleto', 'Médio completo', 'Superior incompleto', 'Superior completo', 'Pós-graduação'];
const RACA_COR = ['Branca', 'Preta', 'Parda', 'Amarela', 'Indígena', 'Prefiro não informar'];
const SEXO = ['Feminino', 'Masculino'];

let ready = null;
function ensureSchema(prisma) {
  if (!ready) {
    ready = (async () => {
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "HrAdmissionInvite" ("id" TEXT PRIMARY KEY, "createdById" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT NOW(),
        "usedAt" TIMESTAMP(3), "userId" TEXT)`);
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "HrPersonalData" ("userId" TEXT PRIMARY KEY, "data" JSONB NOT NULL DEFAULT '{}',
        "inviteId" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT NOW(), "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT NOW())`);
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}

const err = (status, message) => Object.assign(new Error(message), { status });
const clean = (v, n = 120) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const digits = (v) => String(v || '').replace(/\D/g, '');
const normPhone = (v) => { let p = digits(v); if (p.length >= 12 && p.startsWith('55')) p = p.slice(2); return p.slice(0, 11); };
const YMD = /^\d{4}-\d{2}-\d{2}$/;

function cpfOk(c) {
  if (!/^\d{11}$/.test(c) || /^(\d)\1{10}$/.test(c)) return false;
  for (const len of [9, 10]) {
    let s = 0;
    for (let i = 0; i < len; i++) s += Number(c[i]) * (len + 1 - i);
    const d = ((s * 10) % 11) % 10;
    if (d !== Number(c[len])) return false;
  }
  return true;
}
function pisOk(p) {
  if (!/^\d{11}$/.test(p) || /^(\d)\1{10}$/.test(p)) return false;
  const w = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const s = w.reduce((a, x, i) => a + x * Number(p[i]), 0);
  const d = 11 - (s % 11);
  return (d >= 10 ? 0 : d) === Number(p[10]);
}

function inviteLink(inviteId, baseUrl) {
  const k = linkCrypto.signLink(PREFIX + inviteId, Date.now() + DAYS * 86400000);
  return `${String(baseUrl || '').replace(/\/$/, '')}/cadastro-rh.html?c=${encodeURIComponent(k)}`;
}
function inviteFromKey(k) {
  const v = linkCrypto.verifyLink(k);
  return v && v.startsWith(PREFIX) ? v.slice(PREFIX.length) : null;
}

async function createInvite(prisma, actorId, baseUrl) {
  await ensureSchema(prisma);
  const iid = crypto.randomUUID();
  await prisma.$executeRaw`INSERT INTO "HrAdmissionInvite" ("id","createdById") VALUES (${iid}, ${actorId || null})`;
  return { ok: true, link: inviteLink(iid, baseUrl), expiresInDays: DAYS };
}

async function loadInvite(prisma, k) {
  await ensureSchema(prisma);
  const iid = inviteFromKey(k);
  if (!iid) throw err(401, 'Este link venceu ou não é válido. Peça um novo ao RH.');
  const [inv] = await prisma.$queryRaw`SELECT * FROM "HrAdmissionInvite" WHERE "id"=${iid}`;
  if (!inv) throw err(404, 'Link não encontrado. Peça um novo ao RH.');
  return inv;
}

// O que a página precisa: opções dos campos, lojas e, se já usado, o link dos documentos.
async function getForm(prisma, k, baseUrl, meuRhLink) {
  const inv = await loadInvite(prisma, k);
  const stores = await prisma.store.findMany({ where: { active: true }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } });
  return {
    used: !!inv.usedAt, docsLink: inv.usedAt && inv.userId ? meuRhLink(inv.userId, baseUrl) : null,
    options: { estadoCivil: ESTADO_CIVIL, escolaridade: ESCOLARIDADE, racaCor: RACA_COR, sexo: SEXO },
    stores: stores.map((s) => ({ id: s.id, name: s.name })),
  };
}

function validate(b) {
  const d = {
    nome: clean(b.nome, 120), telefone: normPhone(b.telefone), email: clean(b.email, 120).toLowerCase(),
    cpf: digits(b.cpf), nascimento: clean(b.nascimento, 10), sexo: clean(b.sexo, 20), nomeMae: clean(b.nomeMae, 120), nomePai: clean(b.nomePai, 120),
    naturalidade: clean(b.naturalidade, 80), naturalidadeUf: clean(b.naturalidadeUf, 2).toUpperCase(), estadoCivil: clean(b.estadoCivil, 30),
    escolaridade: clean(b.escolaridade, 40), racaCor: clean(b.racaCor, 30), pis: digits(b.pis),
    cep: digits(b.cep), endereco: clean(b.endereco, 160), numero: clean(b.numero, 20), complemento: clean(b.complemento, 80),
    bairro: clean(b.bairro, 80), cidade: clean(b.cidade, 80), uf: clean(b.uf, 2).toUpperCase(),
    dependentes: clean(b.dependentes, 600), banco: clean(b.banco, 160), storeId: clean(b.storeId, 60), inicio: clean(b.inicio, 10),
  };
  const miss = [];
  if (d.nome.split(' ').length < 2) miss.push('nome completo');
  if (d.telefone.length < 10) miss.push('telefone com DDD');
  if (!cpfOk(d.cpf)) miss.push('CPF válido');
  if (!YMD.test(d.nascimento)) miss.push('data de nascimento');
  if (!SEXO.includes(d.sexo)) miss.push('sexo');
  if (d.nomeMae.length < 3) miss.push('nome da mãe');
  if (!d.naturalidade) miss.push('cidade onde nasceu');
  if (!ESTADO_CIVIL.includes(d.estadoCivil)) miss.push('estado civil');
  if (!ESCOLARIDADE.includes(d.escolaridade)) miss.push('escolaridade');
  if (!RACA_COR.includes(d.racaCor)) miss.push('cor/raça');
  if (d.cep.length !== 8) miss.push('CEP');
  if (!d.endereco || !d.numero || !d.bairro || !d.cidade || d.uf.length !== 2) miss.push('endereço completo');
  if (!d.storeId) miss.push('loja');
  if (!YMD.test(d.inicio)) miss.push('data em que começou');
  if (miss.length) throw err(400, 'Falta preencher: ' + miss.join(', ') + '.');
  if (d.pis && !pisOk(d.pis)) throw err(400, 'O PIS digitado não é válido. Confira ou deixe em branco.');
  if (d.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) throw err(400, 'E-mail inválido. Confira ou deixe em branco.');
  if (d.nascimento > new Date().toISOString().slice(0, 10)) throw err(400, 'Data de nascimento no futuro.');
  return d;
}

// Grava a ficha e coloca a pessoa no RH (vendedora da loja escolhida, data de início, checklist de admissão).
// Salário: o único da empresa (o mesmo da contratação pelas vagas); o dono ajusta na ficha se for outro.
async function submit(prisma, k, body, { startChecklist }) {
  const inv = await loadInvite(prisma, k);
  if (inv.usedAt) return { ok: true, userId: inv.userId, already: true };
  const d = validate(body || {});
  const store = await prisma.store.findUnique({ where: { id: d.storeId }, select: { id: true, name: true, active: true } });
  if (!store || !store.active) throw err(400, 'Loja inválida.');

  let user = await prisma.user.findFirst({ where: { phone: { in: [d.telefone, '55' + d.telefone] } }, select: { id: true, role: true, active: true } });
  if (user && !['user', 'seller'].includes(user.role)) throw err(409, 'Esse telefone já é de outra conta da empresa. Fale com o RH.');
  const hireDate = new Date(d.inicio + 'T12:00:00Z');
  const cents = 179000;
  if (user) {
    const data = { role: 'seller', active: true, storeId: store.id, storeIds: [store.id], name: d.nome };
    if (user.role !== 'seller') Object.assign(data, { hireDate, baseSalary: cents / 100 });
    await prisma.user.update({ where: { id: user.id }, data });
  } else {
    const bcrypt = require('bcryptjs');
    const pin = await bcrypt.hash(crypto.randomBytes(16).toString('hex'), 10); // entra pelo "esqueci a senha" com código no WhatsApp
    user = await prisma.user.create({ data: { name: d.nome, phone: d.telefone, email: d.email || null, pin, role: 'seller', active: true, storeId: store.id, storeIds: [store.id], hireDate, baseSalary: cents / 100 }, select: { id: true } });
  }
  const prof = await prisma.payrollEmployeeProfile.findUnique({ where: { userId: user.id } }).catch(() => null);
  if (!prof) await prisma.payrollEmployeeProfile.create({ data: { userId: user.id, baseSalaryCents: cents, admissionDate: d.inicio, storeId: store.id, createdById: 'cadastro-rh' } });
  else if (!prof.admissionDate) await prisma.payrollEmployeeProfile.update({ where: { userId: user.id }, data: { admissionDate: d.inicio, storeId: store.id, active: true } });

  const { storeId, inicio, ...ficha } = d;
  ficha.loja = store.name; ficha.inicio = inicio;
  await prisma.$executeRaw`INSERT INTO "HrPersonalData" ("userId","data","inviteId") VALUES (${user.id}, ${JSON.stringify(ficha)}::jsonb, ${inv.id})
    ON CONFLICT ("userId") DO UPDATE SET "data"=EXCLUDED."data", "inviteId"=EXCLUDED."inviteId", "updatedAt"=NOW()`;
  await prisma.$executeRaw`UPDATE "HrAdmissionInvite" SET "usedAt"=NOW(), "userId"=${user.id} WHERE "id"=${inv.id}`;
  await startChecklist(prisma, user.id, 'ADMISSAO', null).catch(() => {}); // não duplica se já existe
  return { ok: true, userId: user.id };
}

async function personalData(prisma, userId) {
  await ensureSchema(prisma);
  const [r] = await prisma.$queryRaw`SELECT "data","updatedAt" FROM "HrPersonalData" WHERE "userId"=${userId}`;
  return r ? { ...r.data, atualizadoEm: r.updatedAt } : null;
}

module.exports = { ensureSchema, createInvite, getForm, submit, personalData, cpfOk, pisOk };
