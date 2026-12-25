// Escola — questionário invertido do vendedor. /api/escola
const express = require('express');
const { authMiddleware, prisma } = require('../middleware');
const escola = require('../services/escolaInvertido');
const aulas = require('../services/escolaAulas');

const router = express.Router();
router.use(authMiddleware);
router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

// Quem conduz e vê o painel: só o dono (admin). Gerente não entra: a resposta sincera não pode virar avaliação.
const isOwner = (req) => ['admin', 'superadmin'].includes(req.userRole);
const isSeller = (req) => ['seller', 'manager'].includes(req.userRole);
const SELLER_ROLES = ['seller', 'manager', 'admin', 'superadmin'];

function fail(res, err, where) {
  if (err && err.expose) return res.status(400).json({ error: err.message });
  console.error('[escola' + (where ? '/' + where : '') + ']', err);
  res.status(500).json({ error: 'Não foi possível concluir. Tente de novo.' });
}
// De quem é a tela: o vendedor logado, ou o vendedor que o dono escolheu.
async function sellerOf(req, res) {
  const asked = String(req.query.seller || (req.body && req.body.sellerId) || '').trim();
  if (!isOwner(req) && !isSeller(req)) { res.status(403).json({ error: 'A Escola é da conta do vendedor.' }); return null; }
  if (!isOwner(req) && asked && asked !== req.userId) { res.status(403).json({ error: 'Esta conta só abre a própria Escola. Para abrir a de outro vendedor, entre com a conta do dono.' }); return null; }
  const sid = isOwner(req) ? asked : req.userId;
  if (!sid) return { pick: true };
  const u = await prisma.user.findUnique({ where: { id: sid }, select: { id: true, name: true, role: true } });
  if (!u || !SELLER_ROLES.includes(u.role)) { res.status(404).json({ error: 'Vendedor não encontrado.' }); return null; }
  return u;
}
async function roundOf(req, res) {
  const r = await escola.getRound(prisma, req.params.id);
  if (!r || (!isOwner(req) && r.sellerId !== req.userId)) { res.status(404).json({ error: 'Rodada não encontrada.' }); return null; }
  return r;
}

router.get('/me', async (req, res) => {
  try {
    const u = await sellerOf(req, res); if (!u) return;
    const me = { id: req.userId, owner: isOwner(req) };
    if (u.pick) {
      const sellers = await prisma.user.findMany({ where: { role: 'seller', active: true }, select: { id: true, name: true, store: { select: { name: true } } }, orderBy: { name: 'asc' } });
      return res.json({ me, pick: sellers.map((s) => ({ id: s.id, name: s.name, store: s.store ? s.store.name : null })) });
    }
    res.json({ me, seller: { id: u.id, name: u.name }, ...(await escola.state(prisma, u.id)) });
  } catch (err) { fail(res, err, 'me'); }
});
router.post('/rodada', async (req, res) => {
  try {
    const u = await sellerOf(req, res); if (!u) return;
    if (u.pick) return res.status(400).json({ error: 'Escolha o vendedor.' });
    const force = isOwner(req) && req.body.force === true;
    // Refazer antes do prazo troca o compromisso: exige o porquê escrito, visível ao vendedor.
    const motivo = String(req.body.motivo || '').trim();
    if (force && motivo.length < 10) return res.status(400).json({ error: 'Escreva o porquê de refazer antes do prazo. O vendedor vai ler.', precisaMotivo: true });
    const r = await escola.startRound(prisma, { sellerId: u.id, startedById: req.userId, force });
    if (force) await aulas.aviso(prisma, { sellerId: u.id, tipo: 'compromisso', texto: 'O questionário foi refeito antes do prazo: o compromisso atual vai ser trocado.', motivo, byId: req.userId });
    res.json({ ok: true, id: r.id });
  } catch (err) { fail(res, err, 'rodada'); }
});
router.patch('/rodada/:id/marcas', async (req, res) => {
  try { const r = await roundOf(req, res); if (!r) return; await escola.saveMarks(prisma, r.id, { marks: req.body.marks, extra: req.body.extra }); res.json({ ok: true }); }
  catch (err) { fail(res, err, 'marcas'); }
});
router.post('/rodada/:id/concluir', async (req, res) => {
  try { const r = await roundOf(req, res); if (!r) return; await escola.finishMarks(prisma, r.id); res.json({ ok: true }); }
  catch (err) { fail(res, err, 'concluir'); }
});
router.post('/rodada/:id/voltar', async (req, res) => {
  try { const r = await roundOf(req, res); if (!r) return; await escola.reopenMarks(prisma, r.id); res.json({ ok: true }); }
  catch (err) { fail(res, err, 'voltar'); }
});
router.post('/rodada/:id/compromisso', async (req, res) => {
  try {
    const r = await roundOf(req, res); if (!r) return;
    await escola.commit(prisma, r.id, { itemN: req.body.itemN, commitment: req.body.commitment, metricLabel: req.body.metricLabel, metricType: req.body.metricType, closedById: req.userId });
    res.json({ ok: true });
  } catch (err) { fail(res, err, 'compromisso'); }
});
router.post('/rodada/:id/registro', async (req, res) => {
  try { const r = await roundOf(req, res); if (!r) return; res.json({ ok: true, ...(await escola.logDay(prisma, r.id, { value: req.body.value, day: req.body.day })) }); }
  catch (err) { fail(res, err, 'registro'); }
});

