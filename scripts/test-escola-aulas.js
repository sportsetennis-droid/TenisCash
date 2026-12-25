// Testes da Seção 14 da Escola (aulas que viram ação automática).
// Parte pura roda sempre. Com ESCOLA_TEST_DB=1 e DATABASE_URL apontando para um Postgres DESCARTÁVEL,
// roda também o fluxo inteiro no banco (cria e apaga os próprios dados). Nunca apontar para produção.
const assert = require('assert');
const A = require('../src/services/escolaAulas');

let pass = 0;
const ok = (name) => { pass += 1; console.log('  ok  ' + name); };

// ---------------- puros ----------------
(function puros() {
  // 1. Aula sem gatilho não publica.
  const sem = A.checarAula({ oQueE: 'Saber.', acao: 'Diga isto.', numero: 'Conversão.' });
  assert.strictEqual(sem.ok, false); assert.ok(sem.falta.includes('Gatilho'));
  assert.ok(A.checarAula({ oQueE: 'x', gatilho: 'Quando o cliente pega o tênis', acao: 'y', numero: 'z' }).ok);
  assert.ok(!A.checarAula({ oQueE: 'x', gatilho: 'o cliente pega o tênis', acao: 'y', numero: 'z' }).ok, 'gatilho sem "Quando"');
  ok('1 aula sem gatilho não publica (puro)');

  // 2. 10 ações e 3 vendas no dia → "10 → 3 (30%)".
  const base = Date.parse('2026-12-20T13:00:00Z');
  const toques = Array.from({ length: 10 }, (_, i) => [base + i * 3600000, 'f']);
  const vendas = [base + 5 * 60000, base + 3600000 + 10 * 60000, base + 4 * 3600000 + 20 * 60000];
  const c = A.atribuir(toques, vendas, 30 * 60000);
  assert.deepStrictEqual([c.feitas, c.vendasCom], [10, 3]);
  assert.strictEqual(A.linhaDia(c), '10 → 3 (30%)');
  assert.strictEqual(A.linhaDia(null), 'sem registro', 'falta dado nunca vira zero');
  // Venda fora da janela não entra; cada toque vira no máximo uma venda.
  assert.strictEqual(A.atribuir([[base, 'f']], [base + 31 * 60000], 30 * 60000).vendasCom, 0);
  assert.strictEqual(A.atribuir([[base, 'f']], [base + 1000, base + 2000], 30 * 60000).vendasCom, 1);
  ok('2 10 ações e 3 vendas → "10 → 3 (30%)" (puro)');

  // 3. 85% por 3 semanas, 30% com a ação contra 20% sem → automática.
  const sem3 = (vc, vs) => [0, 1, 2].map((i) => ({ week: 'w' + i, feitas: 170, naoFeitas: 30, vendasCom: vc, vendasSem: vs }));
  const av3 = A.avaliar(sem3(51, 6), A.LIMITES_PADRAO);
  assert.strictEqual(av3.estado, 'automatica', av3.motivo);
  assert.deepStrictEqual([av3.convCom, av3.convSem], [30, 20]);
  ok('3 85% por 3 semanas e 30% × 20% → automática (puro)');

  // 4. 85% por 3 semanas, conversão igual → trocar a ação.
  const av4 = A.avaliar(sem3(34, 6), A.LIMITES_PADRAO); // 20% × 20%
  assert.strictEqual(av4.estado, 'trocar a ação', av4.motivo);
  assert.ok(/não repetir mais/.test(av4.motivo));
  // Semana sem dado não vira zero nem aprova.
  const av4b = A.avaliar([{ feitas: 0, naoFeitas: 0 }, { feitas: 17, naoFeitas: 3 }, { feitas: 17, naoFeitas: 3 }], A.LIMITES_PADRAO);
  assert.strictEqual(av4b.estado, 'em treino'); assert.strictEqual(av4b.semanas[0].taxa, null);
  ok('4 85% por 3 semanas e conversão igual → "trocar a ação" (puro)');

  // 5. Meta do mês trava no dia 1.
  assert.strictEqual(A.metaTravada('2026-12', '2026-12-15'), true);
  assert.strictEqual(A.metaTravada('2026-12', '2026-12-01'), false);
  assert.strictEqual(A.metaTravada('2027-01', '2026-12-15'), false);
  assert.strictEqual(A.metaTravada('2026-11', '2026-12-01'), true);
  ok('5 meta trava depois do dia 1 (puro)');

  // 6. Dia sem venda com 6 ações → o fechamento mostra as 6 ações.
  const lf = A.linhasFechamento([{ name: 'Pedro Lima', feitas: 6, vendasCom: 0 }, { name: 'Jonas', feitas: 0, vendasCom: 0 }]);
  assert.deepStrictEqual(lf, ['  • Pedro Lima: 6 ações']);
  ok('6 fechamento mostra 6 ações sem venda (puro)');

  // Destaque só positivo.
  assert.strictEqual(A.fraseDestaque({ name: 'Pedro Lima', titulo: 'Pergunta da distância', feitas: 4, vendasCom: 2 }), 'O Pedro fez a ação "Pergunta da distância" ontem e fechou duas vendas assim.');
  assert.strictEqual(A.fraseDestaque({ name: 'Pedro', titulo: 'x', feitas: 0, vendasCom: 0 }), null);
  assert.strictEqual(A.weekOf('2026-12-25'), '2026-12-21');
  assert.strictEqual(A.weekOf('2026-12-27'), '2026-12-21');
  ok('destaque só positivo e semana de segunda a domingo');
})();

