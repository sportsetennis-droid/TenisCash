'use strict';
// Bloqueio total de pessoa: rotas reais com Postgres descartável (DATABASE_URL local). Dados fictícios.
const assert = require('node:assert/strict');
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(process.env.DATABASE_URL || '')) { console.error('Use só com banco local de teste.'); process.exit(1); }
process.env.JWT_SECRET = process.env.JWT_SECRET || 'ci-somente-teste';
process.env.RESEND_API_KEY = process.env.RESEND_API_KEY || 're_teste'; // nada é enviado
const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { prisma, JWT_SECRET, designIsolationMiddleware } = require('../src/middleware');
const bl = require('../src/services/acessoBloqueado');

const FONE = '83900001111'; const CPF = '52998224725';
(async () => {
  assert.equal(bl.phoneKey('5583900001111'), bl.phoneKey('8300001111'), 'com/sem 55 e 9');
  assert.equal(bl.phoneKey('email_1'), null);
  const T = 'bloq-' + Date.now();
  const pin = await bcrypt.hash('segredo1', 4);
  const mk = (n, extra) => prisma.user.create({ data: { name: T + n, phone: String(n), pin, ...extra } });
  const dono = await mk('83900002222', { role: 'superadmin' });
  const outro = await mk('83900003333', { role: 'seller' });
  const store = await prisma.store.create({ data: { code: T, name: T } });
  const alvo = await mk(FONE, { role: 'seller', cpf: CPF, storeId: store.id, storeIds: [store.id], baseSalary: 1790 });
  const dup = await mk('55' + FONE, {});
  const app = express(); app.use(express.json());
  app.use('/api', designIsolationMiddleware);
  app.use('/api/auth', bl.guard(prisma));
  app.use('/api/auth', require('../src/routes/auth'));
  app.use('/api/admin', require('../src/routes/admin'));
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  const tk = (u) => jwt.sign({ userId: u.id, role: u.role }, JWT_SECRET);
  const call = async (method, url, u, body) => {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}${url}`, { method, headers: { 'content-type': 'application/json', ...(u ? { authorization: 'Bearer ' + tk(u) } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { s: r.status, j: await r.json() };
  };
  try {
    assert.equal((await call('GET', '/api/auth/me', alvo)).s, 200, 'antes: sessão aberta');
    assert.equal((await call('POST', '/api/auth/login', null, { phone: FONE, password: 'segredo1' })).s, 200, 'antes: login');
    assert.equal((await call('POST', `/api/admin/users/${alvo.id}/block`, outro)).s, 403, 'vendedor não bloqueia ninguém');
    assert.equal((await call('POST', `/api/admin/users/${dono.id}/block`, dono)).s, 400, 'não bloqueia a si mesmo');

    const b = await call('POST', `/api/admin/users/${alvo.id}/block`, dono, { note: 'teste' });
    assert.equal(b.s, 200, JSON.stringify(b.j)); assert.equal(b.j.accounts, 2); assert.ok(b.j.phoneBlocked && b.j.cpfBlocked);
    assert.equal((await call('POST', `/api/admin/users/${alvo.id}/block`, dono)).s, 200, 'repetir não quebra');

    assert.equal((await call('GET', '/api/auth/me', alvo)).s, 401, 'sessão aberta caiu');
    assert.equal((await call('GET', '/api/auth/me', dup)).s, 401, 'segunda conta caiu');
    for (const phone of [FONE, '+55 (83) 90000-1111', '8300001111']) assert.equal((await call('POST', '/api/auth/login', null, { phone, password: 'segredo1' })).s, 403, 'login ' + phone);
    for (const rota of ['send-code', 'forgot-send-code', 'register']) assert.equal((await call('POST', '/api/auth/' + rota, null, { phone: FONE, method: 'whatsapp', name: 'X', password: '1234' })).s, 403, rota);

    const nega = (p, m) => assert.rejects(p, (e) => e.code === 'ACESSO_BLOQUEADO', m);
    await nega(prisma.user.create({ data: { name: T, phone: '558300001111', pin } }), 'cadastro com o telefone');
    await nega(prisma.user.create({ data: { name: T, phone: '83900004444', cpf: '529.982.247-25', pin } }), 'cadastro com o CPF');
    await nega(prisma.$transaction((tx) => tx.user.create({ data: { name: T, phone: FONE + '', pin } })), 'cadastro dentro de transação');
    await nega(prisma.user.update({ where: { id: outro.id }, data: { cpf: CPF } }), 'outra conta com o CPF dele');
    await nega(prisma.user.update({ where: { id: alvo.id }, data: { role: 'seller', active: true } }), 'RH não reativa');
    await nega(prisma.user.update({ where: { phone: FONE }, data: { active: true } }), 'reativar pelo telefone');
    await call('POST', '/api/admin/seller/assign-store', dono, { userId: alvo.id, storeIds: [store.id] });

    const d = await prisma.user.findUnique({ where: { id: alvo.id } });
    assert.equal(d.active, false); assert.equal(d.baseSalary, 1790); assert.equal(d.cpf, CPF, 'histórico preservado');
    assert.equal((await call('GET', '/api/auth/me', outro)).s, 200, 'os outros seguem normais');
    await prisma.user.update({ where: { id: outro.id }, data: { cpf: '11144477735' } });

    assert.equal((await call('POST', `/api/admin/users/${alvo.id}/unblock`, dono)).s, 200);
    assert.equal((await call('GET', '/api/auth/me', alvo)).s, 200, 'desbloqueio devolve');
    console.log('✅ bloqueio total: conta, sessão, telefone, CPF, cadastro novo, RH e desbloqueio');
  } finally {
    srv.close();
    const ids = [dono, outro, alvo, dup].map((u) => u.id);
    await prisma.$executeRaw`DELETE FROM "BlockedPerson" WHERE ${alvo.id} = ANY("userIds")`;
    await prisma.adminAction.deleteMany({ where: { adminId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.store.delete({ where: { id: store.id } });
    await prisma.$disconnect();
  }
  process.exit(0);
})().catch((e) => { console.error('FALHOU', e); process.exit(1); });