// Rodada aberta por engano: quem é dono dela (ou o dono) descarta enquanto não virou compromisso.
router.delete('/rodada/:id', async (req, res) => {
  try { const r = await roundOf(req, res); if (!r) return; await escola.discardRound(prisma, r.id); res.json({ ok: true }); }
  catch (err) { fail(res, err, 'descartar'); }
});

// ===================== Aulas (Seção 14): saber que vira ação automática =====================
// Tela do vendedor: só os números dele (sellerOf barra a conta de outro vendedor).
router.get('/aula', async (req, res) => {
  try {
    const u = await sellerOf(req, res); if (!u) return;
    if (u.pick) return res.status(400).json({ error: 'Escolha o vendedor.' });
    res.json({ seller: { id: u.id, name: u.name }, proprio: u.id === req.userId, ...(await aulas.painelVendedor(prisma, u.id)) });
  } catch (err) { fail(res, err, 'aula'); }
});
// Um toque no atendimento. Só o próprio vendedor marca.
router.post('/aula/toque', async (req, res) => {
  try {
    const u = await sellerOf(req, res); if (!u) return;
    if (u.pick || u.id !== req.userId) return res.status(403).json({ error: 'Só o próprio vendedor marca o atendimento.' });
    const hoje = await aulas.tocar(prisma, { sellerId: u.id, tipo: req.body.tipo });
    res.json({ ok: true, hoje, curva: await aulas.curva(prisma, u.id) });
  } catch (err) { fail(res, err, 'toque'); }
});
router.post('/aula/desfazer', async (req, res) => {
  try {
    const u = await sellerOf(req, res); if (!u) return;
    if (u.pick || u.id !== req.userId) return res.status(403).json({ error: 'Só o próprio vendedor marca o atendimento.' });
    const hoje = await aulas.desfazer(prisma, { sellerId: u.id });
    res.json({ ok: true, hoje, curva: await aulas.curva(prisma, u.id) });
  } catch (err) { fail(res, err, 'desfazer'); }
});
// Fundamentos: leitura para vendedores e dono, sem prova.
router.get('/fundamentos', async (_req, res) => {
  try { const v = await aulas.getConfig(prisma, 'fundamentos', null); res.json({ texto: v && v.texto ? v.texto : null, updatedAt: v && v.at ? v.at : null }); }
  catch (err) { fail(res, err, 'fundamentos'); }
});

