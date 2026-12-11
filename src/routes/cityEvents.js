// Calendário de eventos da cidade.
//   GET    /api/eventos?regiao=JP|CG        → público, eventos de hoje em diante
//   GET    /api/eventos/calendario.ics      → público, para assinar no celular
//   POST   /api/eventos                     → admin cria
//   PUT    /api/eventos/:id                 → admin edita
//   DELETE /api/eventos/:id                 → admin tira do calendário
const express = require('express');
const { authMiddleware, adminMiddleware, prisma } = require('../middleware');
const { publicBaseUrl } = require('../config/publicUrl');
const cityEvents = require('../services/cityEvents');

const router = express.Router();

function regionParam(req) {
  const r = String(req.query.regiao || req.query.region || '').toUpperCase();
  return cityEvents.REGIONS[r] ? r : null;
}

router.get('/', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const events = await cityEvents.list(prisma, { region: regionParam(req) });
    res.json({ today: cityEvents.todayYmd(), regions: cityEvents.REGIONS, categories: cityEvents.CATEGORIES, events });
  } catch (e) {
    console.error('[eventos:list]', e.message);
    res.status(500).json({ error: 'Não foi possível carregar o calendário agora.' });
  }
});

router.get('/calendario.ics', async (req, res) => {
  res.set('Cache-Control', 'public, max-age=900');
  try {
    const region = regionParam(req);
    const events = await cityEvents.list(prisma, { fromYmd: cityEvents.addDays(cityEvents.todayYmd(), -14), region });
    let host = 'clubsportsetennis.com.br';
    try { host = new URL(publicBaseUrl()).host; } catch (_) { /* mantém o padrão */ }
    res.set('Content-Disposition', 'inline; filename="eventos.ics"');
    res.type('text/calendar; charset=utf-8').send(cityEvents.buildIcs(events, { host, region }));
  } catch (e) {
    console.error('[eventos:ics]', e.message);
    res.status(500).type('text/plain').send('Erro ao montar o calendário.');
  }
});

// Admin: lista completa, com o que está pendente de confirmação e o motivo.
router.get('/pendentes', authMiddleware, adminMiddleware, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const all = await cityEvents.list(prisma, { withPending: true });
    res.json({ events: all.filter((e) => e.pending) });
  } catch (e) { console.error('[eventos:pendentes]', e.message); res.status(500).json({ error: 'Não foi possível carregar.' }); }
});

router.post('/', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const r = await cityEvents.create(prisma, req.body, req.userId);
    if (r.error) return res.status(r.status || 400).json({ error: r.error });
    res.json(r);
  } catch (e) { console.error('[eventos:create]', e.message); res.status(500).json({ error: 'Não foi possível salvar.' }); }
});

router.put('/:id', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const r = await cityEvents.update(prisma, req.params.id, req.body);
    if (r.error) return res.status(r.status || 400).json({ error: r.error });
    res.json(r);
  } catch (e) { console.error('[eventos:update]', e.message); res.status(500).json({ error: 'Não foi possível salvar.' }); }
});

router.delete('/:id', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const ok = await cityEvents.remove(prisma, req.params.id);
    if (!ok) return res.status(404).json({ error: 'Evento não encontrado.' });
    res.json({ ok: true });
  } catch (e) { console.error('[eventos:remove]', e.message); res.status(500).json({ error: 'Não foi possível remover.' }); }
});

module.exports = router;
