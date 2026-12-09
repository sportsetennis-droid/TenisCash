// Ordem de impressão remota para o PDV das lojas (dono 09/12/2026: "loga na loja, coloca no
// sistema e bota pra imprimir").
// O admin cria uma ordem para uma ou mais lojas; o PDV (public/loja.html), aberto no caixa,
// consulta a cada 30 s, imprime a página pedida num iframe escondido e confirma.
// Ordens ficam em memória (some no reinício do servidor) e vencem em 12 h: é para impressões
// pontuais de marketing, não para documento fiscal.

const express = require('express');
const crypto = require('crypto');
const { authMiddleware, prisma } = require('../middleware');

const router = express.Router();
router.use(authMiddleware);

const ADMIN = new Set(['admin', 'superadmin', 'manager']);
const TTL_MS = 12 * 60 * 60 * 1000;
const jobs = new Map(); // id -> job

function prune() {
  const now = Date.now();
  for (const [id, j] of jobs) if (now - j.createdAt > TTL_MS) jobs.delete(id);
}

// Só página do próprio site (caminho relativo), nunca outro domínio.
function safePath(p) {
  const s = String(p || '').trim();
  return /^\/[A-Za-z0-9._~\-/]+(\?[A-Za-z0-9._~\-=&%]*)?$/.test(s) && !s.startsWith('//') ? s : null;
}

function canSeeStore(req, storeId) {
  if (ADMIN.has(req.userRole)) return true;
  const u = req.authUser || {};
  return u.storeId === storeId || (Array.isArray(u.storeIds) && u.storeIds.includes(storeId));
}

const view = j => ({ id: j.id, storeId: j.storeId, storeCode: j.storeCode, storeName: j.storeName, path: j.path, label: j.label, copies: j.copies, status: j.status, createdAt: new Date(j.createdAt).toISOString(), claimedAt: j.claimedAt ? new Date(j.claimedAt).toISOString() : null, doneAt: j.doneAt ? new Date(j.doneAt).toISOString() : null, info: j.info || null });

// POST /api/print-jobs  { path, label, copies?, storeCodes?: ['LOJA02',...] }  (sem storeCodes = todas as lojas Sports & Tennis ativas, menos o Baratão LOJA01)
router.post('/', async (req, res) => {
  if (!ADMIN.has(req.userRole)) return res.status(403).json({ error: 'Só administrador cria ordem de impressão' });
  const path = safePath(req.body?.path);
  if (!path) return res.status(400).json({ error: 'path inválido (use um caminho do próprio site, ex. /cupom-vendedor.html)' });
  const label = String(req.body?.label || 'Impressão').slice(0, 80);
  const copies = Math.min(Math.max(parseInt(req.body?.copies, 10) || 1, 1), 5);
  const codes = Array.isArray(req.body?.storeCodes) && req.body.storeCodes.length ? req.body.storeCodes.map(c => String(c).toUpperCase()) : null;
  const stores = await prisma.store.findMany({
    where: codes ? { code: { in: codes } } : { active: true, code: { not: 'LOJA01' } },
    select: { id: true, code: true, name: true },
    orderBy: { code: 'asc' },
  });
  if (!stores.length) return res.status(404).json({ error: 'Nenhuma loja encontrada' });
  prune();
  const created = stores.map(s => {
    const j = { id: crypto.randomUUID(), storeId: s.id, storeCode: s.code, storeName: s.name, path, label, copies, status: 'pending', createdAt: Date.now(), createdBy: req.userId };
    jobs.set(j.id, j);
    return view(j);
  });
  res.json({ ok: true, jobs: created });
});

// GET /api/print-jobs  (admin) → situação das ordens
router.get('/', (req, res) => {
  if (!ADMIN.has(req.userRole)) return res.status(403).json({ error: 'Acesso restrito' });
  prune();
  res.json({ jobs: [...jobs.values()].sort((a, b) => b.createdAt - a.createdAt).map(view) });
});

// GET /api/print-jobs/pending?storeId=  (PDV) → entrega as ordens da loja e marca como entregues
router.get('/pending', (req, res) => {
  const storeId = String(req.query.storeId || '');
  if (!storeId) return res.status(400).json({ error: 'storeId obrigatório' });
  if (!canSeeStore(req, storeId)) return res.status(403).json({ error: 'Loja fora do seu acesso' });
  prune();
  const now = Date.now();
  const mine = [...jobs.values()].filter(j => j.storeId === storeId && (j.status === 'pending' || (j.status === 'claimed' && now - j.claimedAt > 3 * 60 * 1000)));
  for (const j of mine) { j.status = 'claimed'; j.claimedAt = now; }
  res.json({ jobs: mine.map(view) });
});

// POST /api/print-jobs/:id/ack  { ok, info }  (PDV) → confirma que mandou para a impressora
router.post('/:id/ack', (req, res) => {
  const j = jobs.get(req.params.id);
  if (!j) return res.status(404).json({ error: 'Ordem não encontrada' });
  if (!canSeeStore(req, j.storeId)) return res.status(403).json({ error: 'Loja fora do seu acesso' });
  j.status = req.body?.ok === false ? 'failed' : 'printed';
  j.doneAt = Date.now();
  j.info = String(req.body?.info || '').slice(0, 200) || null;
  res.json({ ok: true, job: view(j) });
});

module.exports = router;
