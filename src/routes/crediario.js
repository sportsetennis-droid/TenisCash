// Cartão Digital Sports & Tennis (crediário interno). /api/crediario
const express = require('express');
const { authMiddleware, adminMiddleware, prisma } = require('../middleware');
const crediario = require('../services/crediario');

const router = express.Router();
router.use(authMiddleware);
router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
// Valor em reais como o dono digita: "500", "49,90", "1.500", "1.234,56". Formato estranho é recusado.
function cents(v) {
  if (v == null) return null;
  const s = String(v).replace(/[R$\s]/g, '');
  if (!s) return null;
  let n;
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) n = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d+(,\d{1,2})?$/.test(s)) n = s.replace(',', '.');
  else if (/^\d+\.\d{1,2}$/.test(s)) n = s;
  else return NaN;
  const c = Math.round(Number(n) * 100);
  return c > 100000000 ? NaN : c; // teto de R$ 1 milhão: acima disso é erro de digitação
}
const SAFE = /^(Valor|Parcelas|Data|Cada|Informe|Cart|Compra|O primeiro|Pessoa|Essa|Limite|Situa)/;
function fail(res, err) {
  const msg = String((err && err.message) || '');
  if (SAFE.test(msg)) return res.status(400).json({ error: msg });
  console.error('[crediario]', err);
  res.status(500).json({ error: 'Não foi possível concluir. Confira os valores e tente de novo.' });
}

// Cartão de quem está logado (TenisCash ou Club: a conta é a mesma).
router.get('/me', async (req, res) => {
  try {
    const card = await crediario.getCard(prisma, { userId: req.userId });
    if (!card) return res.json({ card: null });
    res.json(await crediario.cardDetail(prisma, card));
  } catch (err) { console.error('[crediario/me]', err); res.status(500).json({ error: 'Erro ao carregar o cartão.' }); }
});

const admin = express.Router();
admin.use(adminMiddleware);
admin.get('/cards', async (_req, res) => {
  try { res.json({ defaultLimitCents: crediario.DEFAULT_LIMIT_CENTS, maxInstallments: crediario.MAX_INSTALLMENTS, cards: await crediario.listCards(prisma) }); }
  catch (err) { console.error('[crediario/cards]', err); res.status(500).json({ error: 'Erro ao listar os cartões.' }); }
});
admin.get('/users', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 3) return res.json({ users: [] });
    const digits = q.replace(/\D/g, '');
    const users = await prisma.user.findMany({
      where: { OR: [{ name: { contains: q, mode: 'insensitive' } }, ...(digits.length >= 4 ? [{ phone: { contains: digits } }] : [])] },
      select: { id: true, name: true, phone: true, role: true }, take: 20, orderBy: { name: 'asc' },
    });
    res.json({ users });
  } catch (err) { res.status(500).json({ error: 'Erro na busca.' }); }
});
admin.post('/cards', async (req, res) => {
  try { const c = await crediario.createCard(prisma, { userId: req.body.userId, limitCents: cents(req.body.limit), note: req.body.note, createdById: req.userId }); res.json({ ok: true, id: c.id }); }
  catch (err) { fail(res, err); }
});
admin.get('/cards/:id', async (req, res) => {
  try { const card = await crediario.getCard(prisma, { id: req.params.id }); if (!card) return res.status(404).json({ error: 'Cartão não encontrado.' }); res.json(await crediario.cardDetail(prisma, card)); }
  catch (err) { res.status(500).json({ error: 'Erro ao carregar o cartão.' }); }
});
admin.patch('/cards/:id', async (req, res) => {
  try { await crediario.updateCard(prisma, req.params.id, { limitCents: cents(req.body.limit), status: req.body.status }); res.json({ ok: true }); }
  catch (err) { fail(res, err); }
});
admin.post('/cards/:id/purchases', async (req, res) => {
  try {
    const b = req.body || {};
    const id = await crediario.addPurchase(prisma, req.params.id, { description: b.description, totalCents: cents(b.total), installments: b.installments,
      purchaseDate: b.purchaseDate, firstDueDate: b.firstDueDate, storeId: b.storeId, createdById: req.userId, force: b.force === true });
    res.json({ ok: true, id });
  } catch (err) { fail(res, err); }
});
admin.post('/purchases/:id/cancel', async (req, res) => {
  try { await crediario.cancelPurchase(prisma, req.params.id, req.userId); res.json({ ok: true }); } catch (err) { fail(res, err); }
});
admin.post('/installments/:id/pay', async (req, res) => {
  try { await crediario.payInstallment(prisma, req.params.id, { amountCents: cents(req.body && req.body.amount), userId: req.userId, undo: !!(req.body && req.body.undo) }); res.json({ ok: true }); }
  catch (err) { fail(res, err); }
});
router.use('/admin', admin);

module.exports = router;
module.exports.cents = cents;
