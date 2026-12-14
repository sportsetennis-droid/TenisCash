// /api/escala-5x2 — Agenda Escala 5x2 (dono 14/12/2026).
// Vendedor: escolhe os dias e o horário de cada semana (link pessoal do WhatsApp ou login do app).
// Empresa (/admin): vê o quadro por loja, ajusta e confirma. Só a confirmação vira escala.

const express = require('express');
const { authMiddleware, adminMiddleware, prisma } = require('../middleware');
const escala = require('../services/escala5x2');
const selfSchedule = require('../services/selfSchedule');

const router = express.Router();
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

// ---------- Empresa ----------
const admin = express.Router();
admin.use(authMiddleware, adminMiddleware);
admin.get('/', async (req, res) => {
  try { res.json(await escala.quadroDaSemana(prisma, req.query.inicio)); }
  catch (err) { console.error('[escala5x2:quadro]', err); res.status(500).json({ error: 'Não foi possível carregar o quadro.' }); }
});
admin.put('/dia', async (req, res) => {
  try { const r = await escala.definirDia(prisma, req.body || {}); if (r.error) return res.status(400).json(r); res.json(r); }
  catch (err) { console.error('[escala5x2:dia]', err); res.status(500).json({ error: 'Não foi possível salvar.' }); }
});
admin.post('/confirmar', async (req, res) => {
  try {
    const b = req.body || {};
    const r = await escala.confirmarSemana(prisma, { storeId: b.storeId, inicio: b.inicio, adminId: req.userId, confirmar: b.reabrir !== true });
    if (r.error) return res.status(400).json(r);
    res.json(r);
  } catch (err) { console.error('[escala5x2:confirmar]', err); res.status(500).json({ error: 'Não foi possível confirmar.' }); }
});
router.use('/admin', admin);

// ---------- Vendedor ----------
function identify(req, res, next) {
  const k = req.query.k || req.get('x-escala-key');
  if (k) {
    const sellerId = selfSchedule.sellerFromLink(k);
    if (!sellerId) return res.status(401).json({ error: 'Este link venceu. Peça um novo ou entre pelo app TenisCash.' });
    req.userId = sellerId; return next();
  }
  return authMiddleware(req, res, next);
}
async function loadSeller(req, res) {
  const u = await prisma.user.findUnique({ where: { id: req.userId }, select: { id: true, name: true, role: true, active: true, storeId: true, store: { select: { id: true, code: true, name: true } } } });
  if (!u || !u.active || u.role !== 'seller') { res.status(403).json({ error: 'A Agenda Escala 5x2 é só para a equipe de vendas.' }); return null; }
  if (!u.storeId) { res.status(403).json({ error: 'Seu cadastro está sem loja. Fale com a empresa.' }); return null; }
  return u;
}

router.get('/', identify, async (req, res) => {
  try {
    const u = await loadSeller(req, res); if (!u) return;
    const r = await escala.agendaDoVendedor(prisma, u);
    if (r.error) return res.status(403).json(r);
    res.json(r);
  } catch (err) { console.error('[escala5x2:get]', err); res.status(500).json({ error: 'Não foi possível carregar a agenda.' }); }
});

router.put('/semana', identify, async (req, res) => {
  try {
    const u = await loadSeller(req, res); if (!u) return;
    const b = req.body || {};
    const r = await escala.salvarSemana(prisma, u, b.inicio, b.dias);
    if (r.error) return res.status(400).json(r);
    res.json(r);
  } catch (err) { console.error('[escala5x2:put]', err); res.status(500).json({ error: 'Não foi possível salvar. Tente de novo.' }); }
});

module.exports = router;
