// /api/meta-dia — meta do dia no grupo de WhatsApp + story da loja (dono 18/12/2026).
//   GET /img/:id.jpg        PÚBLICO: imagem do story (a Meta baixa daqui; vale 6h)
//   GET /painel             [admin] quem está trabalhando hoje, meta, quanto vendeu, fechamento, envios do dia
//   GET /story-preview      [admin] ?sellerId= — prévia do story (não publica)
//   GET /textos             [admin] prévia das 3 mensagens (não envia)
const express = require('express');
const { authMiddleware, prisma } = require('../middleware');
const meta = require('../services/metaDiaGrupo');

const router = express.Router();
const ADMIN = ['admin', 'superadmin'];

router.get('/img/:id', (req, res) => {
  const buf = meta.image(req.params.id);
  if (!buf) return res.status(404).json({ error: 'imagem expirada' });
  res.set('Content-Type', 'image/jpeg').set('Cache-Control', 'public, max-age=3600').send(buf);
});

router.use(authMiddleware, async (req, res, next) => {
  const u = await prisma.user.findUnique({ where: { id: req.userId }, select: { role: true } }).catch(() => null);
  if (!u || !ADMIN.includes(u.role)) return res.status(403).json({ error: 'Só o administrador.' });
  next();
});

router.get('/painel', async (req, res) => {
  try {
    const p = await meta.painel(prisma);
    res.json({ ativo: await meta.ativo(prisma), ...p, envios: await meta.envios(prisma, p.day) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Liga/desliga os envios (começa desligado). POST /rodar roda o passo agora (só envia se ligado).
router.post('/ativo', async (req, res) => {
  try { res.json({ ativo: await meta.setAtivo(prisma, !!(req.body && req.body.ativo)) }); } catch (e) { res.status(500).json({ error: e.message }); }
});
router.post('/rodar', async (req, res) => {
  try { res.json(await meta.tick(prisma)); } catch (e) { res.status(500).json({ error: e.message }); }
});

router.get('/textos', async (req, res) => {
  try {
    const p = await meta.painel(prisma);
    const hit = p.sellers.filter((s) => s.hit);
    const ex = p.sellers[0] || { first: 'Fulano', sellerId: 'x', store: null };
    res.json({
      parabens: meta.textoParabens(hit[0] || ex, p.day, 'sportsetennisbessa'),
      duasHoras: meta.textoDuasHoras(p.sellers, hit, p.day, 1320),
      umaHora: meta.textoUmaHora(p.sellers, p.day, 1320),
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.get('/story-preview', async (req, res) => {
  try {
    const p = await meta.painel(prisma);
    const s = p.sellers.find((x) => x.sellerId === req.query.sellerId) || p.sellers.find((x) => x.store);
    if (!s || !s.store) return res.status(404).json({ error: 'ninguém trabalhando hoje com loja' });
    const lojas = require('../config/lojasContato').LOJAS;
    const loja = lojas.find((l) => l.code === s.store.code);
    if (!loja || !loja.instagram) return res.status(400).json({ error: 'loja sem Instagram: ' + s.store.code });
    const foto = req.query.foto || (await meta.nextPhoto(prisma, loja.code));
    res.set('X-Foto', String(foto || ''));
    const buf = await meta.renderStory({ first: s.first, storeCode: loja.code, storeTitle: loja.titulo, count: s.count, endMin: s.end, foto });
    res.set('Content-Type', 'image/jpeg').send(buf);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
