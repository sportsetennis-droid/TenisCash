'use strict';
// /api/admin/criacao — registro das peças de comunicação. Só o dono e administradores (gerente não entra:
// aqui ficam as mensagens do dono). Tela: /criacao.html. Aprovar aqui NÃO publica nada.
const express = require('express');
const { prisma, authMiddleware } = require('../middleware');
const s = require('../services/criacao');
const sharp = require('sharp');

const router = express.Router();
const h = (fn) => async (req, res) => {
  try { res.set('Cache-Control', 'no-store'); res.json(await fn(req)); }
  catch (e) {
    if (!e.status) console.error('[criacao]', e.message);
    res.status(e.status || 500).json({ error: e.status ? e.message : 'Não foi possível concluir. Tente de novo.' });
  }
};
const quem = (req) => ({ id: req.userId, canal: 'painel' });

router.use(authMiddleware, (req, res, next) => (['admin', 'superadmin'].includes(req.userRole) ? next() : res.status(403).json({ error: 'Acesso só para o dono.' })));

router.get('/', h((req) => s.listar(prisma, req.query)));
router.post('/', h((req) => s.criar(prisma, req.body || {}, quem(req))));
router.post('/importar', h((req) => s.importar(prisma, req.body || {}, quem(req))));
router.get('/publicacoes', h((req) => s.publicacoes(prisma, req.query)));
router.get('/documentos', h(() => s.documentos(prisma)));
router.get('/documentos/:chave', h((req) => s.documento(prisma, req.params.chave, req.query.versao)));
router.put('/documentos/:chave', h((req) => s.salvarDocumento(prisma, req.params.chave, req.body || {}, quem(req))));
router.get('/imagens/:id', async (req, res) => {
  try {
    const f = /^[a-f0-9]{24}$/.test(req.params.id) ? await prisma.criacaoImagem.findUnique({ where: { id: req.params.id }, select: { data: true } }) : null;
    if (!f) return res.status(404).json({ error: 'Imagem não encontrada.' });
    let buf = Buffer.from(f.data);
    if (req.query.mini) buf = await sharp(buf).resize({ width: 200 }).jpeg({ quality: 75 }).toBuffer().catch(() => buf); // lista no celular
    res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' });
    return res.end(buf);
  } catch (e) { console.error('[criacao] imagem', e.message); return res.status(500).json({ error: 'Não foi possível abrir a imagem.' }); }
});
router.get('/:id', h((req) => s.ver(prisma, req.params.id)));
router.post('/:id/contexto', h((req) => s.contexto(prisma, req.params.id, req.body || {}, quem(req))));
router.post('/:id/ideia', h((req) => s.ideia(prisma, req.params.id, req.body || {}, quem(req))));
router.post('/:id/texto', h((req) => s.texto(prisma, req.params.id, req.body || {}, quem(req))));
router.post('/:id/entrega', h((req) => s.entregar(prisma, req.params.id, req.body || {}, quem(req))));
router.post('/:id/decisao', h((req) => s.decidir(prisma, req.params.id, req.body || {}, quem(req))));
router.post('/:id/comentario', h((req) => s.comentar(prisma, req.params.id, req.body || {}, quem(req))));
router.post('/:id/publicacao', h((req) => s.publicar(prisma, req.params.id, req.body || {}, quem(req))));
router.post('/:id/imagens', express.raw({ type: 'image/jpeg', limit: s.MAX_IMAGEM }), h((req) => s.imagem(prisma, req.params.id, String(req.query.formato || ''), req.body, quem(req))));
router.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: err.type === 'entity.too.large' ? 'Imagem maior que 4 MB.' : 'Não foi possível ler o envio.' }));

module.exports = router;