const admin = express.Router();
admin.use((req, res, next) => (isOwner(req) ? next() : res.status(403).json({ error: 'Acesso restrito ao dono.' })));
admin.get('/painel', async (_req, res) => {
  try { res.json(await escola.panel(prisma)); } catch (err) { fail(res, err, 'painel'); }
});
admin.get('/questionario', async (_req, res) => {
  try { const q = await escola.activeQuestionario(prisma); res.json(q ? { version: q.version, content: q.content } : { version: null, content: null }); }
  catch (err) { fail(res, err, 'questionario'); }
});
admin.put('/questionario', async (req, res) => {
  try { res.json({ ok: true, ...(await escola.saveQuestionario(prisma, req.body.content, req.userId)) }); } catch (err) { fail(res, err, 'questionario'); }
});
admin.post('/rodada/:id/fechar', async (req, res) => {
  try {
    const motivo = String((req.body && req.body.motivo) || '').trim();
    if (motivo.length < 10) return res.status(400).json({ error: 'Escreva o porquê de fechar o compromisso. O vendedor vai ler.', precisaMotivo: true });
    const r = await escola.getRound(prisma, req.params.id);
    await escola.closeRound(prisma, req.params.id, { closedById: req.userId });
    if (r) await aulas.aviso(prisma, { sellerId: r.sellerId, tipo: 'compromisso', texto: 'Seu compromisso foi fechado antes do prazo.', motivo, byId: req.userId });
    res.json({ ok: true });
  } catch (err) { fail(res, err, 'fechar'); }
});
admin.delete('/rodada/:id', async (req, res) => {
  try {
    const r = await escola.getRound(prisma, req.params.id);
    if (!r) return res.status(404).json({ error: 'Rodada não encontrada.' });
    // Rodada na própria conta de quem está logado é teste: pode apagar inteira. A de vendedor, só antes de virar compromisso.
    if (r.sellerId === req.userId) await escola.eraseRound(prisma, r.id); else await escola.discardRound(prisma, r.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err, 'apagar'); }
});
// ----- Aulas (Seção 14), só o dono -----
admin.get('/aulas', async (_req, res) => { try { res.json(await aulas.painelDono(prisma)); } catch (err) { fail(res, err, 'aulas'); } });
admin.put('/aulas', async (req, res) => {
  try { const a = await aulas.saveAula(prisma, req.body || {}, req.userId); res.json({ ok: true, id: a.id, checagem: aulas.checarAula(a) }); } catch (err) { fail(res, err, 'aulas:salvar'); }
});
admin.post('/aulas/:id/publicar', async (req, res) => {
  try { await aulas.publicarAula(prisma, req.params.id); res.json({ ok: true }); } catch (err) { fail(res, err, 'aulas:publicar'); }
});
admin.delete('/aulas/:id', async (req, res) => {
  try { await aulas.arquivarAula(prisma, req.params.id); res.json({ ok: true }); } catch (err) { fail(res, err, 'aulas:arquivar'); }
});
admin.post('/vendedor/:id/aula', async (req, res) => {
  try { await aulas.trocarAula(prisma, { sellerId: String(req.params.id), aulaId: req.body.aulaId, motivo: req.body.motivo, byId: req.userId }); res.json({ ok: true }); }
  catch (err) { fail(res, err, 'aulas:trocar'); }
});
admin.put('/vendedor/:id/puxa', async (req, res) => {
  try { res.json({ ok: true, tipo: await aulas.setPuxa(prisma, String(req.params.id), req.body.tipo, req.userId) }); } catch (err) { fail(res, err, 'puxa'); }
});
admin.put('/limites', async (req, res) => {
  try { res.json({ ok: true, limites: await aulas.saveLimites(prisma, req.body || {}, req.userId) }); } catch (err) { fail(res, err, 'limites'); }
});
admin.put('/fundamentos', async (req, res) => {
  try {
    const texto = String((req.body && req.body.texto) || '').trim().slice(0, 20000);
    if (!texto) return res.status(400).json({ error: 'Texto vazio.' });
    await aulas.setConfig(prisma, 'fundamentos', { texto, at: new Date().toISOString() }, req.userId);
    res.json({ ok: true });
  } catch (err) { fail(res, err, 'fundamentos'); }
});
admin.get('/destaque', async (_req, res) => { try { res.json(await aulas.destaque(prisma)); } catch (err) { fail(res, err, 'destaque'); } });
admin.get('/checklist', async (req, res) => {
  try { res.json(await aulas.checklist(prisma, { week: /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.week || '')) ? String(req.query.week) : aulas.ymd(new Date()) })); }
  catch (err) { fail(res, err, 'checklist'); }
});
admin.put('/checklist', async (req, res) => {
  try {
    const week = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body.week || '')) ? String(req.body.week) : aulas.ymd(new Date());
    res.json({ ok: true, ...(await aulas.saveChecklist(prisma, { storeId: req.body.storeId, week, answers: req.body.answers, byId: req.userId })) });
  } catch (err) { fail(res, err, 'checklist'); }
});
// Relatório pro Claude: sem nome, CPF ou telefone de cliente.
admin.get('/relatorio-claude', async (_req, res) => {
  try { res.type('text/plain; charset=utf-8').send(await aulas.relatorioClaude(prisma)); } catch (err) { fail(res, err, 'relatorio'); }
});

router.use('/admin', admin);

module.exports = router;
