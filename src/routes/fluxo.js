// Seção 21 — Fluxo e atendimento pelas câmeras.
//  /api/contador/*  → o contador da loja (token do dispositivo, gerado no admin). Só números, eventos e foto de zona.
//  /api/fluxo/*     → o card da Gestão. Só administrador.
'use strict';

const express = require('express');
const { authMiddleware, prisma } = require('../middleware');
const banco = require('../services/fluxo/banco');

const ADMIN = ['admin', 'superadmin'];

function wrap(nome, fn) {
  return async (req, res) => {
    try { res.json(await fn(req)); } catch (e) {
      if (!e.status) console.error(`[${nome}]`, e.message);
      res.status(e.status || 500).json({ error: e.status ? e.message : 'Erro. Tente de novo.' });
    }
  };
}

async function guardarFotoPadrao(dataUri) {
  const mediaStore = require('../services/mediaStore');
  return mediaStore.guardAndStore(dataUri, {}, { ownerUserId: null });
}

function criarContador({ db = prisma, guardarFoto = guardarFotoPadrao } = {}) {
  const r = express.Router();
  r.use(express.json({ limit: '3mb' }));
  r.use(async (req, res, next) => {
    try {
      const tok = String(req.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
      const disp = await banco.autenticar(db, tok);
      if (!disp) return res.status(401).json({ error: 'Contador não autorizado.' });
      req.disp = disp; res.set('Cache-Control', 'no-store'); next();
    } catch (e) { res.status(500).json({ error: e.message }); }
  });
  r.get('/config', wrap('contador', (req) => banco.configDoContador(db, req.disp)));
  r.post('/calibracao', wrap('contador', (req) => banco.calibrar(db, req.disp, req.body || {})));
  r.post('/eventos', wrap('contador', (req) => banco.receberEventos(db, req.disp, (req.body || {}).eventos, { guardarFoto })));
  return r;
}

function criarAdmin({ db = prisma, auth = authMiddleware } = {}) {
  const r = express.Router();
  r.use(express.json({ limit: '200kb' }));
  r.use(auth);
  r.use(async (req, res, next) => {
    try {
      const u = req.userId ? await db.user.findUnique({ where: { id: req.userId }, select: { name: true, email: true, role: true, active: true } }) : null;
      if (!u || u.active === false || !ADMIN.includes(u.role)) return res.status(403).json({ error: 'Acesso negado: só administrador.' });
      req.actor = u.name || u.email || 'admin'; res.set('Cache-Control', 'no-store'); next();
    } catch (e) { res.status(500).json({ error: e.message }); }
  });
  const hoje = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  const dia = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : hoje());
  r.get('/lojas', wrap('fluxo', () => banco.lojas(db)));
  r.get('/config', wrap('fluxo', () => banco.config(db)));
  r.put('/config', wrap('fluxo', (req) => banco.salvarConfig(db, req.body || {}, req.actor)));
  r.get('/resumo', wrap('fluxo', (req) => banco.resumoDia(db, req.query.lojaId, dia(req.query.dia))));
  r.get('/vendedores', wrap('fluxo', (req) => banco.porVendedor(db, req.query.lojaId, dia(req.query.de), dia(req.query.ate))));
  r.get('/mapa', wrap('fluxo', (req) => banco.mapaHoras(db, req.query.lojaId, req.query.semanas)));
  r.get('/cameras', wrap('fluxo', (req) => banco.cameras(db, req.query.lojaId)));
  r.put('/camera', wrap('fluxo', (req) => banco.salvarCamera(db, req.body || {}, req.actor)));
  r.put('/zona', wrap('fluxo', (req) => banco.salvarZona(db, req.body || {}, req.actor)));
  r.get('/zonas/historico', wrap('fluxo', (req) => banco.historicoZonas(db, req.query.lojaId, req.query.dias)));
  r.post('/contador', wrap('fluxo', (req) => banco.criarDispositivo(db, (req.body || {}).lojaId, (req.body || {}).nome, req.actor)));
  r.delete('/contador/:id', wrap('fluxo', (req) => banco.desativarDispositivo(db, req.params.id)));
  r.get('/conferencias', wrap('fluxo', (req) => banco.conferencias(db, req.query.lojaId)));
  r.post('/conferencia/sortear', wrap('fluxo', (req) => banco.sortearConferencia(db, (req.body || {}).lojaId)));
  r.post('/conferencia/:id', wrap('fluxo', (req) => banco.registrarConferencia(db, req.params.id, (req.body || {}).manual, req.actor)));
  r.get('/indicadores', wrap('fluxo', (req) => banco.indicadores(db, req.query.lojaId, dia(req.query.de), dia(req.query.ate))));
  return r;
}

module.exports = { criarContador, criarAdmin };