// ---------------- banco descartável ----------------
async function banco() {
  const { PrismaClient } = require('@prisma/client');
  const prisma = new PrismaClient();
  const tag = 'esc14test' + Date.now();
  const ids = [];
  const mkUser = async (name, role, extra = {}) => {
    const u = await prisma.user.create({ data: { name, role, email: name.replace(/\W/g, '').toLowerCase() + tag + '@t.test', phone: '839' + String(Date.now() + ids.length).slice(-8), pin: 'x', active: true, ...extra } });
    ids.push(u.id); return u;
  };
  try {
    await A.ensureSchema(prisma);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "SellerMonthlyGoal" ("sellerId" TEXT NOT NULL, "month" TEXT NOT NULL, "goalCents" INTEGER NOT NULL, "updatedById" TEXT, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT NOW(), PRIMARY KEY ("sellerId","month"))`);
    const store = await prisma.store.create({ data: { name: 'Loja Teste ' + tag, code: 'T' + Date.now().toString().slice(-6) } });
    const sa = await mkUser('Vendedor A', 'seller', { storeId: store.id });
    const sb = await mkUser('Vendedor B', 'seller', { storeId: store.id });
    const owner = await mkUser('Dono Teste', 'admin');

    // 1. Aula sem gatilho não publica.
    const a1 = await A.saveAula(prisma, { titulo: 'Aula teste 1', oQueE: 'O fato solto o cliente julga.', acao: 'Diga a frase.', numero: 'Conversão com × sem.', ordem: -2 }, owner.id);
    await assert.rejects(() => A.publicarAula(prisma, a1.id), /Gatilho/);
    await A.saveAula(prisma, { id: a1.id, titulo: 'Aula teste 1', oQueE: 'O fato solto o cliente julga.', gatilho: 'Quando o cliente estiver com o tênis na mão', acao: 'Diga a frase.', numero: 'Conversão com × sem.', ordem: -2 }, owner.id);
    await A.publicarAula(prisma, a1.id);
    const a2 = await A.saveAula(prisma, { titulo: 'Aula teste 2', oQueE: 'Saber.', gatilho: 'Quando abrir a conversa', acao: 'Diga.', numero: 'Prova.', ordem: -1 }, owner.id);
    await A.publicarAula(prisma, a2.id);
    // Publicada não pode perder campo.
    await assert.rejects(() => A.saveAula(prisma, { id: a2.id, titulo: 'Aula teste 2', oQueE: 'Saber.', acao: 'Diga.', numero: 'Prova.' }, owner.id), /não pode ficar sem/);
    ok('1 aula sem gatilho não publica (banco)');

    // 2. 10 ações e 3 vendas no dia.
    const day = '2026-12-22';
    const t0 = Date.parse(day + 'T12:00:00Z'); // 09:00 em João Pessoa
    for (let i = 0; i < 10; i++) await A.tocar(prisma, { sellerId: sa.id, tipo: 'f', now: new Date(t0 + i * 3600000) });
    for (const m of [5, 70, 250]) await prisma.sale.create({ data: { sellerId: sa.id, storeId: store.id, totalAmount: 100, status: 'completed', createdAt: new Date(t0 + m * 60000) } });
    const h2 = await A.hoje(prisma, sa.id, { now: new Date(t0 + 10 * 3600000) });
    assert.strictEqual(h2.linha, '10 → 3 (30%)');
    await A.desfazer(prisma, { sellerId: sa.id, now: new Date(t0 + 10 * 3600000) });
    assert.strictEqual((await A.hoje(prisma, sa.id, { now: new Date(t0 + 10 * 3600000) })).feitas, 9);
    await A.tocar(prisma, { sellerId: sa.id, tipo: 'f', now: new Date(t0 + 9 * 3600000) });
    // Fechar o dia grava as contagens e apaga os horários.
    await A.fecharDias(prisma, { now: new Date(Date.parse('2026-12-23T12:00:00Z')), sellerId: sa.id });
    const row = (await prisma.$queryRawUnsafe(`SELECT * FROM "EscolaAcaoDia" WHERE "sellerId"=$1 AND "day"=$2::date`, sa.id, day))[0];
    assert.deepStrictEqual([row.fechado, row.toques, row.feitas, row.vendasCom], [true, null, 10, 3]);
    ok('2 10 ações e 3 vendas → "10 → 3 (30%)" (banco, dia fechado sem horários)');

    // 3. 85% por 3 semanas, 30% × 20% → automática e libera a próxima aula.
    const seed = async (sellerId, aulaId, vc, vs) => {
      await prisma.$executeRawUnsafe(`UPDATE "EscolaAulaVendedor" SET "startDay"='2026-11-30' WHERE "sellerId"=$1 AND "status"='ATIVA'`, sellerId);
      await prisma.$executeRawUnsafe(`UPDATE "EscolaAula" SET "acaoDesde"='2026-11-01' WHERE "id"=$1`, aulaId);
      await prisma.$executeRawUnsafe(`DELETE FROM "EscolaAcaoDia" WHERE "sellerId"=$1`, sellerId);
      for (const w of ['2026-11-30', '2026-12-07', '2026-12-14']) {
        await prisma.$executeRawUnsafe(`INSERT INTO "EscolaAcaoDia" ("sellerId","day","aulaId","feitas","naoFeitas","vendasCom","vendasSem","fechado") VALUES ($1,$2::date,$3,170,30,$4,$5,true)`, sellerId, w, aulaId, vc, vs);
      }
    };
    const now3 = new Date('2026-12-23T15:00:00Z');
    await A.garantirAtiva(prisma, sb.id, { now: new Date('2026-11-30T12:00:00Z') });
    await seed(sb.id, a1.id, 51, 6);
    const av3 = await A.avaliarVendedor(prisma, sb.id, { now: now3 });
    assert.strictEqual(av3.estado, 'automatica', av3.motivo);
    const minhas = await prisma.$queryRawUnsafe(`SELECT "aulaId","status" FROM "EscolaAulaVendedor" WHERE "sellerId"=$1 ORDER BY "createdAt"`, sb.id);
    assert.deepStrictEqual(minhas.map((r) => [r.aulaId, r.status]), [[a1.id, 'AUTOMATICA'], [a2.id, 'ATIVA']]);
    ok('3 85% por 3 semanas e 30% × 20% → automática e libera a próxima aula (banco)');

    // 4. Conversão igual → alerta "trocar a ação", sem avançar.
    await prisma.$executeRawUnsafe(`UPDATE "EscolaAulaVendedor" SET "aulaId"=$2 WHERE "sellerId"=$1`, sa.id, a1.id);
    await seed(sa.id, a1.id, 34, 6);
    const av4 = await A.avaliarVendedor(prisma, sa.id, { now: now3 });
    assert.strictEqual(av4.estado, 'trocar a ação', av4.motivo);
    const ativaA = await prisma.$queryRawUnsafe(`SELECT "aulaId" FROM "EscolaAulaVendedor" WHERE "sellerId"=$1 AND "status"='ATIVA'`, sa.id);
    assert.strictEqual(ativaA[0].aulaId, a1.id);
    // A tela do vendedor não mostra o alerta cru; o painel do dono mostra.
    const pv = await A.painelVendedor(prisma, sa.id, { now: now3 });
    assert.strictEqual(pv.avaliacao.estado, 'em ajuste');
    ok('4 conversão igual → "trocar a ação" e a aula não avança (banco)');

    // Trocar a aula exige o porquê, e o vendedor vê o aviso.
    await assert.rejects(() => A.trocarAula(prisma, { sellerId: sa.id, aulaId: a2.id, motivo: 'curto', byId: owner.id }), /porquê/);
    await A.trocarAula(prisma, { sellerId: sa.id, aulaId: a2.id, motivo: 'O número não mexeu com essa ação.', byId: owner.id, now: now3 });
    const avs = await A.avisos(prisma, sa.id, { dias: 3650 });
    assert.ok(avs.some((x) => x.tipo === 'aula' && x.motivo === 'O número não mexeu com essa ação.'));
    ok('trocar a aula exige o porquê escrito, visível ao vendedor');

    // 5. Mudar a meta no dia 15 sem justificativa → bloqueado (a rota devolve 409 quando há mudança).
    await prisma.$executeRawUnsafe(`INSERT INTO "SellerMonthlyGoal" ("sellerId","month","goalCents") VALUES ($1,'2026-12',3000000)`, sa.id);
    const mud = await A.checarMudancaMeta(prisma, { month: '2026-12', goals: [{ sellerId: sa.id, goalCents: 2500000 }], today: '2026-12-15' });
    assert.strictEqual(mud.length, 1);
    assert.strictEqual((await A.checarMudancaMeta(prisma, { month: '2026-12', goals: [{ sellerId: sa.id, goalCents: 3000000 }], today: '2026-12-15' })).length, 0, 'sem mudança não pede justificativa');
    assert.strictEqual((await A.checarMudancaMeta(prisma, { month: '2026-12', goals: [{ sellerId: sa.id, goalCents: 2500000 }], today: '2026-12-01' })).length, 0, 'dia 1 ainda livre');
    await A.registrarMudancaMeta(prisma, { month: '2026-12', mudancas: mud, justificativa: 'Loja fechou 5 dias para reforma.', byId: owner.id });
    assert.ok((await A.avisos(prisma, sa.id, { dias: 3650 })).some((x) => x.tipo === 'meta' && /R\$\s?30\.000,00 para R\$\s?25\.000,00/.test(x.texto)));
    ok('5 meta no dia 15 sem justificativa → bloqueada; com justificativa o vendedor é avisado');

    // 6. Dia sem venda com 6 ações → o fechamento mostra as 6 ações.
    const d6 = new Date('2026-12-24T13:00:00Z');
    for (let i = 0; i < 6; i++) await A.tocar(prisma, { sellerId: sb.id, tipo: 'f', now: new Date(d6.getTime() + i * 60000) });
    const fh = await A.fechamentoHoje(prisma, { now: new Date('2026-12-24T23:30:00Z') });
    assert.ok(fh.includes('  • Vendedor B: 6 ações'), JSON.stringify(fh));
    ok('6 dia sem venda com 6 ações → o fechamento mostra as 6 ações (banco)');

    // Checklist: cada "não" vira tarefa; voltar para "sim" tira a tarefa não feita.
    const ck = await A.saveChecklist(prisma, { storeId: store.id, week: '2026-12-24', answers: { meta: 'nao', grade: 'sim', apoio: 'nao' }, byId: owner.id });
    assert.strictEqual(ck.tarefas, 2);
    assert.strictEqual(await prisma.agendaActivity.count({ where: { storeId: store.id } }), 2);
    await A.saveChecklist(prisma, { storeId: store.id, week: '2026-12-21', answers: { meta: 'sim', apoio: 'nao' }, byId: owner.id });
    assert.strictEqual(await prisma.agendaActivity.count({ where: { storeId: store.id } }), 1);
    ok('checklist semanal: cada "não" vira tarefa, sem duplicar');

    // Relatório pro Claude sem dado de cliente.
    const rel = await A.relatorioClaude(prisma, { now: now3 });
    assert.ok(rel.includes('Vendedor A') && !/cpf|telefone/i.test(rel));
    ok('relatório pro Claude sai sem dado de cliente');

    // 7. O vendedor A não vê os números do vendedor B (rota real com login real).
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-escola-14';
    const jwt = require('jsonwebtoken');
    const express = require('express');
    const app = express(); app.use(express.json()); app.use('/api/escola', require('../src/routes/escola'));
    const srv = app.listen(0); const port = srv.address().port;
    const tok = jwt.sign({ userId: sa.id, role: 'seller' }, require('../src/services/jwtSecret').resolveJwtSecret(), { expiresIn: '1h' });
    const call = (p, m, b) => fetch('http://127.0.0.1:' + port + '/api/escola' + p, { method: m || 'GET', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
    try {
      assert.strictEqual((await call('/aula?seller=' + sb.id)).status, 403);
      assert.strictEqual((await call('/aula/toque?seller=' + sb.id, 'POST', { tipo: 'f' })).status, 403);
      assert.strictEqual((await call('/admin/aulas')).status, 403);
      const mine = await call('/aula');
      assert.strictEqual(mine.status, 200);
      const body = await mine.json();
      assert.strictEqual(body.seller.id, sa.id);
      assert.ok(!JSON.stringify(body).includes(sb.id), 'resposta do A não traz o B');
    } finally { srv.close(); }
    ok('7 o vendedor A não vê os números do vendedor B (rota)');
  } finally {
    // Limpeza: banco descartável, mas apaga o que criou.
    await prisma.$executeRawUnsafe(`DELETE FROM "EscolaAcaoDia" WHERE "sellerId" = ANY($1)`, ids).catch(() => {});
    await prisma.$executeRawUnsafe(`DELETE FROM "EscolaAulaVendedor" WHERE "sellerId" = ANY($1)`, ids).catch(() => {});
    await prisma.$executeRawUnsafe(`DELETE FROM "EscolaAviso" WHERE "sellerId" = ANY($1)`, ids).catch(() => {});
    await prisma.$executeRawUnsafe(`DELETE FROM "EscolaAula" WHERE "titulo" LIKE 'Aula teste %'`).catch(() => {});
    await prisma.$executeRawUnsafe(`DELETE FROM "SellerMonthlyGoal" WHERE "sellerId" = ANY($1)`, ids).catch(() => {});
    await prisma.sale.deleteMany({ where: { sellerId: { in: ids } } }).catch(() => {});
    await prisma.agendaActivity.deleteMany({ where: { id: { startsWith: 'esc-chk-' } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: ids } } }).catch(() => {});
    await prisma.$disconnect();
  }
}

(async () => {
  if (process.env.ESCOLA_TEST_DB === '1') {
    if (/railway|rlwy|proxy\.rlwy/i.test(String(process.env.DATABASE_URL || ''))) throw new Error('Recusado: DATABASE_URL parece produção.');
    await banco();
  } else console.log('  (banco pulado: ESCOLA_TEST_DB=1 com um Postgres descartável roda o fluxo inteiro)');
  console.log('PASS ' + pass + ' testes da Seção 14 da Escola');
})().catch((e) => { console.error('FALHOU:', e); process.exit(1); });
