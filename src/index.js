const express = require('express');
const compression = require('compression');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { designIsolationMiddleware } = require('./middleware');
const { publicDomain, canonicalRedirectUrl } = require('./config/publicUrl');
const PUBLIC_DOMAIN = publicDomain();

const authRoutes = require('./routes/auth');
const webauthnRoutes = require('./routes/webauthn');
const faceRoutes = require('./routes/face');
const walletRoutes = require('./routes/wallet');
const transferRoutes = require('./routes/transfer');
const promoRoutes = require('./routes/promo');
const adminRoutes = require('./routes/admin');
const qrRoutes = require('./routes/qr');
const sellerRoutes = require('./routes/seller');
const storesRoutes = require('./routes/stores');
const messagesRoutes = require('./routes/messages');
const sellersRoutes = require('./routes/sellers');
const catalogRoutes = require('./routes/catalog');
const tryonRoutes = require('./routes/tryon');
const aiRoutes = require('./routes/ai');
const adminCatalogRoutes = require('./routes/adminCatalog');
const partnersRoutes = require('./routes/partners');
const creationCampaignsRoutes = require('./routes/creationCampaigns');
const cashbackRedeemRoutes = require('./routes/cashbackRedeem');
const adminAIRoutes = require('./ai/orchestrator/orchestrator.routes');
const lifeRoutes = require('./routes/life');
const labelsRoutes = require('./routes/labels');
const fiscalRoutes = require('./routes/fiscal');
const curationRoutes = require('./routes/curation');
const sellerPortfolioRoutes = require('./routes/sellerPortfolio');
const sellerAgentRoutes = require('./routes/sellerAgent');
const sellerProductionRoutes = require('./routes/sellerProduction');
const sellerScheduleRoutes = require('./routes/sellerSchedule');
const weeklyInterviewRoutes = require('./routes/weeklyInterview');
const xmlImportRoutes = require('./routes/xmlImport');
const recommendationsRoutes = require('./routes/recommendations');
const nuvemshopRoutes = require('./routes/nuvemshop');
const tiktokShopRoutes = require('./routes/tiktokShop');
const shippingRoutes = require('./routes/shipping');
const financialRoutes = require('./routes/financial');
const finRoutes = require('./routes/fin');
const payrollRoutes = require('./routes/payroll');
const suppliersRoutes = require('./routes/suppliers');
const categoriesRoutes = require('./routes/categories');
const campaignsRoutes = require('./routes/campaigns');
const qrOffersRoutes = require('./routes/qrOffers');
const inventoryRoutes = require('./routes/inventory');
const productImagesRoutes = require('./routes/productImages');
const markupRoutes = require('./routes/markup');
const productsRoutes = require('./routes/products');
const aiCurationRoutes = require('./routes/aiCuration');
const anthropicToolsRoutes = require('./routes/anthropicTools');
const orchestratorRoutes = require('./routes/orchestrator');
const activitiesRoutes = require('./routes/activities');
const coachRoutes = require('./routes/coach');
const tournamentsRoutes = require('./routes/tournaments');
const copaRoutes = require('./routes/copa');
const adminClassificationRoutes = require('./routes/adminClassification');
const adminVitrineRoutes = require('./routes/adminVitrine');
const imagensSiteRoutes = require('./routes/imagensSite');
const reelsAgencyRoutes = require('./routes/reelsAgency');
const whatsappRoutes = require('./routes/whatsapp');
const adminWhatsappRoutes = require('./routes/adminWhatsapp');
const adminScheduleRoutes = require('./routes/adminSchedule');
const pvmRoutes = require('./routes/pvm');
const leadsRoutes = require('./routes/leads');
const securityRoutes = require('./routes/security');
const storeRadioRoutes = require('./routes/storeRadio');
const stocktakeRoutes = require('./routes/stocktake');
const classificationRoutes = require('./routes/classification');
const messagesV2Routes = require('./routes/messagesV2');
const marketingRoutes = require('./routes/marketing');
const marketingConfigRoutes = require('./routes/marketingConfig');
const brandProfilesRoutes = require('./routes/brandProfiles');
const priceCheckRoutes = require('./routes/priceCheck');
const professionalsRoutes = require('./routes/professionals');
const liveCommerceRoutes = require('./routes/liveCommerce');
const infoproductsRoutes = require('./routes/infoproducts');
const desapegaRoutes = require('./routes/desapega');
const mfRoutes = require('./routes/mf'); // Meta Fardamentos — sistema proprio (ERP/CRM/estoque/ponto)
const pagbankRoutes = require('./routes/pagbank');
const stoneRoutes = require('./routes/stone');
const catalogEngineRoutes = require('./routes/catalogEngine');
const servicesRoutes = require('./routes/services');
const servicesPackagesRouter = require('./routes/services-packages');
const servicesFinanceRoutes = require('./routes/services-finance');
const servicesStockRouter = require('./routes/services-stock');
const servicesMarketingRoutes = require('./routes/services-marketing');
const servicesClubRouter = require('./routes/services-club');
const brandProfiles = require('./services/brandProfiles');
const { startMessagesCron } = require('./services/messagesCron');
const { startWhatsappHealthCron, getWhatsappHealthState } = require('./services/whatsappHealthCron');
const { startMarketingCron } = require('./services/marketingCron');
const { startDailyAgentsCron } = require('./services/dailyAgentsCron');
const { startCatalogEngineCron } = require('./services/catalogEngineCron');
const { startNuvemshopStockCron } = require('./services/nuvemshopStockCron');
const { startServicesCron } = require('./services/servicesCron');
const { startEquipeReportsCron } = require('./services/equipeReports');
const { startSellerProductionCron } = require('./services/sellerProductionCron');
const { startQROffersCron } = require('./services/qrOffersCron');
const { startImageRepairCron } = require('./services/imageRepairCron');

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 3000;
require('./services/observability').install(app); // log JSON com x-request-id (pino) + Sentry só com SENTRY_DSN

// Compressão gzip — reduz payload da listagem de produtos em ~70%
// Threshold 1KB pra não desperdiçar CPU em respostas pequenas
app.use(compression({ threshold: 1024 }));

// Segurança — referrer policy ajustada pra CDNs externos (moovin/vtex/simplo7
// bloqueiam hotlink quando Referer está vazio). 'strict-origin-when-cross-origin'
// envia só o origin pra HTTPS, o suficiente pros CDNs liberarem a imagem.
app.use(helmet({
  contentSecurityPolicy: false,
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
app.use(cors({ origin: process.env.FRONTEND_URL || '*' }));

// Redirect canônico pro domínio principal (OPT-IN via env CANONICAL_HOST).
// Desligado por padrão: sem a env, nada muda. Quando o dono setar
// CANONICAL_HOST=clubsportsetennis.com.br, os hosts antigos (teniscash + www)
// fazem 301 pro novo — SÓ páginas GET/HEAD; /api, /webhooks, /oauth e
// /.well-known ficam de fora (não quebra OAuth/webhook/integração).
const CANONICAL_HOST = String(process.env.CANONICAL_HOST || '').trim().toLowerCase();
if (CANONICAL_HOST) {
  app.use((req, res, next) => {
    try {
      const dest = canonicalRedirectUrl({
        host: req.hostname,
        method: req.method,
        path: req.path,
        originalUrl: req.originalUrl,
        canonicalHost: CANONICAL_HOST,
      });
      return dest ? res.redirect(301, dest) : next();
    } catch (_) { return next(); }
  });
}
// fotos da loja (até 5 fotos em base64): parser próprio com limite maior, antes do global (que pula corpo já lido)
app.use('/api/contador', require('./routes/fluxo').criarContador()); // seção 21: contador da loja (token do dispositivo); antes do JSON global por causa da foto de zona
app.use('/api/fotos-loja', express.json({ limit: '8mb' }));
app.use('/api/pedido-compra/catalogos', express.json({ limit: '16mb' })); // catálogo do fornecedor com fotos
app.use('/api/meustenis', express.json({ limit: '12mb' }));
app.use('/api/fin/extrato', express.json({ limit: '15mb' })); // extrato Stone (CSV de um ano inteiro passa de 1 MB) // Meus Tênis: foto do celular já vem reduzida no navegador
app.use(express.json({
  // 1.5mb pra acomodar foto/audio em base64 do /api/messages-v2
  limit: '1.5mb',
  verify: (req, _res, buf) => {
    if (req.originalUrl && (req.originalUrl.startsWith('/api/whatsapp/webhook') || req.originalUrl.startsWith('/api/instagram/webhook'))) {
      req.rawBody = buf;
    }
  },
}));

function isCameraAssetPath(pathname) {
  return /^\/(?:api\/)?live\/camera\//.test(pathname || '')
    || /^\/(?:api\/)?admin\/security\/camera-live\//.test(pathname || '');
}

// HLS precisa de um limite separado: uma pagina com varias cameras faz muitas
// requisicoes curtas e nao pode consumir o limite das rotas de cadastro.
const cameraLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 12000,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => !isCameraAssetPath(req.path),
  message: { error: 'Muitas requisicoes de video. Aguarde alguns minutos.' },
});
app.use('/api/', cameraLimiter);

// Rate limiting global — generoso pra não travar admin trabalhando em massa,
// mas o suficiente pra bloquear scripts maliciosos.
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 min
  max: 3000, // ~3 req/seg sustentado por 15 min
  standardHeaders: true,
  legacyHeaders: false,
  // Pula rotas administrativas internas com auth (já protegidas via authMiddleware+adminMiddleware)
  // HLS de cameras gera muitas requisicoes curtas por minuto. Ele possui
  // controles proprios e nao pode consumir o limite das rotas de cadastro,
  // login e WhatsApp do mesmo endereco IP.
  skip: (req) => {
    const path = req.path || '';
    return (
      /^\/(?:api\/)?admin\//.test(path)
      || /^\/(?:api\/)?radio\//.test(path)
      || /^\/(?:api\/)?labels\//.test(path)
      || /^\/(?:api\/)?auth\/agent-camera-live(?:\/|$)/.test(path)
      || isCameraAssetPath(path)
    );
  },
  message: { error: 'Muitas requisições. Tente novamente em alguns minutos.' }
});
app.use('/api/', limiter);

// Rate limiting mais restrito SÓ para login (anti força-bruta)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  // Isenta os endpoints de AGENTE (token-auth, NAO login) — senao os heartbeats dos
  // Supervisores (a cada 45s, varias maquinas) + o instalador estouram 20/15min e travam o rollout.
  skip: (req) => /\/agent-(update|control|capture|camera-segment|camera-live)(\/|$|\?)/.test(req.originalUrl || req.url || ''),
  message: { error: 'Muitas tentativas de login. Aguarde 15 minutos.' }
});
app.use('/api/auth/', authLimiter);

// Enforce the current product-only role before legacy routers with independent
// JWT validation. Anonymous/public traffic and service webhook keys keep their
// original authentication flow.
app.use('/api', designIsolationMiddleware);
// Telefone ou CPF bloqueado pelo dono não entra, não se cadastra e não recebe código.
app.use(['/api/auth', '/api/tournaments', '/api/rh'], require('./services/acessoBloqueado').guard(require('./middleware').prisma));

// Rotas
// TEMPORÁRIO (remover após uso): re-pull foto 2026 COM COR, fora de /api/admin. Guard por ?g=.
app.post('/api/_px2026col', aiCurationRoutes.pull2026ColHandler);
app.post('/api/_catengine', catalogEngineRoutes.catEngineRunHandler); // motor de catálogo (teste/cron guardado)
// Leitura da pauta do loop (/loop.html). Liga Aberta F0: exige login de ADMIN
// (o ?g= fixo vivia no próprio loop.html, ou seja, era público).
app.get('/api/_loopview', ...require('./routes/loopView').loopViewChain);
// TEMPORÁRIO (remover após uso): QR pra conectar um número de loja sem login (pedido do dono 15/11).
// Guarda = sha256 do segredo (fora do repositório). Só canais do mapa (config/canais.js).
app.get('/api/_waqr', async (req, res) => {
  const h = require('crypto').createHash('sha256').update(String(req.query.g || '')).digest('hex');
  if (h !== '99d1f448f5617fa3942e49088439d1f55a54b85faad02795e182e4535837e9e5') return res.status(403).json({ error: 'forbidden' });
  res.set('Cache-Control', 'no-store');
  const inst = String(req.query.i || '');
  const { canalByInstance } = require('./config/canais');
  const canal = canalByInstance(inst);
  if (!canal) return res.status(404).json({ error: 'canal desconhecido' });
  if (req.query.json) {
    try { return res.json(await require('./services/comms').connectCanal(inst)); } catch (e) { return res.status(500).json({ error: e.message }); }
  }
  const esc = (x) => String(x || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  res.type('html').send(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Conectar ${esc(canal.label)}</title>
<style>body{margin:0;background:#f4f5f7;font:16px system-ui,sans-serif;color:#18212d;text-align:center}main{max-width:520px;margin:24px auto;background:#fff;border-radius:18px;padding:22px;border:1px solid #e1e5ea}h1{font-size:22px;margin:0 0 6px}img{width:min(100%,380px);image-rendering:pixelated;margin:14px auto;display:block}.ok{color:#176437;font-size:22px;font-weight:800}.st{font-weight:650}ol{text-align:left;line-height:1.7}</style></head>
<body><main><h1>${esc(canal.label)}</h1><p>WhatsApp ${esc(canal.whatsapp || '')}</p><p id="st" class="st">Gerando QR…</p><img id="qr" alt="QR" hidden><p id="code"></p>
<ol><li>No celular da loja abra o <b>WhatsApp</b>.</li><li>Toque em <b>⋮ / Configurações → Aparelhos conectados → Conectar um aparelho</b>.</li><li>Aponte a câmera pra este QR.</li></ol><p style="font-size:13px;color:#5d6776">O QR troca sozinho a cada 20 segundos.</p></main>
<script>const u=location.pathname+location.search+'&json=1';let done=false;async function t(){if(done)return;try{const r=await fetch(u,{cache:'no-store'});const d=await r.json();if(d.state==='open'){done=true;document.getElementById('qr').hidden=true;document.getElementById('code').textContent='';document.getElementById('st').innerHTML='<span class=ok>✅ Conectado!</span>';return;}if(d.qr){const q=document.getElementById('qr');q.src=d.qr.startsWith('data:')?d.qr:'data:image/png;base64,'+d.qr;q.hidden=false;document.getElementById('st').textContent='Aguardando leitura…';}else document.getElementById('st').textContent=d.error||'Sem QR ainda, tentando…';document.getElementById('code').textContent=d.pairingCode?'Código: '+d.pairingCode:'';}catch(e){document.getElementById('st').textContent='Erro: '+e.message;}setTimeout(t,20000);}t();</script></body></html>`);
});
// TEMPORÁRIO (remover após uso): diagnóstico "por que o cupom não sai" — READ-ONLY,
// roda NO SERVIDOR (tem banco + enxerga os agentes das lojas). O dono abre no navegador.
// Liga Aberta F0: guarda = sha256 de segredos NOVOS e fortes (texto fora do git, em
// C:/Users/dougl/.teniscash/route-guards.env). Rotação: env ROUTE_GUARD_* no Railway.
const _guardHash = require('./services/secretGuard').matchesSecretHash;
const _FISCALDIAG_SHA256 = '28eb28fc7d72bb8bcae5805d8d7d4e173e082c6ca50bcc0b79b77842de3436df';
const _REINADO_SHA256 = '6cd67e29c025dcee59ff06ae4966bc5b601e13d212bb60a8d46ffc7268b7600f';
// TEMPORÁRIO (remover após uso — ordem do dono 2026-12-05): leitura da folha do mês
// (prévia por funcionário) pra montar o pagamento. SÓ LEITURA; sem CPF nem dado bancário.
// Guarda no cabeçalho x-guard (não vai pra URL/log).
const _FOLHAVIEW_SHA256 = 'dc53c63ae135f51fe3e77790b11b6eba5c316cd30cecae80ccc507acd00c2721';
app.get('/api/_folhaview', async (req, res) => {
  if (!_guardHash(req.get('x-guard'), _FOLHAVIEW_SHA256, 'ROUTE_GUARD_FOLHAVIEW')) return res.status(403).json({ error: 'forbidden' });
  res.set('Cache-Control', 'no-store');
  try {
    const { prisma } = require('./middleware');
    const svc = require('./services/payroll/service');
    const competence = /^\d{4}-\d{2}$/.test(String(req.query.competence || '')) ? String(req.query.competence) : null;
    if (!competence) return res.status(400).json({ error: 'competence=AAAA-MM' });
    const profiles = await prisma.payrollEmployeeProfile.findMany();
    const users = await prisma.user.findMany({
      where: { OR: [{ active: true, role: { in: ['seller', 'manager'] } }, { id: { in: profiles.map((p) => p.userId) } }] },
      select: { id: true, name: true, role: true, active: true, storeId: true }, orderBy: { name: 'asc' } });
    const stores = await prisma.store.findMany({ select: { id: true, code: true, name: true } });
    const storeMap = new Map(stores.map((s) => [s.id, s]));
    const profMap = new Map(profiles.map((p) => [p.userId, p]));
    const slips = await prisma.payslip.findMany({ where: { competence, userId: { in: users.map((u) => u.id) } }, orderBy: { version: 'desc' },
      select: { id: true, userId: true, kind: true, version: true, status: true, paidAt: true, result: true } });
    const rows = [];
    for (const u of users) {
      if (req.query.userId && u.id !== req.query.userId) continue;
      const prof = profMap.get(u.id);
      const store = storeMap.get(prof?.storeId || u.storeId);
      const row = { userId: u.id, name: u.name, role: u.role, active: u.active, store: store ? store.code + ' ' + store.name : null,
        hasProfile: !!prof, contractType: prof?.contractType || null, admissionDate: prof?.admissionDate || null,
        payslips: slips.filter((s) => s.userId === u.id).map((s) => ({ id: s.id, kind: s.kind, version: s.version, status: s.status, paidAt: s.paidAt, totals: s.result?.totals || null })) };
      try {
        const { result } = await svc.preview(prisma, u.id, competence, {});
        row.preview = { provisional: !!result.provisional, blocking: result.blocking || 0, totals: result.totals || null,
          items: (result.items || []).map((i) => ({ code: i.code, label: i.label, kind: i.kind, cents: i.cents })),
          pendencies: result.pendencies || [], salesCents: result.commission?.confirmed?.totalCents || 0,
          timeTotals: result.time?.totals || null };
        // detalhe dia a dia (só com userId): batidas e horas de cada dia
        if (req.query.userId && req.query.detail === '1') { row.days = result.time?.days || []; row.dailyExpectedMinutes = result.time?.dailyExpectedMinutes ?? null; row.weeks = result.time?.weeks || []; }
      } catch (e) { row.previewError = e.message; }
      rows.push(row);
    }
    res.json({ competence, generatedAt: new Date().toISOString(), rows });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/_fiscaldiag', async (req, res) => {
  if (!_guardHash(req.query.g, _FISCALDIAG_SHA256, 'ROUTE_GUARD_FISCALDIAG')) return res.status(403).json({ error: 'forbidden' });
  try {
    const { prisma } = require('./middleware');
    const { buildFiscalDiagnoseReport } = require('./services/fiscalDiagnose');
    const report = await buildFiscalDiagnoseReport(prisma);
    res.set('Content-Type', 'text/plain; charset=utf-8').send(report);
  } catch (e) {
    res.status(500).set('Content-Type', 'text/plain; charset=utf-8').send('ERRO: ' + e.message);
  }
});
// TEMPORÁRIO (remover após uso): sonda da Stone — cria pedido de R$ 1,00 pra um número
// de série, devolve a resposta da Stone e FECHA o pedido como cancelado. Não cobra nada.
app.post('/api/_stoneprobe', async (req, res) => {
  if (!_guardHash(req.query.g, _FISCALDIAG_SHA256, 'ROUTE_GUARD_FISCALDIAG')) return res.status(403).json({ error: 'forbidden' });
  const out = { serial: String(req.query.serial || '') };
  try {
    const { prisma } = require('./middleware');
    const stonePosSvc = require('./services/stonePos');
    const stoneSvc = require('./services/stoneConnect');
    const store = await prisma.store.findFirst({ where: { code: 'LOJA01' }, select: { id: true, code: true } });
    const cfg = await stonePosSvc.loadConfig(store && store.id);
    if (!cfg || !cfg.secretKey) return res.status(400).json({ error: 'LOJA01 sem chave' });
    let orderId = null;
    try {
      const created = await stoneSvc.createPosOrder(cfg, { amountCents: 100, saleId: 'SONDA' + Date.now(), type: 'debit', deviceSerial: out.serial, customerName: 'Sonda TenisCash' });
      orderId = created.orderId;
      out.created = { orderId, status: created.raw.status, closed: created.raw.closed, poi: created.raw.poi_payment_settings || null };
    } catch (e) { out.createError = { status: e.status || null, message: e.message }; }
    if (orderId) {
      try { const c = await stoneSvc.closeOrder(cfg, orderId, 'canceled'); out.closed = { status: c && c.status, closed: c && c.closed }; }
      catch (e) { out.closeError = { status: e.status || null, message: e.message }; }
    }
    res.json(out);
  } catch (e) { res.status(500).json({ ...out, error: e.message }); }
});
// TEMPORÁRIO (remover junto com /api/_fiscaldiag): manda TODOS os agentes
// fiscais se auto-atualizarem AGORA (POST /selfupdate com o token do banco).
// Usado pra subir o agente v2.4-certinfo sem ninguém ir nas lojas.
app.post('/api/_agentpush', async (req, res) => {
  if (!_guardHash(req.query.g, _FISCALDIAG_SHA256, 'ROUTE_GUARD_FISCALDIAG')) return res.status(403).json({ error: 'forbidden' });
  try {
    const { prisma } = require('./middleware');
    const stores = await prisma.store.findMany({
      where: { fiscalAgentUrl: { not: null }, fiscalAgentToken: { not: null } },
      select: { code: true, fiscalAgentUrl: true, fiscalAgentToken: true },
      orderBy: { code: 'asc' },
    });
    const results = {};
    await Promise.all(stores.map(async (s) => {
      try {
        const r = await fetch(s.fiscalAgentUrl.replace(/\/$/, '') + '/selfupdate', {
          method: 'POST',
          headers: { 'X-Agent-Token': s.fiscalAgentToken, 'Content-Type': 'application/json' },
          body: JSON.stringify({ force: req.query.force === '1' }),
          signal: AbortSignal.timeout(45000),
        });
        results[s.code] = await r.json();
      } catch (e) { results[s.code] = { ok: false, error: e.message }; }
    }));
    res.json({ ok: true, results });
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});
// TEMPORÁRIO (remover após uso): roda o cérebro do loop de marketing em prod + retorna resumo. Guard ?g=.
app.post('/api/_loopbrain', async (req, res) => {
  if (!_guardHash(req.query.g, _REINADO_SHA256, 'ROUTE_GUARD_REINADO')) return res.status(403).json({ error: 'forbidden' });
  try {
    const loop = require('./services/marketingLoop');
    const slate = await loop.runBrain({ ctx: req.query.ctx || undefined });
    res.json({ ok: true, total: slate.total, brain: slate.brain, errors: slate.errors, sample: (slate.itens || []).slice(0, 2).map((i) => ({ conta: i.conta, produto: i.produto || i.tipo, gancho: i.gancho, voz: i.voz, horario: i.horario })) });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});
// TEMPORÁRIO (remover após uso): gera 1 foto editorial premium server-side (Railway tem FAL_KEY). Guard ?g=.
app.post('/api/_falgen', async (req, res) => {
  if (!_guardHash(req.query.g, _REINADO_SHA256, 'ROUTE_GUARD_REINADO')) return res.status(403).json({ error: 'forbidden' });
  const keys = { falKey: !!process.env.FAL_KEY, openaiKey: !!process.env.OPENAI_API_KEY };
  try {
    const { prisma } = require('./middleware');
    const eng = String(req.query.engine || 'composite');
    const svc = eng === 'openai' ? require('./services/openaiImage') : eng === 'fal' ? require('./services/falAi') : require('./services/compositeImage');
    const product = req.query.pid ? await prisma.product.findUnique({ where: { id: String(req.query.pid) } }) : null;
    if (req.query.concept === '1') {
      // MODO CONCEITO/ESTADO: cena com PESSOA usando o produto (Flux text-to-image puro, sem compositar)
      const people = { mode: 'specific', gender: req.query.gender || 'any', age: req.query.age || 'young', ethnicity: req.query.eth || 'mixed' };
      const ci = require('./services/compositeImage');
      const r = await ci.generateEditorialPhoto({
        productName: (product && product.name) || req.query.pn || 'lifestyle sneakers',
        brand: (product && product.brand) || '',
        aspectRatio: req.query.ar || '9:16',
        sceneHint: req.query.scene || '',
        people,
      });
      return res.json({ ok: true, mode: 'concept', outputUrl: r.outputUrl, ...keys });
    }
    if (req.query.op === 'music') {
      // TRILHA: gera musica instrumental (fal stable-audio) por mood. Nao precisa de produto.
      const fal = require('./services/falAi');
      const r = await fal.generateMusic({ prompt: req.query.prompt || 'cinematic instrumental', seconds: parseInt(req.query.sec || '12', 10) });
      return res.json({ ok: true, op: 'music', outputUrl: r.outputUrl, ...keys });
    }
    if (req.query.op === 'tts') {
      // VOZ DA MARCA (ElevenLabs via fal). Le o roteiro REAL. Nao precisa de produto.
      const fal = require('./services/falAi');
      const text = req.query.text || (req.body && req.body.text);
      if (!text) return res.status(400).json({ error: 'falta text', ...keys });
      const r = await fal.generateVoice({
        text,
        voice: req.query.voice || 'Rachel',
        languageCode: req.query.lang || 'pt',
        speed: parseFloat(req.query.speed || '0.95'),
        stability: req.query.stab ? parseFloat(req.query.stab) : 0.45,
        style: req.query.style ? parseFloat(req.query.style) : 0.3,
      });
      return res.json({ ok: true, op: 'tts', voice: r.voice, outputUrl: r.outputUrl, costUsd: r.costUsd, ...keys });
    }
    if (req.query.op === 'cena') {
      // CENA LIVRE text-to-image (gpt-image-1). Nao precisa de produto. Devolve b64 direto
      // (sem fal storage no caminho — fal retornou 403 em 2026-07-05).
      const fp = String(req.query.fp || '');
      if (!fp) return res.status(400).json({ error: 'falta fp', ...keys });
      const rr = await fetch('https://api.openai.com/v1/images/generations', {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'gpt-image-1', prompt: fp, size: '1024x1536', quality: String(req.query.q || 'medium') }),
      });
      const jj = await rr.json();
      if (!rr.ok) return res.json({ ok: false, error: String((jj.error && jj.error.message) || 'openai error').slice(0, 200), ...keys });
      return res.json({ ok: true, op: 'cena', b64: (jj.data && jj.data[0] && jj.data[0].b64_json) || null, ...keys });
    }
    if (req.query.op === 'video') {
      // VIDEO image-to-video. Nao precisa de produto: aceita imgUrl direto.
      // model=veo -> Google Veo 3.1 com AUDIO NATIVO (fp = prompt). senao Hailuo (produto em movimento).
      const fal = require('./services/falAi');
      // POLL por rid NAO precisa de imagem (so consulta a fila). Fica no topo.
      if (req.query.model === 'veo' && req.query.rid) {
        const p = await fal.pollVeoVideo({ requestId: req.query.rid });
        return res.json({ ok: true, op: 'video', model: 'veo', status: p.status, outputUrl: p.outputUrl || null, ...keys });
      }
      const imageUrl = req.query.imgUrl || (product && product.imageUrl);
      if (!imageUrl) return res.status(400).json({ error: 'falta imgUrl', ...keys });
      if (req.query.model === 'veo') {
        // FILA (evita 524 do Cloudflare): submit devolve requestId; depois poll com &rid=.
        const r = await fal.submitVeoVideo({
          imageUrl,
          prompt: req.query.fp || 'cinematic vertical shot, natural realistic motion, premium sports brand commercial, native ambient audio',
          duration: (req.query.sec || '8') + 's',
          aspectRatio: req.query.ar || '9:16',
          resolution: req.query.res || '1080p',
        });
        return res.json({ ok: true, op: 'video', model: r.model, requestId: r.requestId, costUsd: r.costUsd, ...keys });
      }
      const r = await fal.generateReelVideo({ imageUrl, productName: String((product && product.name) || req.query.name || 'produto').slice(0, 60), duration: parseInt(req.query.sec || '6', 10) });
      return res.json({ ok: true, op: 'video', model: r.model, outputUrl: r.outputUrl, costUsd: r.costUsd, ...keys });
    }
    if (req.query.op === 'gbglist') {
      // Lista modelos Gemini com geração de imagem disponíveis pra GOOGLE_API_KEY.
      const rr = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${process.env.GOOGLE_API_KEY}`);
      const jj = await rr.json();
      const names = ((jj && jj.models) || []).map(m => m.name).filter(n => /image|imagen/i.test(n));
      return res.json({ ok: rr.ok, models: names, error: jj.error && jj.error.message, ...keys });
    }
    if (req.query.op === 'gbg') {
      // FUNDO LIVRE via Gemini (GOOGLE_API_KEY). fp no body. ar = 4:5 | 9:16 | 3:4 ... gm = modelo.
      const fp = String((req.body && req.body.fp) || req.query.fp || '');
      if (!fp) return res.status(400).json({ error: 'falta fp', ...keys });
      const gm = String(req.query.gm || 'gemini-2.5-flash-image');
      const rr = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(gm)}:generateContent?key=${process.env.GOOGLE_API_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: fp }] }],
          generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: String(req.query.ar || '4:5') } },
        }),
      });
      const jj = await rr.json();
      const parts = (jj && jj.candidates && jj.candidates[0] && jj.candidates[0].content && jj.candidates[0].content.parts) || [];
      const imgPart = parts.find(p => p.inlineData || p.inline_data);
      const data = imgPart && (imgPart.inlineData || imgPart.inline_data);
      if (!data) return res.json({ ok: false, model: gm, error: String((jj.error && jj.error.message) || (jj.candidates && jj.candidates[0] && jj.candidates[0].finishReason) || 'sem imagem').slice(0, 300), ...keys });
      return res.json({ ok: true, op: 'gbg', model: gm, mime: data.mimeType || data.mime_type, b64: data.data, ...keys });
    }
    if (req.query.op === 'bg') {
      // FUNDO LIVRE text-to-image via fal (campanha sem produto/pessoa). fp = prompt (query ou body).
      // model=nano -> fal-ai/nano-banana (aceita 4:5); padrao flux-pro v1.1 ultra (3:4 / 9:16, alta resolucao).
      const fp = String(req.query.fp || (req.body && req.body.fp) || '');
      if (!fp) return res.status(400).json({ error: 'falta fp', ...keys });
      const { fal } = await import('@fal-ai/client');
      fal.config({ credentials: process.env.FAL_KEY });
      const nano = req.query.model === 'nano';
      const model = nano ? 'fal-ai/nano-banana' : 'fal-ai/flux-pro/v1.1-ultra';
      const input = nano
        ? { prompt: fp, num_images: 1, output_format: 'png', aspect_ratio: String(req.query.ar || '4:5') }
        : { prompt: fp, num_images: 1, output_format: 'png', aspect_ratio: String(req.query.ar || '3:4'), raw: req.query.raw === '1', safety_tolerance: '2' };
      const r = await fal.subscribe(model, { input, logs: false });
      const img = r && r.data && r.data.images && r.data.images[0];
      return res.json({ ok: !!img, op: 'bg', model, outputUrl: img ? img.url : null, ...keys });
    }
    if (!product) return res.status(404).json({ error: 'produto nao encontrado', ...keys });
    if (req.query.op === 'worn') {
      // EDITOR FIEL (nano-banana/Gemini): PESSOA usando o produto REAL — fiel + tamanho certo
      const fal = require('./services/falAi');
      const r = await fal.generateWornScene({ product, fullPrompt: req.query.fp || '', scene: req.query.scene || '', aspectRatio: req.query.ar || '9:16' });
      return res.json({ ok: true, op: 'worn', model: r.model, outputUrl: r.outputUrl, ...keys });
    }
    if (req.query.op === 'studio') {
      // ESTUDIO DE LUXO (nano-banana): re-fotografa o produto REAL numa cena nivel Gucci/LV
      const fal = require('./services/falAi');
      const setup = req.query.scene ? String(req.query.scene)
        : 'an elegant refined three-quarter angle on a SEAMLESS studio backdrop with a soft warm grey-to-bone gradient (no horizon line), soft directional studio light from upper left, a gentle realistic contact shadow and a subtle soft reflection on a smooth matte surface';
      const prompt = req.query.fp ? String(req.query.fp)
        : ('Luxury fashion house product photography of THESE EXACT sneakers shown in the reference image, in the style of a Gucci or Louis Vuitton e-commerce campaign. SETUP: '
        + setup + '. Minimal high-end still life, lots of empty negative space, soft premium lighting. '
        + 'CRITICAL: keep the sneakers ABSOLUTELY IDENTICAL to the reference — same model, colors, materials, logo, stitching and proportions — at correct realistic scale. Photorealistic, premium, no text, no extra objects, no people.');
      const r = await fal.generateWornScene({ product, fullPrompt: prompt, aspectRatio: req.query.ar || '4:5' });
      return res.json({ ok: true, op: 'studio', model: r.model, outputUrl: r.outputUrl, ...keys });
    }
    if (req.query.op === 'removebg') {
      const fal = require('./services/falAi');
      const rb = await fal.removeBackground({ imageUrl: product.imageUrl });
      return res.json({ ok: true, op: 'removebg', outputUrl: rb.outputUrl, ...keys });
    }
    const r = await svc.generateEditorialPhoto({ product, aspectRatio: req.query.ar || '4:5', sceneHint: req.query.scene || '', quality: 'medium' });
    return res.json({ ok: true, engine: eng, outputUrl: r.outputUrl, ...keys });
  } catch (e) {
    return res.json({ ok: false, error: String(e.message).slice(0, 200), ...keys });
  }
});
app.use('/api/auth', authRoutes);
app.use('/api/webauthn', webauthnRoutes);
app.use('/api/face', faceRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/transfer', transferRoutes);
app.use('/api/promos', promoRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/qr', qrRoutes);
app.use('/api/seller', sellerRoutes);
app.use('/api/meta-dia', require('./routes/metaDia')); // Meta do dia no grupo + story da loja (dono 18/12/2026)
app.use('/api/roleta', require('./routes/roleta')); // Roleta do dia: uma para todas as lojas (dono 17/12/2026)
app.use('/api/premissa', require('./routes/premissa')); // Premissa da empresa bilionária (seção 13): só o dono
app.use('/api/gestao', require('./routes/gestao')); // Gestão (seção 15): Avaliação de ponto; só administrador
app.use('/api/eixo', require('./routes/eixo')); // Eixo do Esporte (seção 18): classificação (admin), nível de movimento e sinal de desistência (loja)
app.use('/api/roteiro', require('./routes/roteiro')); // Roteiro de vídeo do produto (seção 19): admin escolhe o produto, o sistema pesquisa e escreve
app.use('/api/fluxo', require('./routes/fluxo').criarAdmin()); // Fluxo e atendimento pelas câmeras (seção 21): só administrador
app.use('/api/avaliacao', require('./routes/avaliacao')); // Avaliação do vendedor (seção 22): admin vê todos; vendedor só os dele
app.use('/api/escola', require('./routes/escola')); // Escola: questionário invertido do vendedor
app.use('/api/crediario', require('./routes/crediario')); // Cartão Digital Sports & Tennis (crediário interno)
app.use('/api/stores', storesRoutes);
app.use('/api/messages', messagesRoutes);
app.use('/api/sellers', sellersRoutes);
app.use('/api/catalog', catalogRoutes);
app.use('/api/tryon', tryonRoutes);

// POST /api/locate — LocateAnything: detecta qualquer objeto em imagem por texto.
// Body: { imageUrl?, imageBase64?, query, many?: string[] }
// Retorna: { bbox, found } ou { results: {[query]: bbox} } se many
app.post('/api/locate', async (req, res) => {
  try {
    const la = require('./services/locateAnything');
    const { imageUrl, imageBase64, query, many } = req.body || {};
    const src = imageBase64 || imageUrl;
    if (!src) return res.status(400).json({ error: 'imageUrl ou imageBase64 obrigatório' });
    if (Array.isArray(many) && many.length) {
      const results = await la.locateMany(src, many);
      return res.json({ results });
    }
    if (!query) return res.status(400).json({ error: 'query obrigatório' });
    const bbox = await la.locate(src, query);
    res.json({ bbox, found: !!bbox });
  } catch (err) { res.status(500).json({ error: err.message }); }
});
app.use('/api/ai', aiRoutes);
app.use('/api/admin/catalog', adminCatalogRoutes);
app.use('/api/admin/whatsapp', adminWhatsappRoutes);
app.use('/api/admin/comms', require('./routes/adminComms')); // central de comunicação (3 empresas)
app.use('/api/admin/criacao', require('./routes/criacao'));
app.use('/api/si', require('./routes/si')); // Super Inteligência S&T: treino diário, prova, reserva, resultado digital e físico, evolução (dono 28/12/2026)
app.use('/api/narrativa', require('./routes/narrativa')); // frases da marca (leitura pública, edição só do dono) — docs/narrativa-da-marca.md // registro das peças: contexto do dono → ideia → texto → decisão → post
app.use('/api/admin/schedule', adminScheduleRoutes);
app.use('/api/admin/pvm', pvmRoutes);
app.use('/api/admin/leads', leadsRoutes);
app.use('/api/admin/ai', adminAIRoutes);
app.use('/api/life', lifeRoutes);
app.use('/api/admin/labels', labelsRoutes);
// Etiquetas no balcão: MESMO router, mas FORA de /api/admin (que bloqueia não-admin).
// Aqui vendedores (seller) e contas de loja (store) acessam — o gate labelAccess
// dentro do router faz o controle. Usado pela página /etiquetas do portal das lojas.
app.use('/api/labels', labelsRoutes);
app.use('/api/admin/fiscal', fiscalRoutes);
app.use('/api/admin/curation', curationRoutes);
app.use('/api/seller/portfolio', sellerPortfolioRoutes);
app.use('/api/seller/agent', sellerAgentRoutes);
app.use('/api/seller/production', sellerProductionRoutes);
app.use('/api/seller/schedule', sellerScheduleRoutes);
app.use('/api/print-jobs', require('./routes/printJobs'));
// Escala informada pelo vendedor (link pessoal do WhatsApp ou login do app) — dono 18/11/2026.
app.use('/api/minha-escala', require('./routes/selfSchedule'));
// Agenda Escala 5x2 (dono 14/12/2026): vendedor escolhe os dias da semana, a empresa confirma.
app.use('/api/escala-5x2', require('./routes/escala5x2'));
app.use('/api/escala', require('./routes/escala')); // escala publicada + troca entre colaboradores (dono 18/12/2026)
// RH completo (dono 18/11/2026): recrutamento + vagas públicas, férias CLT, documentos, admissão/desligamento, avaliação.
app.use('/api/rh', require('./routes/rh'));
try { require('node-cron').schedule('40 3 * * *', () => require('./services/rh').purgeOldCandidates(require('./middleware').prisma).catch(() => {}), { timezone: 'America/Fortaleza' }); } catch (_) {}
// A página de vagas é exibida dentro de sportsetennis.com.br/vagas (página da Nuvemshop com iframe),
// então só ela libera ser incorporada pela loja. O resto do sistema continua bloqueado.
// Painel do RH em endereço curto (dono 2026-12-05: clubsportsetennis.com.br/rh).
app.get(['/rh', '/rh/'], (req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.sendFile(require('path').join(__dirname, '..', 'public', 'rh.html'), { cacheControl: false });
});
// Prévia da nova página inicial da loja online (só leitura, não altera a Nuvemshop) — dono 29/12/2026
app.use('/previa-site', require('./routes/previaSite'));
app.get(['/vagas', '/trabalhe-conosco'], (req, res) => {
  res.removeHeader('X-Frame-Options');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'self' https://sportsetennis.com.br https://www.sportsetennis.com.br");
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.sendFile(require('path').join(__dirname, '..', 'public', 'vagas.html'), { cacheControl: false });
});
app.use('/api/seller/interview', weeklyInterviewRoutes);
app.use('/api/admin/xml', xmlImportRoutes);
app.use('/api/admin/recommendations', recommendationsRoutes);
app.use('/api/admin/financial', financialRoutes);
app.use('/api/fin', finRoutes); // financeiro do varejo (plano de contas, contas, auditoria)
app.use('/api/payroll', payrollRoutes); // contracheque digital (prévia, fechamento, PDF, auditoria)
// Verificação pública do contracheque (QR do PDF): confirma autenticidade sem expor valores.
app.get('/contracheque/verificar/:code', async (req, res) => {
  try {
    const { prisma } = require('./middleware');
    await payrollRoutes.ensureSchema();
    const code = String(req.params.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
    const p = code ? await prisma.payslip.findUnique({ where: { verifyCode: code }, select: { id: true, competence: true, version: true, status: true, closedAt: true, userId: true, issuerId: true } }) : null;
    const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    let body;
    if (!p) body = '<h1>Documento não encontrado</h1><p>Este código não corresponde a nenhum contracheque emitido.</p>';
    else {
      const [user, issuer, file] = await Promise.all([
        prisma.user.findUnique({ where: { id: p.userId }, select: { name: true } }),
        p.issuerId ? prisma.fiscalIssuer.findUnique({ where: { id: p.issuerId }, select: { companyName: true, cnpj: true } }) : null,
        prisma.payslipFile.findUnique({ where: { payslipId: p.id }, select: { sha256: true } }),
      ]);
      const initials = String(user?.name || '').split(' ').filter(Boolean).map((w) => w[0].toUpperCase() + '.').join(' ');
      const valid = ['FECHADO', 'PAGO'].includes(p.status);
      body = `<h1>${valid ? 'Contracheque autêntico' : 'Versão substituída'}</h1>
        <p><b>Empresa:</b> ${esc(issuer?.companyName || '—')} ${issuer?.cnpj ? '· CNPJ ' + esc(issuer.cnpj) : ''}</p>
        <p><b>Funcionário:</b> ${esc(initials)}</p><p><b>Competência:</b> ${esc(p.competence.split('-').reverse().join('/'))} · versão ${p.version}</p>
        <p><b>Situação:</b> ${esc(p.status)}${valid ? '' : ' — existe versão mais nova deste contracheque'}</p>
        <p><b>Fechado em:</b> ${p.closedAt ? new Date(p.closedAt).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza' }) : '—'}</p>
        <p style="word-break:break-all;font-size:12px;color:#666">SHA-256 do PDF: ${esc(file?.sha256 || '—')}</p>`;
    }
    res.set('Cache-Control', 'no-store').type('html').send(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Verificar contracheque</title>
      <style>body{font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:480px;margin:0 auto;padding:24px 16px;color:#1d1d1f;background:#fff}h1{font-size:22px;color:#E5571E}p{margin:8px 0}</style></head>
      <body>${body}<p style="margin-top:24px;font-size:12px;color:#888">Verificação TenisCash · os valores só aparecem para o funcionário logado.</p></body></html>`);
  } catch (err) {
    console.error('[payroll verify]', err.message);
    res.status(500).send('Erro ao verificar');
  }
});
app.use('/api/admin/security', securityRoutes);
app.use('/api/admin/store-radio', storeRadioRoutes);
// Player da rádio: mesmo router, mas FORA de /api/admin (autentica pela chave fixa da loja, sem token).
app.use('/api/radio', storeRadioRoutes);
app.use('/api/admin/suppliers', suppliersRoutes);
app.use('/api/admin/categories', categoriesRoutes);
app.use('/api/admin/campaigns', campaignsRoutes);
app.use('/api/admin/qr-offers', qrOffersRoutes.adminRouter);
app.use(qrOffersRoutes.publicRouter);
app.use('/api/admin/inventory', inventoryRoutes);
app.use('/api/admin/product-images', productImagesRoutes);
app.use('/api/admin/markup', markupRoutes);
app.use('/api/admin/products', productsRoutes);
app.use('/api/admin/ai-curation', aiCurationRoutes);
app.use('/api/admin/catalog-engine', catalogEngineRoutes);
app.use('/api/admin/anthropic-tools', anthropicToolsRoutes);
app.use('/api/admin/orchestrator', orchestratorRoutes);
app.use('/api/admin/classification', adminClassificationRoutes);
app.use('/api/admin/vitrine', adminVitrineRoutes);
app.use('/api/admin/imagens-site', imagensSiteRoutes);
app.use('/api/admin/reels-agency', reelsAgencyRoutes);
app.use('/api/activities', activitiesRoutes);
app.use('/api/segments', require('./routes/segments')); // APEX segmentos + ranking + Local Legend
app.use('/api/activity-challenges', require('./routes/activityChallenges')); // APEX desafios (oficial + grupo)
app.use('/api/beacon', require('./routes/beaconPublic')); // APEX Beacon: posição ao vivo pública por token
app.use('/api/coach', coachRoutes);
// F2 — ao vivo (SSE), artes PNG, QR, patrocinadores (antes do router principal de torneios)
const tournamentMedia = require('./routes/tournamentMedia');
// Liga Aberta F5 — nenhuma imagem em base64 sai no JSON do torneio/clube/atleta:
// data URI antigo vira "/media/<sha>.<ext>" (LIGA_MEDIA_JSON=0 desliga em emergência).
const mediaStore = require('./services/mediaStore');
app.use(['/api/tournaments', '/api/public', '/api/tournament-registration', '/api/club-ranking', '/api/clubs', '/api/medals', '/api/club-push'], mediaStore.jsonMiddleware);
// Imagem por conteúdo (sha256): cache de 1 ano (immutable), só PNG/JPEG/WEBP/GIF.
app.get('/media/:file', mediaStore.serveMedia);
app.head('/media/:file', mediaStore.serveMedia);
app.use('/api/tournaments', tournamentMedia.apiRouter);
app.use('/api/public', tournamentMedia.publicRouter); // API pública JSON (CORS aberto, só leitura)
app.use('/t', tournamentMedia.pageRouter); // /t/:slug/telao · /t/:slug/calendario.ics · /t/:slug/embed
app.use('/api/tournaments', tournamentsRoutes);
app.use(require('./routes/tournamentRegistration')); // Club F3: inscrição paga, lista de espera, check-in (/t/:slug/inscricao + /api/tournament-registration)
app.use('/api/club-ranking', require('./routes/clubRanking')); // F5: Glicko-2 (nível 0-7), temporada/mês, circuito
app.use('/api/club-push', require('./routes/clubPush')); // F5: Web Push do Club + preferências
app.use('/api/clubs', require('./routes/clubs')); // F5: clube permanente (membros, convite, vínculo a torneio)
app.use('/clube', require('./routes/clubPage')); // F5: página pública /clube/:slug
app.use('/api/eventos', require('./routes/cityEvents')); // calendário de eventos da cidade (Club + vendedores)
app.get(['/calendario', '/calendario/', '/eventos', '/eventos/'], (_req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(__dirname, '../public/calendario.html'), { cacheControl: false }); });
app.get('/calendario.ics', (req, res) => res.redirect(302, '/api/eventos/calendario.ics' + (req.query.regiao ? '?regiao=' + encodeURIComponent(String(req.query.regiao)) : '')));
app.use('/api/liga', require('./routes/ligaSafety')); // Liga F6: denúncia, moderação, privacidade e menores (LIGA_MINORS)
app.use('/api/liga', require('./routes/ligaPlans')); // Liga F7: planos do organizador por tamanho (sem preço) + troca pelo admin
app.use('/api/admin/rede', require('./routes/rede')); // Rede Neural de Agentes (painel/propostas/objetivos)
app.use('/api/medals', require('./routes/medals')); // medalhas digitais (Open Badges 3.0)
app.use('/api/search', require('./routes/search')); // busca tolerante a erro (pg_trgm) + catálogo offline do vendedor
app.use('/api/google-wallet', require('./routes/googleWallet')); // cartão TenisCash na Carteira do Google (só com credencial)
app.use('/api/team-calendar', require('./routes/teamCalendar')); // escala/folgas do vendedor em .ics
app.use('/api/pedido-compra', require('./routes/pedidoCompra')); // pedido ao fornecedor pelo catálogo, total em tempo real
app.use('/api/sales-dashboard', require('./routes/salesDashboard')); // painel de vendas (admin, só leitura)
app.use('/api/copa', copaRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/instagram', require('./routes/instagramWebhook')); // DM do Instagram -> CRM
app.use('/api/ig', require('./routes/igPublish')); // publicação multi-conta (lojas, Meta, Baratão) via usuário do sistema
app.use('/api/stocktake', stocktakeRoutes);
app.use('/api/scan-transfers', require('./routes/scanTransfers'));
app.use('/api/meustenis', require('./routes/meusTenis')); // Meus Tênis: guarda-tênis digital público do Club (dono 25/11)
app.use('/api/fotos-loja', require('./routes/fotosLoja')); // vendedor fotografa a peça do card sem foto (dono 19/11)
app.use('/api/classification', classificationRoutes);
app.use('/api/messages-v2', messagesV2Routes);
app.use('/api/marketing', marketingRoutes);
app.use('/api/marketing-config', marketingConfigRoutes);
app.use('/api/brand-profiles', brandProfilesRoutes);
app.use('/api/price-check', priceCheckRoutes);
app.use('/api/professionals', professionalsRoutes);
app.use('/api/live', liveCommerceRoutes);
app.use('/api/infoproducts', infoproductsRoutes);
app.use('/api/desapega', desapegaRoutes);
app.use('/api/mf', mfRoutes); // Meta Fardamentos — API isolada (so tabelas Mf*)
app.use('/api/pagbank', pagbankRoutes); // webhook PIX PagBank + status (fora de /api/admin)
app.use('/api/stone', stoneRoutes); // maquininha Stone integrada: webhook + status + config (fora de /api/admin)
app.use('/api/services', servicesRoutes); // agendamento + marketplace + T$ no serviço
app.use('/api/services', servicesPackagesRouter);
app.use('/api/services', servicesFinanceRoutes);
app.use('/api/services', servicesStockRouter);
app.use('/api/services', servicesMarketingRoutes);
app.use('/api/services', servicesClubRouter);
// Seed inicial das 9 marcas (idempotente)
brandProfiles.seedDefaults().catch(e => console.warn('[brandProfiles] seed falhou:', e.message));
app.use('/api', nuvemshopRoutes);
app.use('/api', tiktokShopRoutes);
app.use('/api/shipping', shippingRoutes);
app.use('/api', partnersRoutes);
app.use('/api', creationCampaignsRoutes);
app.use('/api', cashbackRedeemRoutes);

// Health check
// =====================================================================
// Ponte WhatsApp (não-oficial): fila de saída puxada pela ponte externa.
// Protegido pela WA_BRIDGE_KEY (sem a chave configurada, 503 — desligado).
// =====================================================================
function waAuth(req) {
  const key = process.env.WA_BRIDGE_KEY;
  if (!key) return false;
  const got = (req.query && req.query.key) || (req.body && req.body.key) || '';
  return String(got) === String(key);
}
app.get('/api/wa/pending', async (req, res) => {
  try {
    if (!process.env.WA_BRIDGE_KEY) return res.status(503).json({ error: 'whatsapp desligado' });
    if (!waAuth(req)) return res.status(401).json({ error: 'chave inválida' });
    const { prisma } = require('./middleware');
    const limit = Math.min(Number(req.query.limit) || 20, 50);
    const rows = await prisma.whatsAppOutbox.findMany({ where: { status: 'PENDING' }, orderBy: { createdAt: 'asc' }, take: limit });
    res.json({ messages: rows.map((r) => ({ id: r.id, phone: r.phone, body: r.body })) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});
app.post('/api/wa/sent', async (req, res) => {
  try {
    if (!process.env.WA_BRIDGE_KEY) return res.status(503).json({ error: 'whatsapp desligado' });
    if (!waAuth(req)) return res.status(401).json({ error: 'chave inválida' });
    const { prisma } = require('./middleware');
    const b = req.body || {};
    if (!b.id) return res.status(400).json({ error: 'id obrigatório' });
    await prisma.whatsAppOutbox.updateMany({
      where: { id: String(b.id) },
      data: b.ok ? { status: 'SENT', sentAt: new Date(), error: null } : { status: 'FAILED', error: b.error ? String(b.error).slice(0, 300) : 'falhou' },
    });
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Teste de envio pela Cloud API oficial (eu disparo daqui p/ validar). Guardado por WA_BRIDGE_KEY.
app.post('/api/wa/test', async (req, res) => {
  try {
    const key = process.env.WA_BRIDGE_KEY;
    const got = (req.query && req.query.key) || (req.body && req.body.key) || '';
    if (!key || String(got) !== String(key)) return res.status(401).json({ error: 'chave inválida' });
    const whatsappCloud = require('./services/whatsappCloud');
    if (!whatsappCloud.enabled()) return res.status(503).json({ error: 'cloud desligado (faltam WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID)' });
    const to = (req.query && req.query.to) || (req.body && req.body.to);
    if (!to) return res.status(400).json({ error: 'informe to=<telefone>' });
    const text = (req.body && req.body.text) || 'Teste TenisCash — WhatsApp oficial funcionando.';
    const r = await whatsappCloud.sendNotification(to, text);
    res.status(r.ok ? 200 : 400).json(r);
  } catch (err) { res.status(500).json({ error: err.message }); }
});
// Status da config do WhatsApp (sem vazar segredo): o que falta ligar.
app.get('/api/wa/status', (req, res) => {
  const whatsappCloud = require('./services/whatsappCloud');
  res.json({
    cloudOficial: whatsappCloud.enabled(),
    temToken: !!process.env.WHATSAPP_TOKEN,
    temPhoneId: !!process.env.WHATSAPP_PHONE_NUMBER_ID,
    template: process.env.WHATSAPP_TEMPLATE || 'hello_world',
    chaveTeste: !!process.env.WA_BRIDGE_KEY,
  });
});

app.get('/api/health', (req, res) => {
  let nuvemshopCatalog = null;
  try {
    nuvemshopCatalog = require('./services/nuvemshopStockCron').getNuvemshopCronState();
    if (nuvemshopCatalog.automation) {
      const automation = nuvemshopCatalog.automation;
      nuvemshopCatalog.automation = { version: automation.version, lastCheckedAt: automation.lastCheckedAt,
        ordersChecked: automation.orders.length, errors: automation.errors.length, webhooks: !!automation.webhooks };
    }
  } catch (_) {}
  let nuvemshopAutoUpload = null;
  try { nuvemshopAutoUpload = require('./services/nuvemshopAutoUpload').getNuvemshopAutoUploadState(); } catch (_) {}
  let nfeDistribuicao = null;
  try { nfeDistribuicao = require('./services/nfeDistribuicao').getState(); } catch (_) {}
  let audioLocal = null;
  try { audioLocal = require('./services/localTranscriber').getAsrState(); } catch (_) {}
  let ia = null;
  try { ia = require('./services/aiResilientClient').getAiState(); } catch (_) {}
  let whatsappWebhookAuth = null;
  try { whatsappWebhookAuth = require('./routes/whatsapp').webhookAuthStats || null; } catch (_) {}
  let cupomNuvemshop = null;
  try { cupomNuvemshop = require('./services/cupomNuvemshopGuarda').getCupomNuvemshopGuardaState(); } catch (_) {}
  let agentControl = null;
  try { const _ar = require('./routes/auth'); agentControl = Object.assign({}, _ar.agentPollState || {}, { cameras: _ar.cameraPlanState ? _ar.cameraPlanState() : null }); } catch (_) {}
  let nuvemshopCategoriasVazias = null;
  try { nuvemshopCategoriasVazias = require('./services/nuvemshopCategoriasVazias').estado(); } catch (_) {}
  let nuvemshopCardMirror = null;
  try { nuvemshopCardMirror = require('./services/nuvemshopCardMirror').getNuvemshopCardMirrorState(); } catch (_) {}
  let cuidadorDeMarca = null;
  try { cuidadorDeMarca = require('./services/cuidadorDeMarca').estadoCuidadorDeMarca(); } catch (_) {}
  let markupMinimo = null;
  try { markupMinimo = require('./services/markupMinimo').estadoMarkupMinimo(); } catch (_) {}
  let rhAcessoRecrutamento = null;
  try { rhAcessoRecrutamento = require('./services/rh/acessoRecrutamento').estadoAcessoRecrutamento(); } catch (_) {}
  let baixaVendas = null;
  try { baixaVendas = require('./services/baixaVendasMonitor').estadoBaixaVendas(); } catch (_) {}
  let recebimentoAutomatico = null;
  try { recebimentoAutomatico = require('./services/receiptAutoApply').estadoRecebimentoAutomatico(); } catch (_) {}
  let qrOffers = null;
  try { qrOffers = require('./services/qrOffersCron').getQROffersCronState(); } catch (_) {}
  let imageRepair = null;
  try { imageRepair = require('./services/imageRepairCron').getImageRepairCronState(); } catch (_) {}
  let waHealth = null;
  try { waHealth = getWhatsappHealthState(); } catch (_) {}
  let igHealth = null;
  try { igHealth = require('./services/igAccount').getIgHealthState(); } catch (_) {}
  res.json({
    status: 'ok',
    service: 'TenisCash API',
    version: '1.0.0',
    nuvemshopCatalog,
    recebimentoAutomatico,
    cuidadorDeMarca,
    markupMinimo,
    rhAcessoRecrutamento,
    baixaVendas,
    nuvemshopAutoUpload,
    nuvemshopCardMirror,
    nuvemshopCategoriasVazias,
    cupomNuvemshop,
    agentControl,
    whatsappWebhookAuth,
    ia,
    audioLocal,
    nfeDistribuicao,
    qrOffers,
    imageRepair,
    waHealth,
    igHealth,
    scannerPipeline: 'durable-queue-v1',
    scannerRuntime: process.versions.node,
  });
});

async function proxyContabilidade(req, res) {
  const baseUrl = (process.env.CONTABILIDADE_URL || '').replace(/\/$/, '');

  if (!baseUrl) {
    return res.status(503).send('Modulo contabil ainda nao configurado.');
  }

  try {
    const targetUrl = new URL(req.originalUrl, baseUrl);
    const headers = { ...req.headers };
    delete headers.host;
    delete headers['content-length'];

    const hasBody = !['GET', 'HEAD'].includes(req.method);
    const response = await fetch(targetUrl, {
      method: req.method,
      headers,
      redirect: 'manual',
      body: hasBody ? JSON.stringify(req.body ?? {}) : undefined,
    });

    res.status(response.status);
    response.headers.forEach((value, key) => {
      if (!['content-encoding', 'content-length', 'transfer-encoding'].includes(key.toLowerCase())) {
        res.setHeader(key, value);
      }
    });

    const buffer = Buffer.from(await response.arrayBuffer());
    return res.send(buffer);
  } catch (e) {
    console.error('[contabilidade] proxy falhou:', e.message);
    return res.status(502).send('Modulo contabil indisponivel.');
  }
}

app.use('/contabilidade', proxyContabilidade);

// =====================================================================
// Streaming do VÍDEO do produto — PÚBLICO (a PDP do cliente precisa carregar
// sem login). Lê do volume e suporta HTTP Range (player dá seek/play sem baixar
// o arquivo todo). resolvePublic trava path-traversal.
// =====================================================================
const productVideoStore = require('./services/productVideoStore');
app.get('/media/product-video/:file', (req, res) => {
  try {
    const fpath = productVideoStore.resolvePublic(req.params.file);
    if (!fpath) return res.status(404).send('vídeo não encontrado');
    const fsx = require('fs');
    const total = fsx.statSync(fpath).size;
    const ext = String(req.params.file).split('.').pop().toLowerCase();
    const mime = ext === 'webm' ? 'video/webm' : ext === 'mov' ? 'video/quicktime' : 'video/mp4';
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    const range = req.headers.range;
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range) || [];
      let start = m[1] ? parseInt(m[1], 10) : 0;
      let end = m[2] ? parseInt(m[2], 10) : total - 1;
      if (isNaN(start) || start < 0) start = 0;
      if (isNaN(end) || end >= total) end = total - 1;
      if (start > end) { start = 0; end = total - 1; }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', end - start + 1);
      return fsx.createReadStream(fpath, { start, end }).pipe(res);
    }
    res.setHeader('Content-Length', total);
    fsx.createReadStream(fpath).pipe(res);
  } catch (err) {
    console.error('[media/product-video] erro:', err.message);
    if (!res.headersSent) res.status(500).send('erro ao servir vídeo');
  }
});

// Servir frontend (produção)
const path = require('path');

// Site proprio da loja Praia de Tambau. O dominio exclusivo abre a
// transmissao diretamente, sem depender da plataforma de e-commerce.
app.get('/', (req, res, next) => {
  if (String(req.hostname || '').toLowerCase() !== 'praiadetambau.sportsetennis.com.br') return next();
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  return res.sendFile(path.join(__dirname, '../public/praiadetambau.html'), { cacheControl: false });
});

// Domínio clubsportsetennis.com.br = mesmo sistema com a marca Sports & Tennis.
const siteBrand = require('./services/siteBrand');
siteBrand.mount(app);

// Medalhas digitais: verificação (/verificar, /v/:serial), estante (/estante/:handle), contexto JSON-LD.
require('./services/medalPages').mount(app);
require('./services/meusTenisPage').mount(app); // /meustenis e /meustenis/:handle (link para a bio do Instagram)
require('./ai/rede/mcp/oauth').mount(app); // OAuth do MCP: o Claude conecta só com a URL (dono autoriza com o login do admin)
require('./ai/rede/mcp/servidor').mount(app); // MCP da rede (/mcp) — só admin/dono via Bearer JWT

app.get(['/pedidos','/pedidos/'], (_req,res)=>{res.set('Cache-Control','no-store');res.set('X-Robots-Tag','noindex');res.sendFile(path.join(__dirname,'../public/pedido-compra.html'),{cacheControl:false});}); // link curto do pedido de compra (dono 10/12/2026)
app.get(['/escala','/escala/'], (_req,res)=>{res.set('Cache-Control','no-store');res.set('X-Robots-Tag','noindex');res.sendFile(path.join(__dirname,'../public/escala.html'),{cacheControl:false});}); // teniscash.com.br/escala (dono 18/12/2026)
app.get(['/si','/si/','/sist','/sist/'], (_req,res)=>{res.set('Cache-Control','no-store');res.set('X-Robots-Tag','noindex');res.sendFile(path.join(__dirname,'../public/super-inteligencia.html'),{cacheControl:false});}); // teniscash.com.br/si = Super Inteligência (dono 28/12/2026)
// Gestão (seção 15): /gestão (com acento) → 301 /gestao; páginas só abrem os dados com login de admin (a API devolve 403)
app.use(require('./routes/gestao').redirecionarAcento);
// Eixo do Esporte (seção 18): classificação e etiqueta (admin) e tela do vendedor
app.get(['/narrativa','/narrativa/'], (_req,res)=>{res.set('Cache-Control','no-store');res.set('X-Robots-Tag','noindex');res.sendFile(path.join(__dirname,'../public/narrativa.html'),{cacheControl:false});}); // narrativa + código paraibano + amostras + medição (dono 28/12/2026)
app.get(['/roteiro','/roteiro/'], (_req,res)=>{res.set('Cache-Control','no-store');res.set('X-Robots-Tag','noindex');res.sendFile(path.join(__dirname,'../public/roteiro.html'),{cacheControl:false});});
app.get(['/admin/eixo','/admin/eixo/'], (_req,res)=>{res.set('Cache-Control','no-store');res.set('X-Robots-Tag','noindex');res.sendFile(path.join(__dirname,'../public/eixo.html'),{cacheControl:false});});
app.get(['/admin/eixo/etiquetas','/admin/eixo/etiquetas/'], (_req,res)=>{res.set('Cache-Control','no-store');res.set('X-Robots-Tag','noindex');res.sendFile(path.join(__dirname,'../public/eixo-etiquetas.html'),{cacheControl:false});});
app.get(['/meus-clientes','/meus-clientes/'], (_req,res)=>{res.set('Cache-Control','no-store');res.set('X-Robots-Tag','noindex');res.sendFile(path.join(__dirname,'../public/meus-clientes.html'),{cacheControl:false});});
app.get(['/gestao','/gestao/'], (_req,res)=>{res.set('Cache-Control','no-store');res.set('X-Robots-Tag','noindex');res.sendFile(path.join(__dirname,'../public/gestao.html'),{cacheControl:false});});
app.get(['/gestao/fluxo','/gestao/fluxo/'], (_req,res)=>{res.set('Cache-Control','no-store');res.set('X-Robots-Tag','noindex');res.sendFile(path.join(__dirname,'../public/gestao-fluxo.html'),{cacheControl:false});}); // seção 21
app.get(['/gestao/avaliacao-vendedor','/gestao/avaliacao-vendedor/','/avaliacao-vendedor','/minha-avaliacao'], (_req,res)=>{res.set('Cache-Control','no-store');res.set('X-Robots-Tag','noindex');res.sendFile(path.join(__dirname,'../public/avaliacao-vendedor.html'),{cacheControl:false});}); // seção 22
app.get(['/gestao/avaliacao-de-ponto','/gestao/avaliacao-de-ponto/'], (_req,res)=>{res.set('Cache-Control','no-store');res.set('X-Robots-Tag','noindex');res.sendFile(path.join(__dirname,'../public/gestao-avaliacao-ponto.html'),{cacheControl:false});});
// Gestão (seção 16): mecanismos 2 a 16 usam a mesma página; só abre slug que existe
app.get(['/gestao/:slug','/gestao/:slug/'], (req,res,next)=>{if(!require('./services/gestao/m').POR_SLUG.has(req.params.slug))return next();res.set('Cache-Control','no-store');res.set('X-Robots-Tag','noindex');res.sendFile(path.join(__dirname,'../public/gestao-mecanismo.html'),{cacheControl:false});});
app.get(['/transferencia','/transferencia/'], (_req,res)=>{res.set('Cache-Control','no-store');res.sendFile(path.join(__dirname,'../public/transferencia.html'),{cacheControl:false});});
app.use(express.static(path.join(__dirname, '../public'), {
  // ETag pro browser revalidar; imagens estáticas cacheiam normal,
  // arquivos com ?v=NNN são cacheados forever (immutable).
  etag: true,
  lastModified: true,
  setHeaders(res, filePath, stat) {
    // JS/CSS sem query string → must-revalidate; com query string → immutable
    if (/\.(js|css)$/.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    } else if (/\.html$/.test(filePath)) {
      // HTML é o ponto de entrada do app (JS inline) — NUNCA cachear,
      // senão PWA/Safari servem versão velha e o app fica desatualizado.
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    }
  },
}));

// Rota amigável: teniscash.com.br/loja → portal das lojas
app.get('/loja', (req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.sendFile(path.join(__dirname, '../public/loja.html'), { cacheControl: false });
});

// Rota amigável: teniscash.com.br/etiquetas → impressão de etiquetas no balcão
app.get('/etiquetas', (req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.sendFile(path.join(__dirname, '../public/etiquetas.html'), { cacheControl: false });
});

// Rota amigável: teniscash.com.br/barber → marketplace de barbearias/salões + agendamento
app.get('/barber', (req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.sendFile(path.join(__dirname, '../public/barber.html'), { cacheControl: false });
});
// alias do nome antigo → redireciona pro novo /barber
app.get('/barbeiros', (req, res) => res.redirect(301, '/barber'));

// Vitrine por loja — consumidor vê só os produtos com estoque NAQUELA loja.
// Ex: teniscash.com.br/praiadobessa  (a página lê o slug pelo path)
const VITRINE_SLUGS = ['praiadobessa', 'bessa', 'tambau', 'tambia', 'rainhadaborborema', 'rainha', 'baratao', 'ecommerce'];
VITRINE_SLUGS.forEach((slug) => {
  app.get('/' + slug, (req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.sendFile(path.join(__dirname, '../public/vitrine.html'), { cacheControl: false });
  });
});

// Página pública da NOTA FISCAL (cliente abre pelo link que recebe no WhatsApp; sem login).
// A chave de acesso já é impressa no cupom (semi-pública) — a SEFAZ deixa qualquer um
// consultar por ela, então renderizar o cupom por chave aqui é seguro.
// Loja Tambaú ao vivo — incorporada em sportsetennis.com.br/praiadetambau.
app.get('/praiadetambau', (req, res) => {
  res.removeHeader('X-Frame-Options');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'self' https://sportsetennis.com.br https://www.sportsetennis.com.br");
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.sendFile(path.join(__dirname, '../public/praiadetambau.html'), { cacheControl: false });
});

app.get('/nota/:accessKey', async (req, res) => {
  try {
    const { prisma } = require('./middleware');
    const { buildCupomThermalHtml } = require('./services/cupomThermal');
    const key = String(req.params.accessKey || '').replace(/\D/g, '');
    const wrap = (msg) => '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div style="font-family:system-ui,sans-serif;padding:40px 24px;text-align:center;color:#1d1d1f">' + msg + '</div>';
    if (key.length !== 44) return res.status(400).type('text/html').send(wrap('Link de nota inválido.'));
    const doc = await prisma.fiscalDocument.findFirst({ where: { accessKey: key }, include: { issuer: true } });
    if (!doc || !doc.xmlContent) return res.status(404).type('text/html').send(wrap('Nota não encontrada.'));
    if (doc.status !== 'authorized' && doc.status !== 'cancelled') return res.status(400).type('text/html').send(wrap('Nota ainda não disponível.'));
    res.type('text/html').send(await buildCupomThermalHtml(doc));
  } catch (err) {
    console.error('[/nota]', err.message);
    res.status(500).send('Erro ao abrir a nota');
  }
});

// PDF público da nota (o WhatsApp baixa esta URL e manda como documento; cliente abre/salva).
app.get('/nota/:accessKey/pdf', async (req, res) => {
  try {
    const { prisma } = require('./middleware');
    const { buildDanfePdf } = require('./services/danfePdf');
    const key = String(req.params.accessKey || '').replace(/\D/g, '');
    if (key.length !== 44) return res.status(400).send('Link inválido');
    const doc = await prisma.fiscalDocument.findFirst({ where: { accessKey: key }, include: { issuer: true } });
    if (!doc || !doc.xmlContent || (doc.status !== 'authorized' && doc.status !== 'cancelled')) return res.status(404).send('Nota não encontrada');
    const pdf = await buildDanfePdf(doc);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="cupom-' + doc.number + '.pdf"', 'Cache-Control': 'public, max-age=600' });
    res.send(pdf);
  } catch (err) {
    console.error('[/nota/pdf]', err.message);
    res.status(500).send('Erro ao gerar o PDF da nota');
  }
});

// Página pública de produto (QR Code aponta pra cá)
app.get('/p/:id', async (req, res) => {
  try {
    const { PrismaClient } = require('@prisma/client');
    const prismaP = new PrismaClient();
    const id = req.params.id;
    console.log('[/p/:id] lookup id=' + id);

    const includeOpts = {
      sizes: {
        orderBy: { size: 'asc' },
        include: { storeStocks: { include: { store: { select: { code: true, name: true } } } } },
      },
    };

    // 1ª tentativa: busca por id (ativo OU inativo)
    let p = await prismaP.product.findUnique({
      where: { id },
      include: includeOpts,
    });

    // 2ª tentativa: busca por SKU (talvez QR carregou SKU em vez de id)
    if (!p) {
      p = await prismaP.product.findFirst({
        where: { sku: id, active: true },
        include: includeOpts,
      });
    }

    // 3ª: produto está inativo mas foi unificado → redireciona pro canônico
    if (p && p.active === false) {
      let ctxObj = {};
      try { ctxObj = typeof p.aiContext === 'string' ? JSON.parse(p.aiContext) : (p.aiContext || {}); } catch {}
      const unifiedInto = ctxObj.unifiedInto;
      if (unifiedInto) {
        console.log('[/p/:id] produto unificado → redirecionando pra ' + unifiedInto);
        return res.redirect(302, '/p/' + unifiedInto);
      }
    }

    if (!p) {
      console.warn('[/p/:id] não encontrado: ' + id);
      return res.status(404).send('<html><body style="font-family:sans-serif;text-align:center;padding:60px;"><h1>Produto não encontrado</h1><p style="color:#888;font-size:12px;">ID: ' + String(id).replace(/[<>]/g, '') + '</p></body></html>');
    }
    if (p.active === false) {
      return res.status(410).send('<html><body style="font-family:sans-serif;text-align:center;padding:60px;"><h1>Produto fora de linha</h1><p>Esse produto não está mais ativo no catálogo.</p></body></html>');
    }
    const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const ctx = (() => { try { return typeof p.aiContext === 'string' ? JSON.parse(p.aiContext) : (p.aiContext || {}); } catch { return {}; } })();
    const cls = ctx.classification || {};
    const ref = ctx.supplierRef || '';
    const photos = [];
    if (p.imageUrl) photos.push(p.imageUrl);
    try {
      const extras = typeof p.imageUrls === 'string' ? JSON.parse(p.imageUrls) : (p.imageUrls || []);
      if (Array.isArray(extras)) extras.forEach(u => { if (u && !photos.includes(u)) photos.push(u); });
    } catch {}

    // Tamanhos por loja
    const storeColors = { LOJA01: '#0066cc', LOJA02: '#0a843d', LOJA03: '#b06b00', LOJA04: '#8a2be2', LOJA05: '#d70015', LOJA06: '#1d1d1f' };
    const byStore = {};
    (p.sizes || []).forEach(sz => {
      (sz.storeStocks || []).forEach(ss => {
        const code = ss.store?.code || '?';
        const name = ss.store?.name || code;
        if (!byStore[code]) byStore[code] = { color: storeColors[code] || '#8e8e93', name, items: [] };
        for (let i = 0; i < (ss.stock || 0); i++) byStore[code].items.push(sz.size);
      });
    });

    let storesHtml = '';
    Object.keys(byStore).sort().forEach(code => {
      const info = byStore[code];
      const counts = {};
      info.items.forEach(s => { counts[s] = (counts[s] || 0) + 1; });
      const sortedSizes = Object.keys(counts).sort((a, b) => (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0));
      const pills = sortedSizes.map(sz => {
        const q = counts[sz];
        return `<span style="display:inline-flex;align-items:center;gap:4px;padding:8px 14px;background:white;border:2px solid ${info.color};border-radius:12px;font-size:16px;font-weight:800;color:#1d1d1f;margin:4px;">${sz}${q > 1 ? `<span style="background:${info.color};color:white;padding:2px 8px;border-radius:8px;font-size:12px;">×${q}</span>` : ''}</span>`;
      }).join('');
      storesHtml += `
        <div style="margin-bottom:14px;padding:14px;background:white;border-radius:12px;border-left:5px solid ${info.color};">
          <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">
            <span style="display:inline-block;width:14px;height:14px;border-radius:50%;background:${info.color};"></span>
            <div style="flex:1;">
              <div style="font-size:15px;font-weight:800;color:${info.color};">${esc(code)}</div>
              <div style="font-size:12px;color:#8e8e93;">${esc(info.name)}</div>
            </div>
            <span style="font-size:14px;font-weight:800;color:${info.color};background:${info.color}20;padding:5px 12px;border-radius:8px;">${info.items.length} un.</span>
          </div>
          <div>${pills}</div>
        </div>`;
    });

    const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(p.name || 'Produto')} — Sports & Tennis</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0;-webkit-font-smoothing:antialiased}
  body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f5f5f7;color:#1d1d1f;line-height:1.5}
  .container{max-width:680px;margin:0 auto;padding:16px;}
  .header{background:linear-gradient(135deg,#E5571E,#EE7240);color:white;padding:16px 20px;border-radius:14px;margin-bottom:14px;text-align:center;box-shadow:0 8px 24px rgba(229,87,30,0.25);}
  .header h1{font-size:18px;font-weight:800;}
  .header p{font-size:12px;opacity:0.9;margin-top:2px;}
  .card{background:white;border-radius:14px;overflow:hidden;margin-bottom:14px;box-shadow:0 4px 12px rgba(0,0,0,0.04);}
  /* CARROSSEL */
  .crsl{position:relative;width:100%;aspect-ratio:1;background:#f5f5f7;}
  .crsl img.crsl-img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;padding:12px;display:none}
  .crsl img.crsl-img.active{display:block}
  .crsl-arrow{position:absolute;top:50%;transform:translateY(-50%);width:44px;height:44px;border-radius:50%;background:rgba(255,255,255,0.95);border:1px solid #e5e5ea;color:#1d1d1f;font-size:20px;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 12px rgba(0,0,0,0.15);z-index:2;-webkit-tap-highlight-color:transparent;}
  .crsl-arrow:active{background:#FCDAC4;}
  .crsl-arrow.prev{left:10px}
  .crsl-arrow.next{right:10px}
  .crsl-counter{position:absolute;bottom:12px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,0.65);color:white;font-size:12px;font-weight:700;padding:4px 12px;border-radius:14px;z-index:2;}
  .thumbs{display:flex;gap:6px;padding:8px;overflow-x:auto;scrollbar-width:none;}
  .thumbs::-webkit-scrollbar{display:none}
  .thumb{flex-shrink:0;width:64px;height:64px;border:2px solid #e5e5ea;border-radius:8px;cursor:pointer;padding:3px;background:#f5f5f7;transition:all 0.15s;}
  .thumb.active{border-color:#E5571E;box-shadow:0 0 0 2px rgba(229,87,30,0.2);}
  .thumb img{width:100%;height:100%;object-fit:contain;}
  .info{padding:18px;}
  .brand{display:inline-block;padding:4px 12px;background:linear-gradient(135deg,#1d1d1f,#3a3a3c);color:white;font-size:12px;font-weight:800;border-radius:8px;letter-spacing:0.5px;}
  .price{font-size:28px;font-weight:800;color:#E5571E;margin-top:8px;}
  .name{font-size:20px;font-weight:700;color:#1d1d1f;line-height:1.3;margin-top:8px;}
  .sku{font-size:12px;color:#8e8e93;font-family:monospace;margin-top:6px;}
  .ref{display:inline-block;background:#FCDAC4;color:#E5571E;padding:3px 10px;border-radius:6px;font-weight:700;font-size:11px;font-family:monospace;margin-top:6px;}
  .pills{display:flex;flex-wrap:wrap;gap:6px;margin-top:14px;}
  .pill{padding:5px 10px;border-radius:8px;font-size:11px;font-weight:700;}
  .pill-type{background:#FCDAC4;color:#E5571E;}
  .pill-gender{background:#e3f2fd;color:#0066cc;}
  .pill-modality{background:#f0f0f3;color:#1d1d1f;}
  .pill-tier{background:#fff8e0;color:#b06b00;}
  .section{padding:16px 18px;border-top:1px solid #f0f0f3;}
  .section h3{font-size:11px;color:#8e8e93;text-transform:uppercase;letter-spacing:1px;font-weight:700;margin-bottom:10px;}
  .desc{font-size:14px;color:#1d1d1f;line-height:1.6;}
  .specs{background:#fafafa;border-radius:10px;padding:14px;font-family:monospace;font-size:13px;line-height:1.6;white-space:pre-wrap;word-wrap:break-word;color:#1d1d1f;}
  .footer{text-align:center;padding:20px;color:#8e8e93;font-size:11px;}
</style>
</head>
<body>
  <div class="container">
    <div class="header"><h1>🏪 Sports & Tennis</h1><p>Informações do produto</p></div>

    <div class="card">
      ${photos.length ? `
        <div class="crsl" id="crsl">
          ${photos.map((u, i) => `<img class="crsl-img${i === 0 ? ' active' : ''}" data-idx="${i}" src="${esc(u)}" onerror="this.style.opacity='0.3'">`).join('')}
          ${photos.length > 1 ? `
            <button class="crsl-arrow prev" onclick="crslNav(-1)">‹</button>
            <button class="crsl-arrow next" onclick="crslNav(1)">›</button>
            <div class="crsl-counter"><span id="crsl-idx">1</span> / ${photos.length}</div>
          ` : ''}
        </div>
        ${photos.length > 1 ? `
          <div class="thumbs">
            ${photos.map((u, i) => `<button class="thumb${i === 0 ? ' active' : ''}" data-idx="${i}" onclick="crslGo(${i})"><img src="${esc(u)}" onerror="this.style.opacity='0.3'"></button>`).join('')}
          </div>
        ` : ''}
      ` : ''}
      ${p.videoUrl ? `<video controls preload="metadata" playsinline poster="${esc(p.imageUrl || '')}" src="${esc(p.videoUrl)}" style="display:block;width:100%;max-height:60vh;background:#000;border-top:1px solid #f0f0f3;"></video>` : ''}

      <div class="info">
        ${!ctx.deactivatedReason ? `<span class="brand">${esc(p.brand || 'A DEFINIR')}</span>` : ''}
        <div class="name">${esc(p.name || '?')}</div>
        <div class="price">R$ ${Number(p.price || 0).toFixed(2)}</div>
        <div class="sku">📋 ${esc(p.sku || '')}</div>
        ${ref ? `<div><span class="ref">REF: ${esc(ref)}</span></div>` : ''}
        ${(cls.type || cls.gender || cls.modality || cls.tier) ? `
          <div class="pills">
            ${cls.type ? `<span class="pill pill-type">${esc(cls.type)}</span>` : ''}
            ${cls.gender ? `<span class="pill pill-gender">${esc(cls.gender)}</span>` : ''}
            ${cls.modality ? `<span class="pill pill-modality">${esc(cls.modality)}</span>` : ''}
            ${cls.tier ? `<span class="pill pill-tier">⭐ ${esc(cls.tier)}</span>` : ''}
          </div>
        ` : ''}
      </div>

      ${p.shortDescription ? `<div class="section"><h3>📝 Descrição</h3><p class="desc">${esc(p.shortDescription)}</p></div>` : ''}
      ${p.longDescription ? `<div class="section"><h3>📋 Especificações Técnicas</h3><div class="specs">${esc(p.longDescription)}</div></div>` : ''}
      ${Object.keys(byStore).length ? `<div class="section"><h3>📦 Estoque por loja</h3>${storesHtml}</div>` : ''}
    </div>

    <div class="footer">${PUBLIC_DOMAIN} · Sports &amp; Tennis</div>
  </div>
  <script>
  (function(){
    const total = ${photos.length};
    if (total <= 1) return;
    let cur = 0;
    function update() {
      document.querySelectorAll('.crsl-img').forEach((el, i) => el.classList.toggle('active', i === cur));
      document.querySelectorAll('.thumb').forEach((el, i) => el.classList.toggle('active', i === cur));
      const c = document.getElementById('crsl-idx'); if (c) c.textContent = (cur + 1);
    }
    window.crslNav = function(dir) { cur = (cur + dir + total) % total; update(); };
    window.crslGo = function(idx) { cur = idx; update(); };
    // Swipe touch
    let startX = 0, dx = 0;
    const crsl = document.getElementById('crsl');
    if (crsl) {
      crsl.addEventListener('touchstart', (e) => { startX = e.touches[0].clientX; dx = 0; }, { passive: true });
      crsl.addEventListener('touchmove', (e) => { dx = e.touches[0].clientX - startX; }, { passive: true });
      crsl.addEventListener('touchend', () => {
        if (Math.abs(dx) > 50) crslNav(dx < 0 ? 1 : -1);
      });
    }
    // Keyboard
    document.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') crslNav(-1);
      if (e.key === 'ArrowRight') crslNav(1);
    });
  })();
  </script>
</body>
</html>`;
    res.send(html);
    await prismaP.$disconnect();
  } catch (err) {
    console.error('[/p/:id] erro:', err);
    res.status(500).send('Erro ao carregar produto');
  }
});

// =====================================================================
// Página pública de produto do BARATAO DOS ESPORTES (link do robô do Baratao).
// Mesmo card do catalogo, mas mostra SO o estoque da loja Baratao (LOJA01)
// e com identidade do Baratao. Preco = preco do catalogo (se o Baratao
// praticar preco diferente, isso vira preco-por-loja na Fase 2).
// =====================================================================
app.get('/b/:id', async (req, res) => {
  try {
    const { prisma: prismaB } = require('./middleware');
    const id = req.params.id;
    console.log('[/b/:id] lookup id=' + id);

    const includeOpts = {
      sizes: {
        orderBy: { size: 'asc' },
        include: { storeStocks: { include: { store: { select: { code: true, name: true } } } } },
      },
    };

    let p = await prismaB.product.findUnique({ where: { id }, include: includeOpts });
    if (!p) p = await prismaB.product.findFirst({ where: { sku: id, active: true }, include: includeOpts });

    if (p && p.active === false) {
      let ctxObj = {};
      try { ctxObj = typeof p.aiContext === 'string' ? JSON.parse(p.aiContext) : (p.aiContext || {}); } catch {}
      if (ctxObj.unifiedInto) return res.redirect(302, '/b/' + ctxObj.unifiedInto);
    }
    if (!p) {
      console.warn('[/b/:id] não encontrado: ' + id);
      return res.status(404).send('<html><body style="font-family:sans-serif;text-align:center;padding:60px;"><h1>Produto não encontrado</h1></body></html>');
    }
    if (p.active === false) {
      return res.status(410).send('<html><body style="font-family:sans-serif;text-align:center;padding:60px;"><h1>Produto fora de linha</h1></body></html>');
    }

    const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const ctx = (() => { try { return typeof p.aiContext === 'string' ? JSON.parse(p.aiContext) : (p.aiContext || {}); } catch { return {}; } })();
    const cls = ctx.classification || {};
    const ref = ctx.supplierRef || '';
    const photos = [];
    if (p.imageUrl) photos.push(p.imageUrl);
    try {
      const extras = typeof p.imageUrls === 'string' ? JSON.parse(p.imageUrls) : (p.imageUrls || []);
      if (Array.isArray(extras)) extras.forEach(u => { if (u && !photos.includes(u)) photos.push(u); });
    } catch {}

    // SO o estoque da loja Baratao (LOJA01). Conta unidades por tamanho.
    const ehBaratao = (st) => !!st && (st.code === 'LOJA01' || /barat/i.test(st.name || ''));
    const counts = {};
    let unitsBaratao = 0;
    (p.sizes || []).forEach(sz => {
      (sz.storeStocks || []).forEach(ss => {
        if (!ehBaratao(ss.store)) return;
        const q = ss.stock || 0;
        if (q <= 0) return;
        counts[sz.size] = (counts[sz.size] || 0) + q;
        unitsBaratao += q;
      });
    });
    const sortedSizes = Object.keys(counts).sort((a, b) => (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0));
    const RED = '#d11a1a', AMBER = '#f5a623';
    const sizesHtml = sortedSizes.length
      ? sortedSizes.map(sz => {
          const q = counts[sz];
          return `<span style="display:inline-flex;align-items:center;gap:4px;padding:8px 14px;background:white;border:2px solid ${RED};border-radius:12px;font-size:16px;font-weight:800;color:#1d1d1f;margin:4px;">${esc(sz)}${q > 1 ? `<span style="background:${RED};color:white;padding:2px 8px;border-radius:8px;font-size:12px;">×${q}</span>` : ''}</span>`;
        }).join('')
      : `<p style="color:#8e8e93;font-size:14px;">Disponibilidade sob consulta — chama a gente no WhatsApp que a equipe confirma. 🙂</p>`;

    const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(p.name || 'Produto')} — Baratão dos Esportes</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0;-webkit-font-smoothing:antialiased}
  body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f5f5f7;color:#1d1d1f;line-height:1.5}
  .container{max-width:680px;margin:0 auto;padding:16px;}
  .header{background:linear-gradient(135deg,${RED},${AMBER});color:white;padding:16px 20px;border-radius:14px;margin-bottom:14px;text-align:center;box-shadow:0 8px 24px rgba(209,26,26,0.25);}
  .header h1{font-size:18px;font-weight:800;}
  .header p{font-size:12px;opacity:0.95;margin-top:2px;}
  .card{background:white;border-radius:14px;overflow:hidden;margin-bottom:14px;box-shadow:0 4px 12px rgba(0,0,0,0.04);}
  .crsl{position:relative;width:100%;aspect-ratio:1;background:#f5f5f7;}
  .crsl img.crsl-img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;padding:12px;display:none}
  .crsl img.crsl-img.active{display:block}
  .crsl-arrow{position:absolute;top:50%;transform:translateY(-50%);width:44px;height:44px;border-radius:50%;background:rgba(255,255,255,0.95);border:1px solid #e5e5ea;color:#1d1d1f;font-size:20px;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 12px rgba(0,0,0,0.15);z-index:2;-webkit-tap-highlight-color:transparent;}
  .crsl-arrow.prev{left:10px}
  .crsl-arrow.next{right:10px}
  .crsl-counter{position:absolute;bottom:12px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,0.65);color:white;font-size:12px;font-weight:700;padding:4px 12px;border-radius:14px;z-index:2;}
  .thumbs{display:flex;gap:6px;padding:8px;overflow-x:auto;scrollbar-width:none;}
  .thumbs::-webkit-scrollbar{display:none}
  .thumb{flex-shrink:0;width:64px;height:64px;border:2px solid #e5e5ea;border-radius:8px;cursor:pointer;padding:3px;background:#f5f5f7;transition:all 0.15s;}
  .thumb.active{border-color:${RED};box-shadow:0 0 0 2px rgba(209,26,26,0.2);}
  .thumb img{width:100%;height:100%;object-fit:contain;}
  .info{padding:18px;}
  .brand{display:inline-block;padding:4px 12px;background:linear-gradient(135deg,#1d1d1f,#3a3a3c);color:white;font-size:12px;font-weight:800;border-radius:8px;letter-spacing:0.5px;}
  .price{font-size:28px;font-weight:800;color:${RED};margin-top:8px;}
  .name{font-size:20px;font-weight:700;color:#1d1d1f;line-height:1.3;margin-top:8px;}
  .sku{font-size:12px;color:#8e8e93;font-family:monospace;margin-top:6px;}
  .ref{display:inline-block;background:#ffe9c7;color:#a85d00;padding:3px 10px;border-radius:6px;font-weight:700;font-size:11px;font-family:monospace;margin-top:6px;}
  .pills{display:flex;flex-wrap:wrap;gap:6px;margin-top:14px;}
  .pill{padding:5px 10px;border-radius:8px;font-size:11px;font-weight:700;}
  .pill-type{background:#ffe9c7;color:#a85d00;}
  .pill-gender{background:#e3f2fd;color:#0066cc;}
  .pill-modality{background:#f0f0f3;color:#1d1d1f;}
  .section{padding:16px 18px;border-top:1px solid #f0f0f3;}
  .section h3{font-size:11px;color:#8e8e93;text-transform:uppercase;letter-spacing:1px;font-weight:700;margin-bottom:10px;}
  .desc{font-size:14px;color:#1d1d1f;line-height:1.6;}
  .specs{background:#fafafa;border-radius:10px;padding:14px;font-family:monospace;font-size:13px;line-height:1.6;white-space:pre-wrap;word-wrap:break-word;color:#1d1d1f;}
  .footer{text-align:center;padding:20px;color:#8e8e93;font-size:11px;}
</style>
</head>
<body>
  <div class="container">
    <div class="header"><h1>🏷️ Baratão dos Esportes</h1><p>Preço bom é aqui</p></div>

    <div class="card">
      ${photos.length ? `
        <div class="crsl" id="crsl">
          ${photos.map((u, i) => `<img class="crsl-img${i === 0 ? ' active' : ''}" data-idx="${i}" src="${esc(u)}" onerror="this.style.opacity='0.3'">`).join('')}
          ${photos.length > 1 ? `
            <button class="crsl-arrow prev" onclick="crslNav(-1)">‹</button>
            <button class="crsl-arrow next" onclick="crslNav(1)">›</button>
            <div class="crsl-counter"><span id="crsl-idx">1</span> / ${photos.length}</div>
          ` : ''}
        </div>
        ${photos.length > 1 ? `
          <div class="thumbs">
            ${photos.map((u, i) => `<button class="thumb${i === 0 ? ' active' : ''}" data-idx="${i}" onclick="crslGo(${i})"><img src="${esc(u)}" onerror="this.style.opacity='0.3'"></button>`).join('')}
          </div>
        ` : ''}
      ` : ''}
      ${p.videoUrl ? `<video controls preload="metadata" playsinline poster="${esc(p.imageUrl || '')}" src="${esc(p.videoUrl)}" style="display:block;width:100%;max-height:60vh;background:#000;border-top:1px solid #f0f0f3;"></video>` : ''}

      <div class="info">
        ${!ctx.deactivatedReason ? `<span class="brand">${esc(p.brand || 'A DEFINIR')}</span>` : ''}
        <div class="name">${esc(p.name || '?')}</div>
        <div class="price">R$ ${Number(p.price || 0).toFixed(2)}</div>
        <div class="sku">📋 ${esc(p.sku || '')}</div>
        ${ref ? `<div><span class="ref">REF: ${esc(ref)}</span></div>` : ''}
        ${(cls.type || cls.gender || cls.modality) ? `
          <div class="pills">
            ${cls.type ? `<span class="pill pill-type">${esc(cls.type)}</span>` : ''}
            ${cls.gender ? `<span class="pill pill-gender">${esc(cls.gender)}</span>` : ''}
            ${cls.modality ? `<span class="pill pill-modality">${esc(cls.modality)}</span>` : ''}
          </div>
        ` : ''}
      </div>

      ${p.shortDescription ? `<div class="section"><h3>📝 Descrição</h3><p class="desc">${esc(p.shortDescription)}</p></div>` : ''}
      ${p.longDescription ? `<div class="section"><h3>📋 Especificações</h3><div class="specs">${esc(p.longDescription)}</div></div>` : ''}
      <div class="section"><h3>📦 Tamanhos na loja Baratão${unitsBaratao ? ` · ${unitsBaratao} un.` : ''}</h3><div>${sizesHtml}</div></div>
    </div>

    <div class="footer">Baratão dos Esportes · João Pessoa - PB</div>
  </div>
  <script>
  (function(){
    const total = ${photos.length};
    if (total <= 1) return;
    let cur = 0;
    function update() {
      document.querySelectorAll('.crsl-img').forEach((el, i) => el.classList.toggle('active', i === cur));
      document.querySelectorAll('.thumb').forEach((el, i) => el.classList.toggle('active', i === cur));
      const c = document.getElementById('crsl-idx'); if (c) c.textContent = (cur + 1);
    }
    window.crslNav = function(dir) { cur = (cur + dir + total) % total; update(); };
    window.crslGo = function(idx) { cur = idx; update(); };
    let startX = 0, dx = 0;
    const crsl = document.getElementById('crsl');
    if (crsl) {
      crsl.addEventListener('touchstart', (e) => { startX = e.touches[0].clientX; dx = 0; }, { passive: true });
      crsl.addEventListener('touchmove', (e) => { dx = e.touches[0].clientX - startX; }, { passive: true });
      crsl.addEventListener('touchend', () => { if (Math.abs(dx) > 50) crslNav(dx < 0 ? 1 : -1); });
    }
    document.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') crslNav(-1);
      if (e.key === 'ArrowRight') crslNav(1);
    });
  })();
  </script>
</body>
</html>`;
    res.send(html);
  } catch (err) {
    console.error('[/b/:id] erro:', err);
    res.status(500).send('Erro ao carregar produto');
  }
});

// Painel logado do profissional (cria ofertas, alunos, cobranças)
app.get('/painel', (req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.sendFile(path.join(__dirname, '../public/painel.html'), { cacheControl: false });
});

// Card público do profissional esportivo (/pro/:slug)
app.get('/pro/:slug', (req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.sendFile(path.join(__dirname, '../public/pro.html'), { cacheControl: false });
});

// Página pública de pagamento de cobrança (/c/:token)
app.get('/c/:token', (req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.sendFile(path.join(__dirname, '../public/cobranca.html'), { cacheControl: false });
});

// ===================================================================
// APEX COMPETIÇÃO — páginas públicas server-rendered (mobile-first)
// ===================================================================

const APEX_SPORT_LABEL = {
  TENNIS: '🎾 Tênis', BEACH_TENNIS: '🏖️ Beach Tennis', PADEL: '🎾 Padel',
  FUTSAL: '⚽ Futsal', SOCCER: '⚽ Futebol', VOLLEY: '🏐 Vôlei',
  BASKETBALL: '🏀 Basquete', HANDBALL: '🤾 Handebol', TABLE_TENNIS: '🏓 Tênis de Mesa',
  OTHER: '🏅 Esporte',
};
const apexEsc = (s) =>
  String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Página pública do torneio (chave, jogos, classificação)
app.get('/t/:slug', async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    const { prisma } = require('./middleware');
    const tAccess = require('./services/tournamentAccess');
    // Liga F1: público e não listado abrem pelo link; privado (página sem login) e
    // arquivado dão o MESMO 404 de "não existe".
    const t = await tAccess.loadVisibleTournament(req, req.params.slug, {
      include: {
        categories: { include: { _count: { select: { entries: true } } } },
        _count: { select: { entries: true } },
      },
    });
    if (!t) return tAccess.sendNotFound(res, 'html');
    // Liga F3: racha não tem tabela — a página dele é a do racha (presença, times, placar)
    if (t.format === 'PICKUP') return res.redirect(302, '/racha/' + encodeURIComponent(t.slug));
    // não listado: fora de buscadores
    if (t.visibility === 'unlisted') res.set('X-Robots-Tag', 'noindex, nofollow');

    const STATUS = {
      DRAFT: ['Rascunho', '#8e8e93'], OPEN: ['Inscrições abertas', '#0a843d'],
      ONGOING: ['Em andamento', '#E5571E'], FINISHED: ['Encerrado', '#1d1d1f'],
      CANCELED: ['Cancelado', '#d70015'],
    };
    const st = STATUS[t.status] || STATUS.DRAFT;
    const fmtDate = (d) =>
      d ? new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Fortaleza' }) : '';
    const dateLine = t.startDate
      ? fmtDate(t.startDate) + (t.endDate ? ' a ' + fmtDate(t.endDate) : '')
      : '';
    const place = [t.city, t.state].filter(Boolean).join('/');
    // Club F3: botão "Inscreva-se" só quando a inscrição online está ligada
    let regOpen = false;
    try {
      const rc = await prisma.tournamentRegistrationConfig.findUnique({ where: { tournamentId: t.id }, select: { enabled: true } });
      regOpen = !!(rc && rc.enabled && ['OPEN', 'ONGOING'].includes(t.status));
    } catch (_) { regOpen = false; }

    const catData = t.categories.map((c) => ({
      id: c.id, name: c.name, entries: c._count.entries,
      matchOrder: (c.formatConfig && c.formatConfig.matchOrder) || null,
    }));
    const catJson = JSON.stringify(catData).replace(/</g, '\\u003c');

    // Mural de avisos — renderizado no servidor. Liga F5: 1ª página (20) + "Ver mais"
    // por cursor (GET /api/tournaments/:id/posts?limit=&cursor=); imagem do aviso por /media.
    const pag = require('./services/pagination');
    const postPage = await pag.findPage(prisma.tournamentPost, { where: { tournamentId: t.id, hiddenAt: null } }, pag.POST_SPEC, { limit: 20, cursor: null }); // F6: oculto fora
    const posts = postPage.items;
    for (const p of posts) p.imageUrl = await mediaStore.publicUrlFor(p.imageUrl);
    const fmtDateTime = (d) =>
      new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Fortaleza' });
    const muralHtml = posts.length
      ? '<div class="sec-h">📢 Mural de avisos</div><div id="mural">' + posts.map((p) =>
          '<div class="post" data-post-id="' + apexEsc(p.id) + '">' +
          (p.pinned ? '<span class="pin">📌 fixado</span>' : '') +
          (p.title ? '<div class="post-t">' + apexEsc(p.title) + '</div>' : '') +
          '<div class="post-b">' + apexEsc(p.body) + '</div>' +
          (p.imageUrl ? '<img class="post-img" src="' + apexEsc(p.imageUrl) + '" alt="" loading="lazy">' : '') +
          '<div class="post-d">' + apexEsc(fmtDateTime(p.createdAt)) + ' · <button type="button" class="rep-link" data-report="post" data-report-id="' + apexEsc(p.id) + '" data-testid="report-post">Denunciar</button></div>' +
          '</div>'
        ).join('') + '</div>' +
        (postPage.nextCursor ? '<button class="more-btn" type="button" id="muralMore" data-testid="mural-more" data-cursor="' + apexEsc(postPage.nextCursor) + '">Ver mais avisos</button>' : '')
      : '';
    const bannerSrc = await mediaStore.publicUrlFor(t.bannerUrl);

    // F2 — preview bonito no WhatsApp/Instagram (og:image = arte do torneio), patrocínio e deep link ?jogo=
    const origin = req.protocol + '://' + req.get('host');
    const pageUrl = origin + '/t/' + encodeURIComponent(t.slug);
    const ogDesc = [APEX_SPORT_LABEL[t.sport] || t.sport, dateLine, place, t._count.entries + ' inscritos', st[0]].filter(Boolean).join(' · ');
    const ogImg = origin + '/api/tournaments/' + encodeURIComponent(t.id) + '/arte/torneio.png?formato=og';
    let sponsors = [];
    try { sponsors = await require('./routes/tournamentMedia').listSponsors(t.id, origin, false); } catch (_) { sponsors = []; }
    const sponsorsHtml = sponsors.length
      ? '<div class="spons"><div class="sp-l">Patrocínio</div><div class="sp-row">' + sponsors.map((sp) => {
          const inner = sp.logoUrl ? '<img src="' + apexEsc(sp.logoUrl) + '" alt="' + apexEsc(sp.name) + '" loading="lazy">' : '<b>' + apexEsc(sp.name) + '</b>';
          return sp.link ? '<a href="' + apexEsc(sp.link) + '" target="_blank" rel="noopener sponsored">' + inner + '</a>' : '<span>' + inner + '</span>';
        }).join('') + '</div></div>'
      : '';
    let initMatch = null;
    if (req.query.jogo) {
      const jm = await prisma.tournamentMatch.findFirst({ where: { id: String(req.query.jogo), tournamentId: t.id }, select: { id: true, categoryId: true } });
      if (jm) initMatch = jm;
    }
    const jsStr = (v) => JSON.stringify(v).replace(/</g, '\\u003c');

    const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${apexEsc(t.name)} — Club Sports & Tennis</title>
<meta name="description" content="${apexEsc(ogDesc)}">
<link rel="canonical" href="${apexEsc(pageUrl)}">
<meta property="og:site_name" content="Club Sports & Tennis">
<meta property="og:title" content="${apexEsc(t.name)}">
<meta property="og:description" content="${apexEsc(ogDesc + ' · tabela, jogos e resultados ao vivo')}">
<meta property="og:type" content="website">
<meta property="og:url" content="${apexEsc(pageUrl)}">
<meta property="og:image" content="${apexEsc(ogImg)}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${apexEsc(t.name)}">
<meta property="og:locale" content="pt_BR">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${apexEsc(t.name)}">
<meta name="twitter:description" content="${apexEsc(ogDesc)}">
<meta name="twitter:image" content="${apexEsc(ogImg)}">
<link rel="alternate" type="text/calendar" title="Calendário de jogos" href="${apexEsc(pageUrl + '/calendario.ics')}">
<meta name="theme-color" content="#0b0e14">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Oswald:wght@500;600;700&family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style>
  *{box-sizing:border-box;margin:0;padding:0;-webkit-font-smoothing:antialiased}
  :root{--bg:#0a0d13;--card:#141924;--card2:#1b2130;--line:rgba(255,255,255,.08);--red:#E5571E;--red2:#F2763F;--gold:#f5c542;--txt:#eef1f6;--mut:#8b94a7;--green:#28c76f}
  html,body{background:var(--bg)}
  body{font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:var(--txt);line-height:1.5;padding-bottom:calc(env(safe-area-inset-bottom) + 20px);background:
    radial-gradient(1200px 500px at 50% -120px,rgba(229,87,30,.22),transparent 60%),
    radial-gradient(900px 400px at 100% 10%,rgba(245,197,66,.08),transparent 55%),
    var(--bg)}
  .container{max-width:560px;margin:0 auto;padding:16px}
  /* HERO */
  .hero{position:relative;background:linear-gradient(180deg,#0e1420,#0a0d13);border:1px solid var(--line);border-radius:22px;padding:22px 18px 20px;text-align:center;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,.5)}
  .hero:before{content:"";position:absolute;inset:0;background:radial-gradient(400px 220px at 50% 0,rgba(229,87,30,.28),transparent 70%);pointer-events:none}
  .hero .logo{width:62%;max-width:230px;height:auto;filter:drop-shadow(0 10px 26px rgba(0,0,0,.6));position:relative}
  .hero h1{font-family:'Oswald',sans-serif;font-weight:700;font-size:30px;line-height:1.02;letter-spacing:.5px;text-transform:uppercase;margin-top:14px;position:relative;text-shadow:0 2px 14px rgba(0,0,0,.5)}
  .badge{position:relative;display:inline-flex;align-items:center;gap:6px;background:${st[1]};color:#fff;font-size:11px;font-weight:800;padding:5px 12px;border-radius:999px;text-transform:uppercase;letter-spacing:1px;box-shadow:0 4px 14px rgba(0,0,0,.35)}
  .badge .bdot{width:7px;height:7px;border-radius:50%;background:#fff;opacity:.9}
  .chips{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-top:14px;position:relative}
  .chip{display:inline-flex;align-items:center;gap:6px;background:var(--card2);border:1px solid var(--line);color:var(--txt);font-size:12.5px;font-weight:600;padding:7px 12px;border-radius:999px}
  .chip b{color:var(--gold);font-weight:800}
  .prize{margin-top:14px;background:linear-gradient(90deg,rgba(245,197,66,.16),rgba(245,197,66,.05));border:1px solid rgba(245,197,66,.3);color:var(--gold);border-radius:12px;padding:11px 14px;font-size:13px;font-weight:700;position:relative}
  .about{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px 16px;color:#c9d0dc;font-size:14px}
  /* CATS */
  .cats{display:flex;flex-wrap:wrap;gap:9px;padding:18px 2px 6px}
  .cats::-webkit-scrollbar{display:none}
  .cat{flex-shrink:0;border:1px solid var(--line);background:var(--card);color:var(--txt);font-family:'Oswald',sans-serif;font-size:15px;font-weight:600;letter-spacing:.5px;padding:9px 16px;border-radius:12px;cursor:pointer;-webkit-tap-highlight-color:transparent;display:flex;align-items:center;gap:7px;transition:.15s}
  .cat.active{border-color:transparent;color:#fff;background:linear-gradient(135deg,var(--red),#B8410F);box-shadow:0 8px 20px rgba(229,87,30,.35)}
  .cat .cnt{background:rgba(255,255,255,.08);color:var(--mut);font-size:11px;font-weight:700;padding:1px 8px;border-radius:7px}
  .cat.active .cnt{background:rgba(0,0,0,.25);color:#fff}
  .views{display:flex;gap:5px;margin:14px 2px 4px;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:4px;overflow-x:auto;-webkit-overflow-scrolling:touch}
  .views::-webkit-scrollbar{display:none}
  .vtab{flex:1 1 auto;white-space:nowrap;border:none;background:transparent;color:var(--mut);font-family:'Oswald',sans-serif;font-size:12px;font-weight:600;letter-spacing:.3px;text-transform:uppercase;padding:9px 9px;border-radius:9px;cursor:pointer;-webkit-tap-highlight-color:transparent;transition:.15s}
  .vtab.active{background:linear-gradient(135deg,var(--red),#B8410F);color:#fff;box-shadow:0 4px 12px rgba(229,87,30,.3)}
  /* card do campeão (mata-mata) */
  .bchamp{margin:6px 0 4px;background:linear-gradient(135deg,rgba(247,181,0,.16),rgba(229,87,30,.1));border:1px solid var(--gold);border-radius:12px;padding:12px;display:flex;align-items:center;gap:12px}
  .bchamp .tb.big{width:38px;height:38px}
  .bchamp-t{display:flex;flex-direction:column;line-height:1.2}
  .bchamp-l{font-size:11px;color:var(--gold);text-transform:uppercase;letter-spacing:.5px;font-weight:700}
  .bchamp-n{font-family:'Oswald',sans-serif;font-size:18px;font-weight:600;color:#fff}
  .sec-h{font-family:'Oswald',sans-serif;font-size:15px;color:#fff;text-transform:uppercase;letter-spacing:1.5px;font-weight:600;margin:24px 2px 12px;display:flex;align-items:center;gap:9px}
  .views+#catbody .sec-h:first-child,.views~#catbody>.sec-h:first-child{margin-top:16px}
  .sec-h:before{content:"";width:4px;height:17px;background:linear-gradient(var(--red),var(--gold));border-radius:3px;display:inline-block}
  .grp-h{font-family:'Oswald',sans-serif;font-size:16px;font-weight:600;letter-spacing:1px;text-transform:uppercase;color:var(--gold);margin:20px 2px 10px;padding-left:10px;border-left:3px solid var(--red)}
  .stbar{margin:16px 0 4px}
  .stteam{width:100%;min-height:44px;background:var(--card);color:#fff;border:1px solid var(--line);border-radius:12px;padding:0 14px;font-family:'Chakra Petch',sans-serif;font-size:14px;font-weight:600;-webkit-appearance:none;appearance:none;background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%23c9a24a' stroke-width='3'><path d='M6 9l6 6 6-6'/></svg>");background-repeat:no-repeat;background-position:right 14px center}
  .rnd{margin-bottom:16px}
  .mt-grp{font-size:10.5px;font-weight:800;color:var(--gold);text-transform:uppercase;letter-spacing:1.5px;margin:10px 2px 5px}
  .rnd-h{font-size:11px;font-weight:800;color:var(--mut);text-transform:uppercase;letter-spacing:1.5px;margin:0 2px 9px}
  /* MATCH CARD */
  .mt{background:linear-gradient(180deg,var(--card),#10141d);border:1px solid var(--line);border-radius:16px;padding:0;margin-bottom:11px;overflow:hidden;box-shadow:0 6px 18px rgba(0,0,0,.3)}
  .mt.is-live{border-color:rgba(229,87,30,.5);box-shadow:0 0 0 1px rgba(229,87,30,.3),0 6px 20px rgba(229,87,30,.18)}
  .sched{display:flex;align-items:center;gap:8px;font-size:11.5px;color:var(--mut);font-weight:600;padding:10px 14px;background:rgba(255,255,255,.02);border-bottom:1px solid var(--line);letter-spacing:.2px}
  .tb{flex-shrink:0;width:34px;height:34px;border-radius:9px;display:flex;align-items:center;justify-content:center;font-family:'Oswald',sans-serif;font-weight:700;font-size:13px;color:#fff;letter-spacing:.3px;background:linear-gradient(135deg,hsl(var(--h,220),55%,44%),hsl(var(--h,220),60%,26%));box-shadow:inset 0 0 0 1px rgba(255,255,255,.14)}
  /* confronto HORIZONTAL: time × placar × time */
  .confront{display:flex;align-items:flex-start;gap:8px;padding:16px 10px 15px}
  .side{flex:1 1 0;min-width:0;display:flex;flex-direction:column;align-items:center;gap:9px;text-align:center}
  .tb.big{width:48px;height:48px;border-radius:13px;font-size:17px}
  .sn{font-size:13px;font-weight:700;color:#cfd6e2;line-height:1.2;word-break:break-word;max-width:100%}
  .sn.win{color:#fff}
  .sn.win:after{content:" ✓";color:var(--green)}
  img.tb.big.logo{object-fit:contain;background:transparent;box-shadow:none;padding:0}
  .tb.big.tbd{background:rgba(255,255,255,.05);box-shadow:inset 0 0 0 1px var(--line);color:var(--mut);font-weight:700}
  .sn.tbd{color:var(--mut);font-weight:600;font-size:12px}
  .score{flex:0 0 auto;min-width:82px;display:flex;align-items:center;justify-content:center;gap:7px;padding-top:12px}
  .score .sc{font-family:'Oswald',sans-serif;font-weight:700;font-size:31px;line-height:1;color:#fff}
  .score .sc.w{color:var(--gold)}
  .score .x{color:var(--mut);font-size:15px;font-weight:600}
  .score .vs{font-family:'Oswald',sans-serif;font-weight:600;font-size:15px;color:var(--mut);letter-spacing:1.5px;border:1px solid var(--line);padding:7px 11px;border-radius:9px}
  .score .vs.lv{color:var(--red2);border-color:rgba(229,87,30,.45)}
  .liverow{display:flex;align-items:center;gap:8px;padding:9px 14px;background:rgba(229,87,30,.08);border-top:1px solid var(--line)}
  .livebadge{display:inline-flex;align-items:center;gap:6px;background:#DC2626;color:#fff;font-size:10px;font-weight:900;padding:4px 9px;border-radius:7px;text-transform:uppercase;letter-spacing:.7px}
  .livebadge .dot{width:7px;height:7px;border-radius:50%;background:#fff;animation:lp 1.1s infinite}
  @keyframes lp{0%,100%{opacity:1}50%{opacity:.2}}
  .livesets{font-family:'Oswald',sans-serif;font-size:15px;font-weight:700;color:#fff;letter-spacing:.5px}
  .sumula{font-size:11.5px;color:var(--mut);font-weight:600;padding:8px 14px;background:rgba(255,255,255,.02);border-top:1px solid var(--line);letter-spacing:.3px}
  /* TABLES */
  .tbl{width:100%;background:var(--card);border:1px solid var(--line);border-radius:14px;overflow:hidden;border-collapse:separate;border-spacing:0;font-size:13px;margin-bottom:12px}
  .tbl th{background:#0e1420;color:var(--gold);font-family:'Oswald',sans-serif;font-size:11px;font-weight:600;letter-spacing:.8px;text-transform:uppercase;padding:11px 4px;text-align:center}
  .tbl td{padding:11px 4px;text-align:center;border-top:1px solid var(--line);color:#cfd6e2;font-weight:600}
  .tbl tbody tr:nth-child(odd) td{background:rgba(255,255,255,.015)}
  .tbl .tl{text-align:left;font-weight:700;color:#fff;padding-left:12px}
  .tbl th.tl{text-align:left;padding-left:12px}
  .tbl tr.q td:first-child{box-shadow:inset 3px 0 0 var(--green)}
  .tbl tr.q td:first-child{color:var(--green);font-weight:800}
  .tbl td b{color:#fff}
  .tlogo{width:19px;height:19px;object-fit:contain;vertical-align:middle;margin-right:7px}
  .pos{display:inline-flex;align-items:center;justify-content:center;min-width:20px}
  .empty{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:30px 16px;text-align:center;color:var(--mut);font-size:14px}
  .post{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:13px 15px;margin-bottom:9px}
  .pin{display:inline-block;background:rgba(245,197,66,.16);color:var(--gold);font-size:10px;font-weight:800;padding:3px 9px;border-radius:7px;text-transform:uppercase;letter-spacing:.4px;margin-bottom:7px}
  .post-t{font-weight:800;font-size:15px;margin-bottom:3px;color:#fff}
  .post-b{font-size:14px;white-space:pre-wrap;color:#c9d0dc}
  .post-d{font-size:11px;color:var(--mut);margin-top:7px}
  .rep-link{background:none;border:0;color:var(--mut);font-weight:600;font-size:11px;font-family:inherit;text-decoration:underline;cursor:pointer;min-height:44px;min-width:44px;padding:0 4px;display:inline-flex;align-items:center;vertical-align:middle}
  .post-img{display:block;max-width:100%;max-height:420px;border-radius:10px;margin-top:9px;object-fit:contain}
  .more-btn{display:block;width:100%;min-height:44px;margin:4px 0 12px;border-radius:12px;border:1px solid var(--line);background:var(--card);color:#fff;font-weight:800;font-size:14px;cursor:pointer}
  .footer{text-align:center;padding:26px 16px;color:var(--mut);font-size:11px;letter-spacing:.3px}
  .regcta{display:inline-flex;align-items:center;justify-content:center;min-height:46px;margin-top:16px;padding:0 26px;border-radius:999px;background:#E5571E;color:#fff;font-weight:800;text-decoration:none;letter-spacing:.2px}
  /* F2 — barra de mídia, ao vivo lance a lance, patrocínio */
  .acts{display:flex;gap:8px;overflow-x:auto;padding:14px 2px 2px;-webkit-overflow-scrolling:touch}
  .acts::-webkit-scrollbar{display:none}
  .act{flex-shrink:0;display:inline-flex;align-items:center;gap:7px;min-height:44px;padding:0 15px;border-radius:12px;border:1px solid var(--line);background:var(--card);color:#fff;font-family:'Oswald',sans-serif;font-size:13.5px;font-weight:600;letter-spacing:.4px;text-transform:uppercase;cursor:pointer;text-decoration:none;-webkit-tap-highlight-color:transparent}
  .act.pri{background:linear-gradient(135deg,var(--red),#B8410F);border-color:transparent;box-shadow:0 6px 16px rgba(229,87,30,.3)}
  .act svg{width:17px;height:17px}
  /* Liga F4 — "Criar minha liga" (convite para quem chegou pelo link virar organizador) */
  .cta-liga{display:flex;align-items:center;gap:12px;margin-top:26px;padding:16px;border-radius:18px;background:linear-gradient(135deg,rgba(229,87,30,.18),rgba(229,87,30,.05));border:1px solid rgba(229,87,30,.35)}
  .cta-liga div{flex:1;min-width:0}
  .cta-liga b{display:block;font-family:'Oswald',sans-serif;font-size:17px;letter-spacing:.3px;text-transform:uppercase}
  .cta-liga span{display:block;color:var(--mut);font-size:13px;margin-top:2px}
  .cta-btn{flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:0 18px;border-radius:14px;background:var(--red);color:#fff;font-family:'Oswald',sans-serif;font-weight:700;font-size:14px;letter-spacing:.4px;text-transform:uppercase;text-decoration:none}
  .tlv{padding:9px 14px 11px;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:5px;background:rgba(255,255,255,.015)}
  .tle{display:flex;align-items:center;gap:8px;font-size:12.5px;color:#cfd6e2;font-weight:600}
  .tle.a{flex-direction:row-reverse;text-align:right}
  .tle b{color:var(--gold);font-weight:800;min-width:26px}
  .tle .gi{width:9px;height:9px;border-radius:50%;background:var(--red);flex-shrink:0}
  .tle .ki{width:8px;height:11px;border-radius:2px;background:#FACC15;flex-shrink:0}
  .tle .ki.r{background:#DC2626}
  .mt-acts{display:flex;justify-content:flex-end;gap:6px;padding:8px 10px;border-top:1px solid var(--line)}
  .mini{min-height:36px;padding:0 12px;border-radius:10px;border:1px solid var(--line);background:transparent;color:var(--mut);font-family:'Oswald',sans-serif;font-size:12px;font-weight:600;letter-spacing:.4px;text-transform:uppercase;cursor:pointer;display:inline-flex;align-items:center;gap:6px}
  .mini:active{background:rgba(255,255,255,.06)}
  .view-art{display:flex;justify-content:flex-end;margin:12px 2px -4px}
  .mt.hl{animation:hl 2.4s ease}
  @keyframes hl{0%,60%{box-shadow:0 0 0 3px var(--red)}100%{box-shadow:0 6px 18px rgba(0,0,0,.3)}}
  .flash{animation:fl 1.2s ease}
  @keyframes fl{0%{color:var(--gold);transform:scale(1.25)}100%{transform:none}}
  .spons{margin-top:26px;text-align:center}
  .sp-l{font-family:'Oswald',sans-serif;color:var(--mut);font-size:12px;letter-spacing:2px;text-transform:uppercase;margin-bottom:10px}
  .sp-row{display:flex;flex-wrap:wrap;gap:10px;justify-content:center}
  .sp-row a,.sp-row span{background:#fff;border-radius:12px;height:58px;min-width:96px;padding:6px 14px;display:inline-flex;align-items:center;justify-content:center;text-decoration:none}
  .sp-row img{max-height:44px;max-width:130px;object-fit:contain}
  .sp-row b{color:#0b0e14;font-family:'Oswald',sans-serif;font-size:15px;text-transform:uppercase}
  .livedot{display:inline-block;width:8px;height:8px;border-radius:50%;background:#28c76f;margin-right:6px;vertical-align:middle}
</style>
</head>
<body>
  <div class="container">
    <div class="hero">
      ${bannerSrc ? '<img class="logo" src="' + apexEsc(bannerSrc) + '" alt="' + apexEsc(t.name) + '">' : ''}
      <div style="margin-top:14px"><span class="badge"><span class="bdot"></span>${apexEsc(st[0])}</span></div>
      <h1>${apexEsc(t.name)}</h1>
      <div class="chips">
        <span class="chip">⚽ ${apexEsc(APEX_SPORT_LABEL[t.sport] || t.sport)}</span>
        ${t.isDoubles ? '<span class="chip">👥 Duplas</span>' : ''}
        ${dateLine ? '<span class="chip">📅 ' + apexEsc(dateLine) + '</span>' : ''}
        ${place ? '<span class="chip">📍 ' + apexEsc(place) + '</span>' : ''}
        <span class="chip"><b>${t._count.entries}</b> inscritos</span>
      </div>
      ${t.prizeDescription ? '<div class="prize">🏆 ' + apexEsc(t.prizeDescription) + '</div>' : ''}
      ${regOpen ? '<a class="regcta" href="/t/' + apexEsc(t.slug) + '/inscricao">Inscreva-se</a>' : ''}
    </div>

    <div class="acts" id="acts">
      <button class="act pri" type="button" data-m="share"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>Compartilhar</button>
      ${require('./services/clubIdentity').isExcludedSlug(t.slug) ? '' : `<button class="act" type="button" data-m="join" data-testid="join-btn"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/></svg>Entrar num time</button>`}
      <button class="act" type="button" data-m="artes"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/></svg>Artes</button>
      <button class="act" type="button" data-m="cal"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>Calendário</button>
      <button class="act" type="button" data-m="qr"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/></svg>QR code</button>
      <a class="act" href="/t/${apexEsc(t.slug)}/telao" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="13" rx="2"/><path d="M8 21h8M12 18v3"/></svg>Telão</a>
      <button class="act" type="button" data-m="embed"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 18l6-6-6-6M8 6l-6 6 6 6"/></svg>Incorporar</button>
    </div>

    ${muralHtml}

    <div class="cats" id="cats"></div>
    <div class="views" id="views"></div>
    <div id="catbody"></div>

    ${sponsorsHtml}

    <div class="cta-liga"><div><b>Organize o seu campeonato</b><span>Tabela, súmula e ao vivo no celular em 2 minutos.</span></div><a class="cta-btn" href="/criar-liga" data-testid="criar-liga">Criar minha liga</a></div>

    <div class="footer"><span class="livedot" id="livedot" style="display:none" title="ao vivo conectado"></span>${PUBLIC_DOMAIN} · Club Sports &amp; Tennis · <button type="button" class="rep-link" data-report="tournament" data-testid="report-open">Denunciar</button></div>
  </div>
<script src="/club/live-sse.js"></script>
<script src="/club/torneio-midia.js"></script>
<script src="/club/denunciar.js"></script>
<script>
(function(){
  var TID = ${JSON.stringify(t.id)};
  // Liga F6: "Denunciar" (rodapé e cada aviso) → folha de baixo
  if(window.ClubReport) ClubReport.bind({tournamentId:TID,tournamentName:${jsStr(t.name)},hasBanner:${bannerSrc ? 'true' : 'false'}});
  var SLUG = ${jsStr(t.slug)};
  var TNAME = ${jsStr(t.name)};
  var INIT = ${jsStr(initMatch)};
  var CATS = ${catJson};
  var elTabs = document.getElementById('cats');
  var elViews = document.getElementById('views');
  var elBody = document.getElementById('catbody');
  var VIEW = 'jogos', DATA = null, CURID = null, STATS_TEAM = '';
  var VIEWS = [['jogos','Jogos'],['tabela','Classificação'],['mata','Mata-mata'],['stats','Estatísticas']];
  var STAGE = {FINAL:'Final',THIRD:'Disputa de 3º lugar',SEMI:'Semifinais',QUARTER:'Quartas de final',RO16:'Oitavas de final',RO32:'16-avos',RO64:'32-avos',FINAL_RESET:'Final — jogo extra (reset)'};
  // Fases de TABELA (aba Jogos): grupos, pontos corridos, suíço e americano. O resto é mata-mata.
  var REG={LEAGUE:1,GROUP:1,SWISS:1,AMERICANO:1};
  function esc(s){s=(s==null?'':''+s);return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
  function ini(s){s=(s==null?'':''+s).replace(/[^0-9A-Za-zÀ-ÿ ]/g,' ').trim();var p=s.split(/\\s+/);var a=(p[0]||'?').charAt(0);var b=(p[1]||'').charAt(0);return ((a+b).toUpperCase())||'?';}
  function hue(s){var h=0;s=(s==null?'':''+s);for(var i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))>>>0;return h%360;}
  function crest(entry){
    if(entry.logoUrl) return '<img class="tb big logo" src="'+esc(entry.logoUrl)+'" alt="">';
    // Liga F2: sem escudo, o selo usa as CORES do clube (quando o time tem clube)
    var pc=/^#[0-9A-Fa-f]{6}$/.test(entry.primaryColor||'')?entry.primaryColor:'';
    var sc=/^#[0-9A-Fa-f]{6}$/.test(entry.secondaryColor||'')?entry.secondaryColor:'#fff';
    return '<span class="tb big" style="'+(pc?'background:'+pc+';color:'+sc:'--h:'+hue(entry.name))+'">'+ini(entry.name)+'</span>';
  }
  function sideEl(entry,label,win){
    if(!entry){var t=label||'A definir';return '<div class="side"><span class="tb big tbd">?</span><span class="sn tbd">'+esc(t)+'</span></div>';}
    return '<div class="side">'+crest(entry)+'<span class="sn'+(win?' win':'')+'">'+esc(entry.name)+'</span></div>';
  }
  function fmtWhen(d){try{var s=new Date(d).toLocaleString('pt-BR',{weekday:'short',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'America/Fortaleza'});return s.charAt(0).toUpperCase()+s.slice(1);}catch(e){return '';}}
  function matchHtml(m){
    var h=m.homeEntry?m.homeEntry.name:'A definir';
    var a=m.awayEntry?m.awayEntry.name:'A definir';
    var whenStr=m.scheduledAt?fmtWhen(m.scheduledAt):'';
    var locStr=m.location||'';
    var schedLine=(whenStr||locStr)?'<div class="sched">'+(whenStr?'📅 '+esc(whenStr):'')+(locStr?(whenStr?'  ·  ':'')+'📍 '+esc(locStr):'')+'</div>':'';
    var done=(m.status==='FINISHED'||m.status==='WALKOVER');
    var live=(m.status==='LIVE');
    var hs=done&&m.homeScore!=null?m.homeScore:'';
    var as=done&&m.awayScore!=null?m.awayScore:'';
    var liveSc=live&&m.liveScore&&!(m.liveState&&m.liveState.sets&&m.liveState.sets.length);
    var hw=m.winnerEntryId&&m.homeEntry&&m.winnerEntryId===m.homeEntry.id;
    var aw=m.winnerEntryId&&m.awayEntry&&m.winnerEntryId===m.awayEntry.id;
    var setsStr='';
    if(live&&m.liveState&&m.liveState.sets&&m.liveState.sets.length){
      setsStr=m.liveState.sets.map(function(s){return (s.h!=null?s.h:0)+'-'+(s.a!=null?s.a:0);}).join('  ');
    }
    var sumula=(done&&m.games&&m.games.length)?m.games.map(function(s){return s.homeGames+'-'+s.awayGames;}).join('  '):'';
    var pen=(done&&m.decidedByPenalties&&m.homePenalties!=null&&m.awayPenalties!=null)?'<div class="sumula">🥅 Pênaltis '+esc(m.homePenalties)+'–'+esc(m.awayPenalties)+'</div>':'';
    var ctr = done
      ? '<span class="sc'+(hw?' w':'')+'">'+esc(hs)+'</span><span class="x">×</span><span class="sc'+(aw?' w':'')+'">'+esc(as)+'</span>'
      : (liveSc
        ? '<span class="sc" data-sc="h">'+esc(m.liveScore.home)+'</span><span class="x">×</span><span class="sc" data-sc="a">'+esc(m.liveScore.away)+'</span>'
        : '<span class="vs'+(live?' lv':'')+'">VS</span>');
    var tl=(m.timeline||[]);
    var tlHtml='';
    if((live||done)&&tl.length){
      tlHtml='<div class="tlv">'+tl.slice().reverse().slice(0,live?8:12).map(function(e){
        var sc=e.type==='GOAL'||e.type==='SET'||/^PT[123]$/.test(e.type);
        var ic=sc?'<span class="gi"></span>':'<span class="ki'+(e.type==='RED'?' r':'')+'"></span>';
        var who=(e.number!=null?e.number+' ':'')+(e.player||(e.type==='GOAL'?'Gol':e.type==='SET'?'Set':/^PT/.test(e.type)?('+'+e.type.slice(2)):'Cartão'));
        return '<div class="tle'+(e.side==='away'?' a':'')+'">'+ic+'<b>'+(e.minute!=null?esc(e.minute)+"'":'')+'</b><span>'+esc(who)+'</span></div>';
      }).join('')+'</div>';
    }
    var canArt=(done||live)?(m.homeEntry&&m.awayEntry):(m.homeEntry||m.awayEntry);
    var acts='<div class="mt-acts">'+(canArt?'<button class="mini" type="button" data-art="'+((done||live)?'resultado':'proximo')+'" data-mid="'+esc(m.id)+'">Arte</button>':'')+'<button class="mini" type="button" data-qrm="'+esc(m.id)+'">QR</button></div>';
    return '<div class="mt'+(live?' is-live':'')+'" id="m-'+esc(m.id)+'">'
      +schedLine
      +'<div class="confront">'
      +sideEl(m.homeEntry, m.homeSourceLabel, hw)
      +'<div class="score">'+ctr+'</div>'
      +sideEl(m.awayEntry, m.awaySourceLabel, aw)
      +'</div>'
      +pen
      +(sumula?'<div class="sumula">📋 '+esc(sumula)+'</div>':(m.status==='WALKOVER'?'<div class="sumula">W.O.</div>':''))
      +(live?'<div class="liverow"><span class="livebadge"><span class="dot"></span>Ao vivo</span><span class="livesets">'+esc(setsStr)+'</span></div>':'')
      +tlHtml
      +acts
      +'</div>';
  }
  function renderRoundBlocks(matches,showGroup){
    var groups={},order=[];
    matches.forEach(function(m){var k=REG[m.stage]?('R'+m.round):((m.stage==='WB'||m.stage==='LB')?(m.stage+m.round):m.stage);if(!groups[k]){groups[k]=[];order.push(k);}groups[k].push(m);});
    var html='';
    var lbBase=null;
    order.forEach(function(k){
      var ms=groups[k];var label=STAGE[k]||('Rodada '+ms[0].round);
      if(ms[0].stage==='WB')label='Chave dos vencedores — rodada '+ms[0].round;
      if(ms[0].stage==='LB'){if(lbBase==null)lbBase=ms[0].round-1;label='Chave dos perdedores — rodada '+(ms[0].round-lbBase);}
      html+='<div class="rnd"><div class="rnd-h">'+esc(label)+'</div>';
      ms.forEach(function(m){html+=(showGroup&&m.groupName?'<div class="mt-grp">Grupo '+esc(m.groupName)+'</div>':'')+matchHtml(m);});
      html+='</div>';
    });
    return html;
  }
  // Jogos = SÓ fase regular (grupos / pontos corridos). O mata-mata fica na aba Mata-mata (dono 2026-11-09).
  function renderMatches(matches){
    if(!matches.length) return '<div class="empty">Chave ainda não gerada.</div>';
    var reg=matches.filter(function(m){return !!REG[m.stage];});
    if(!reg.length) return '<div class="empty" style="padding:16px">Os jogos da fase de grupos aparecem aqui. O mata-mata está na aba <b>Mata-mata</b>.</div>';
    var groupM=reg.filter(function(m){return m.stage==='GROUP';});
    var leagueM=reg.filter(function(m){return m.stage!=='GROUP';});
    var html='';
    if(groupM.length){
      // Ordem escolhida pelo organizador (Regras da categoria, 17/12):
      // INTERLEAVED (padrão) = rodada por rodada, A,B,C,A,B,C · BLOCKS = rodada por rodada, A,A,B,B,C,C · BY_GROUP = grupo inteiro
      var order=(curCat().matchOrder)||'INTERLEAVED';
      var gn=function(m){return String(m.groupName||'');};
      if(order==='BY_GROUP'){
        var byG={},go=[];
        groupM.forEach(function(m){var g=m.groupName||'?';if(!byG[g]){byG[g]=[];go.push(g);}byG[g].push(m);});
        go.sort();
        go.forEach(function(g){html+='<div class="grp-h">Grupo '+esc(g)+'</div>'+renderRoundBlocks(byG[g]);});
      }else{
        var gset={};groupM.forEach(function(m){gset[m.groupName||'?']=1;});
        var multi=Object.keys(gset).length>1;
        var sortedG=groupM.slice().sort(order==='BLOCKS'
          ?function(x,y){return (x.round-y.round)||gn(x).localeCompare(gn(y))||((x.ordering||0)-(y.ordering||0));}
          :function(x,y){return (x.round-y.round)||((x.ordering||0)-(y.ordering||0))||gn(x).localeCompare(gn(y));});
        html+=renderRoundBlocks(sortedG,multi);
      }
    }
    if(leagueM.length) html+=renderRoundBlocks(leagueM);
    return html;
  }
  function stdTableHtml(rows){
    var body=rows.map(function(s,i){
      var nm=s.entry?s.entry.name:'?';
      var lg=s.entry&&s.entry.logoUrl?'<img class="tlogo" src="'+esc(s.entry.logoUrl)+'">':'';
      return '<tr'+(i<2?' class="q"':'')+'><td>'+(s.rank||i+1)+'</td><td class="tl">'+lg+esc(nm)+'</td><td>'+s.played+'</td><td>'+s.won+'</td><td>'+s.drawn+'</td><td>'+s.lost+'</td><td>'+(s.scoreFor-s.scoreAgainst)+'</td><td><b>'+s.points+'</b></td></tr>';
    }).join('');
    return '<table class="tbl" style="margin-bottom:10px"><thead><tr><th>#</th><th class="tl">Equipe</th><th>J</th><th>V</th><th>E</th><th>D</th><th>SG</th><th>Pts</th></tr></thead><tbody>'+body+'</tbody></table>';
  }
  function renderStandings(stand){
    if(!stand.length) return '';
    var byG={},order=[];
    stand.forEach(function(s){var g=s.groupName||'_';if(!byG[g]){byG[g]=[];order.push(g);}byG[g].push(s);});
    order.sort();
    return order.map(function(g){
      return (g!=='_'?'<div class="grp-h">Grupo '+esc(g)+'</div>':'')+stdTableHtml(byG[g]);
    }).join('');
  }
  function rankTable(rows, kind){
    if(!rows||!rows.length) return '';
    if(STATS_TEAM) rows=rows.filter(function(r){return r.entryId===STATS_TEAM;});
    var top=rows.filter(function(r){return (kind==='cards'?(r.yellow+r.red):(kind==='assists'?r.assists:r.goals))>0;}).slice(0,10);
    if(!top.length) return '';
    var MED=['🥇','🥈','🥉'];
    var pos=function(i){return '<td class="pos">'+(i<3?MED[i]:(i+1))+'</td>';};
    var nm=function(r){return esc((r.number!=null?r.number+' ':'')+r.name);};
    var tm=function(r){return '<td style="text-align:left;color:#8e8e93">'+esc(r.team||'')+'</td>';};
    var av=function(v){return (v==null?'—':(Math.round(v*100)/100).toString().replace('.',','));};
    var head,body;
    if(kind==='cards'){
      head='<th>J</th><th>🟨</th><th>🟥</th>';
      body=top.map(function(r,i){return '<tr>'+pos(i)+'<td class="tl">'+nm(r)+'</td>'+tm(r)+'<td>'+(r.games||0)+'</td><td>'+r.yellow+'</td><td>'+r.red+'</td></tr>';}).join('');
    }else{
      var col=kind==='assists'?'assists':'goals', label=kind==='assists'?'A':'G';
      head='<th>J</th><th>'+label+'</th><th>Méd</th>';
      body=top.map(function(r,i){return '<tr>'+pos(i)+'<td class="tl">'+nm(r)+'</td>'+tm(r)+'<td>'+(r.games||0)+'</td><td><b>'+r[col]+'</b></td><td>'+av(r.avg)+'</td></tr>';}).join('');
    }
    return '<table class="tbl" style="margin-bottom:10px"><thead><tr><th>#</th><th class="tl">Jogador</th><th class="tl">Equipe</th>'+head+'</tr></thead><tbody>'+body+'</tbody></table>';
  }
  // Times presentes nos rankings (pro filtro da aba Estatísticas), únicos por entryId.
  function statsTeams(){
    var seen={},out=[];
    ['scorers','assists','cards'].forEach(function(k){
      (DATA&&DATA[k]||[]).forEach(function(r){ if(r.entryId&&!seen[r.entryId]){seen[r.entryId]=1;out.push({id:r.entryId,name:r.team||''});} });
    });
    out.sort(function(a,b){return String(a.name).localeCompare(String(b.name));});
    return out;
  }
  function teamFilterHtml(){
    var ts=statsTeams();
    if(ts.length<2) return '';
    var opts='<option value="">Todos os times</option>'+ts.map(function(t){return '<option value="'+esc(t.id)+'"'+(t.id===STATS_TEAM?' selected':'')+'>'+esc(t.name)+'</option>';}).join('');
    return '<select id="stTeam" class="stteam">'+opts+'</select>';
  }
  function teamStatTable(stand, kind){
    var map={},arr=[];
    stand.forEach(function(s){ if(!s.entry)return; var id=s.entry.id||s.entry.name; if(!map[id]){map[id]={entry:s.entry,gf:0,ga:0,pl:0};arr.push(map[id]);} map[id].gf+=(s.scoreFor||0);map[id].ga+=(s.scoreAgainst||0);map[id].pl+=(s.played||0); });
    var played=arr.filter(function(x){return x.pl>0;});
    if(!played.length) return '';
    var val=kind==='defense'?function(x){return x.ga;}:function(x){return x.gf;};
    played.sort(function(a,b){return kind==='defense'?(val(a)-val(b)||a.gf-b.gf):(val(b)-val(a)||a.ga-b.ga);});
    var MED=['🥇','🥈','🥉'];
    var body=played.slice(0,10).map(function(x,i){
      var lg=x.entry.logoUrl?'<img class="tlogo" src="'+esc(x.entry.logoUrl)+'">':'';
      return '<tr><td class="pos">'+(i<3?MED[i]:(i+1))+'</td><td class="tl">'+lg+esc(x.entry.name)+'</td><td>'+x.pl+'</td><td><b>'+val(x)+'</b></td></tr>';
    }).join('');
    return '<table class="tbl" style="margin-bottom:10px"><thead><tr><th>#</th><th class="tl">Equipe</th><th>J</th><th>'+(kind==='defense'?'GC':'GP')+'</th></tr></thead><tbody>'+body+'</tbody></table>';
  }
  // Mata-mata: MESMOS cards do Jogos (com data/ginásio/placar), isolados só no mata-mata,
  // ordenados por fase (…→Semifinais→3º lugar→Final) + card do Campeão quando a final encerra.
  function renderBracket(matches){
    var ko=matches.filter(function(m){return !REG[m.stage]&&!(m.stage==='FINAL_RESET'&&m.status==='CANCELED');});
    if(!ko.length) return ek('O mata-mata (semifinais e final) aparece aqui quando a fase de grupos terminar.');
    var SO={WB:0.5,LB:0.6,RO128:1,RO64:2,RO32:3,RO16:4,QUARTER:5,SEMI:6,THIRD:7,FINAL:8,FINAL_RESET:8.5};
    var sorted=ko.slice().sort(function(a,b){return (SO[a.stage]||9)-(SO[b.stage]||9)||(a.round||0)-(b.round||0)||(a.ordering||0)-(b.ordering||0);});
    var html=renderRoundBlocks(sorted);
    var finM=ko.filter(function(m){return m.stage==='FINAL_RESET'&&(m.status==='FINISHED'||m.status==='WALKOVER');})[0]||ko.filter(function(m){return m.stage==='FINAL';}).sort(function(a,b){return (a.ordering||0)-(b.ordering||0);})[0];
    if(finM&&finM.stage==='FINAL'&&ko.some(function(m){return m.stage==='FINAL_RESET'&&m.status!=='CANCELED'&&m.status!=='FINISHED'&&m.homeEntry;}))finM=null;
    if(finM&&(finM.status==='FINISHED'||finM.status==='WALKOVER')&&finM.winnerEntryId){
      var champ=(finM.homeEntry&&finM.homeEntry.id===finM.winnerEntryId)?finM.homeEntry:((finM.awayEntry&&finM.awayEntry.id===finM.winnerEntryId)?finM.awayEntry:null);
      if(champ) html='<div class="bchamp">'+crest(champ)+'<div class="bchamp-t"><span class="bchamp-l">🏆 Campeão</span><span class="bchamp-n">'+esc(champ.name)+'</span></div></div>'+html;
    }
    return html;
  }
  var POLL=null;
  var ek=function(t){return '<div class="empty" style="padding:16px">'+t+'</div>';};
  function renderView(){
    if(!DATA){elBody.innerHTML=ek('Carregando…');return;}
    var html='';
    var artBtn=function(tipo,label){return '<div class="view-art"><button class="mini" type="button" data-vart="'+tipo+'">'+label+'</button></div>';};
    if(VIEW==='tabela'){
      var stH=renderStandings(DATA.stand);
      html=stH?artBtn('classificacao','Arte da classificação')+stH:ek('A classificação aparece quando os jogos começarem.');
      if(DATA.stand.length&&DATA.crit&&DATA.crit.length)html+='<div style="font-size:12px;opacity:.75;margin:6px 2px 0">Critérios de desempate: '+DATA.crit.map(function(c,i){return (i+1)+'. '+esc(c);}).join(' · ')+'</div>';
    }else if(VIEW==='mata'){
      var bH=renderBracket(DATA.matches);
      var fin=DATA.matches.filter(function(m){return m.stage==='FINAL'&&(m.status==='FINISHED'||m.status==='WALKOVER')&&m.winnerEntryId;})[0];
      html=(fin?artBtn('campeao','Arte do campeão'):'')+bH;
    }else if(VIEW==='stats'){
      if(DATA.scorers&&DATA.scorers.length) html+=artBtn('artilharia','Arte da artilharia');
      var tf=teamFilterHtml();
      if(tf) html+='<div class="stbar">'+tf+'</div>';
      var nt=STATS_TEAM?' deste time':'';
      html+='<div class="sec-h">⚽ Artilheiros</div>'+(rankTable(DATA.scorers,'scorers')||ek('Sem gols'+nt+' ainda — aparece quando os jogos começarem.'));
      html+='<div class="sec-h">🅰 Assistências</div>'+(rankTable(DATA.assists,'assists')||ek('Sem assistências'+nt+' ainda.'));
      html+='<div class="sec-h">🟨 Cartões</div>'+(rankTable(DATA.cards,'cards')||ek('Sem cartões'+nt+' ainda.'));
      if(!STATS_TEAM){
        html+='<div class="sec-h">🎯 Melhor ataque (gols marcados)</div>'+(teamStatTable(DATA.stand,'attack')||ek('Aparece quando os jogos começarem.'));
        html+='<div class="sec-h">🛡 Melhor defesa (gols sofridos)</div>'+(teamStatTable(DATA.stand,'defense')||ek('Aparece quando os jogos começarem.'));
      }
    }else{
      html=renderMatches(DATA.matches);
    }
    elBody.innerHTML=html;
    if(VIEW==='stats'){
      var sel=document.getElementById('stTeam');
      if(sel) sel.addEventListener('change',function(){ STATS_TEAM=this.value; renderView(); });
    }
  }
  function renderViews(){
    elViews.innerHTML=VIEWS.map(function(v){return '<button class="vtab'+(v[0]===VIEW?' active':'')+'" data-v="'+v[0]+'">'+esc(v[1])+'</button>';}).join('');
    Array.prototype.forEach.call(elViews.querySelectorAll('.vtab'),function(b){
      b.addEventListener('click',function(){
        VIEW=b.getAttribute('data-v');
        Array.prototype.forEach.call(elViews.querySelectorAll('.vtab'),function(x){x.classList.remove('active');});
        b.classList.add('active');renderView();
      });
    });
  }
  // cache-buster: URL única a cada chamada + fetch no-store → nunca pega resposta cacheada (iPhone/Safari)
  var cb=function(u){return u+(u.indexOf('?')<0?'?':'&')+'_='+Date.now();};
  var FO={cache:'no-store'};
  // Liga F5: categoria muito grande vem paginada (nextCursor) — a tela precisa de todos os jogos
  // (rodadas/mata-mata), então segue o cursor até o fim. Categoria normal = 1 chamada, como antes.
  function fetchMatches(catId){
    var all=[],guard=0;
    function step(cur){
      var u='/api/tournaments/'+TID+'/categories/'+catId+'/matches'+(cur?'?limit=200&cursor='+encodeURIComponent(cur):'');
      return fetch(cb(u),FO).then(function(r){return r.json();}).then(function(j){
        all=all.concat((j&&j.matches)||[]);
        if(j&&j.nextCursor&&++guard<50) return step(j.nextCursor);
        return {matches:all};
      });
    }
    return step(null);
  }
  function load(catId, silent){
    if(POLL){clearTimeout(POLL);POLL=null;}
    CURID=catId;
    if(!silent){STATS_TEAM='';DATA=null;renderView();}
    var S='/api/tournaments/'+TID+'/stats/';
    var cq='?categoryId='+catId;
    var J=function(u){return fetch(cb(u),FO).then(function(r){return r.json();}).catch(function(){return {};});};
    Promise.all([
      fetchMatches(catId),
      fetch(cb('/api/tournaments/'+TID+'/categories/'+catId+'/standings'),FO).then(function(r){return r.json();}),
      J(S+'scorers'+cq), J(S+'assists'+cq), J(S+'cards'+cq)
    ]).then(function(res){
      if(CURID!==catId) return;
      DATA={ matches:(res[0]&&res[0].matches)||[], stand:(res[1]&&res[1].standings)||[], crit:(res[1]&&res[1].criteriaLabels)||[], scorers:(res[2]&&res[2].ranking)||[], assists:(res[3]&&res[3].ranking)||[], cards:(res[4]&&res[4].ranking)||[] };
      if(INIT&&INIT.categoryId===catId){
        var im=DATA.matches.filter(function(m){return m.id===INIT.id;})[0];
        if(im&&im.stage!=='GROUP'&&im.stage!=='LEAGUE'){VIEW='mata';renderViews();}
      }
      renderView();
      if(INIT&&INIT.categoryId===catId){
        var el=document.getElementById('m-'+INIT.id);
        if(el){el.scrollIntoView({behavior:'smooth',block:'center'});el.classList.add('hl');}
        INIT=null;
      }
      // ao vivo: com SSE conectado (ou conectando) não consulta; só com o SSE CAÍDO volta pra consulta de 20s
      if(SSE_DOWN&&DATA.matches.some(function(m){return m.status==='LIVE';})){POLL=setTimeout(function(){load(catId,true);},20000);}
    }).catch(function(){if(!silent)elBody.innerHTML=ek('Erro ao carregar.');});
  }
  // ---------- AO VIVO por SSE ----------
  // Liga F4: SSE_DOWN = caiu (ou o navegador não tem SSE) → só aí a consulta de 20s roda.
  var SSE_ON=false, SSE_DOWN=!(window.EventSource&&window.ClubMidia), RELOAD_T=null;
  function softReload(){ clearTimeout(RELOAD_T); RELOAD_T=setTimeout(function(){ if(CURID) load(CURID,true); },600); }
  function patchMatch(snap){
    if(!DATA||!snap) return false;
    var m=DATA.matches.filter(function(x){return x.id===snap.id;})[0];
    if(!m) return false;
    ['status','homeScore','awayScore','winnerEntryId','homePenalties','awayPenalties','decidedByPenalties','liveState','liveScore','cards','timeline','scheduledAt','location'].forEach(function(k){ if(k in snap) m[k]=snap[k]; });
    return true;
  }
  function onLive(msg){
    if(!msg) return;
    if(msg.type==='hello'){ (msg.live||[]).forEach(function(sn){ if(sn.categoryId===CURID) patchMatch(sn); }); if(VIEW==='jogos'||VIEW==='mata') renderView(); return; }
    var sn=msg.match; if(!sn||sn.categoryId!==CURID) return;
    if(msg.type==='end'){ patchMatch(sn); softReload(); return; } // fim: classificação/chave mudam
    if(VIEW==='jogos'||VIEW==='mata'){
      if(patchMatch(sn)){
        renderView();
        if(msg.last&&msg.last.type==='GOAL'){ var c=document.getElementById('m-'+sn.id); if(c){ var sc=c.querySelector(msg.last.side==='home'?'[data-sc="h"]':'[data-sc="a"]'); if(sc) sc.classList.add('flash'); } }
      } else softReload();
    } else softReload(); // tabela/estatísticas: recarrega quieto (artilharia muda com o gol)
  }
  if(window.ClubMidia){
    ClubMidia.connectLive(TID,onLive,function(ok){
      SSE_ON=ok; SSE_DOWN=!ok;
      var dot=document.getElementById('livedot'); if(dot) dot.style.display=ok?'inline-block':'none';
      if(ok){ if(POLL){clearTimeout(POLL);POLL=null;} }
      else if(!POLL&&DATA&&DATA.matches.some(function(m){return m.status==='LIVE';})){ POLL=setTimeout(function(){load(CURID,true);},20000); }
    });
  }
  // ---------- Liga F5: mural "Ver mais" (cursor) ----------
  (function(){
    var btn=document.getElementById('muralMore'),box=document.getElementById('mural');
    if(!btn||!box) return;
    function fd(d){try{return new Date(d).toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'America/Fortaleza'});}catch(_){return '';}}
    btn.addEventListener('click',function(){
      var cur=btn.getAttribute('data-cursor');if(!cur)return;
      btn.disabled=true;btn.textContent='Carregando…';
      fetch(cb('/api/tournaments/'+encodeURIComponent(TID)+'/posts?limit=20&cursor='+encodeURIComponent(cur)),FO).then(function(r){return r.json();}).then(function(j){
        (j.posts||[]).forEach(function(p){
          var d=document.createElement('div');d.className='post';d.setAttribute('data-post-id',p.id);
          d.innerHTML=(p.pinned?'<span class="pin">📌 fixado</span>':'')+(p.title?'<div class="post-t">'+esc(p.title)+'</div>':'')+'<div class="post-b">'+esc(p.body)+'</div>'+(p.imageUrl?'<img class="post-img" src="'+esc(p.imageUrl)+'" alt="" loading="lazy">':'')+'<div class="post-d">'+esc(fd(p.createdAt))+' · <button type="button" class="rep-link" data-report="post" data-report-id="'+esc(p.id)+'" data-testid="report-post">Denunciar</button></div>';
          box.appendChild(d);
        });
        if(j.nextCursor){btn.setAttribute('data-cursor',j.nextCursor);btn.disabled=false;btn.textContent='Ver mais avisos';}
        else btn.remove();
      }).catch(function(){btn.disabled=false;btn.textContent='Ver mais avisos';});
    });
  })();
  // ---------- mídia: artes, QR, calendário, embed ----------
  function curCat(){ for(var i=0;i<CATS.length;i++) if(CATS[i].id===CURID) return CATS[i]; return CATS[0]||{}; }
  function teamsOf(){ var seen={},out=[]; ((DATA&&DATA.stand)||[]).forEach(function(s){ var n=s.entry&&s.entry.name; if(n&&!seen[n]){seen[n]=1;out.push({id:s.entry.id,name:n});} }); out.sort(function(a,b){return a.name.localeCompare(b.name);}); return out; }
  // ---------- Liga F4: Compartilhar (imagens prontas feed/story + link) ----------
  function isDone(m){return m.status==='FINISHED'||m.status==='WALKOVER';}
  function lastFinished(){var l=((DATA&&DATA.matches)||[]).filter(function(m){return isDone(m)&&m.homeEntry&&m.awayEntry;});l.sort(function(x,y){return new Date(y.scheduledAt||0)-new Date(x.scheduledAt||0);});return l[0]||null;}
  function champKnown(){var ms=(DATA&&DATA.matches)||[];var f=ms.filter(function(m){return m.stage==='FINAL';})[0];if(f)return isDone(f)&&!!f.winnerEntryId;return ms.length>0&&ms.every(function(m){return isDone(m)||m.status==='CANCELED';});}
  function artSrc(tipo,q){return function(fmt){var p=['formato='+fmt];for(var k in q){if(q[k])p.push(k+'='+encodeURIComponent(q[k]));}return '/api/tournaments/'+encodeURIComponent(TID)+'/arte/'+tipo+'.png?'+p.join('&');};}
  function openShare(){
    var c=curCat(),imgs=[],lf=lastFinished();
    if(lf)imgs.push({key:'resultado',label:'Resultado',src:artSrc('resultado',{matchId:lf.id})});
    if(CURID){
      imgs.push({key:'tabela',label:'Tabela'+(c.name?' · '+c.name:''),src:artSrc('classificacao',{categoryId:CURID})});
      imgs.push({key:'artilharia',label:'Artilharia',src:artSrc('artilharia',{categoryId:CURID})});
      if(champKnown())imgs.push({key:'campeao',label:'Campeão',src:artSrc('campeao',{categoryId:CURID})});
    }
    imgs.push({key:'torneio',label:'Capa do torneio',src:artSrc('torneio',{})});
    var link=location.origin+'/t/'+encodeURIComponent(SLUG);
    ClubMidia.openShareSheet({title:'Compartilhar',link:link,text:'Acompanhe '+TNAME+' ao vivo: '+link,shareTitle:TNAME,slug:SLUG,images:imgs});
  }
  // ---------- Liga F4: Entrar num time (link que o próprio time liberou na página) ----------
  var JOIN=null;
  function openJoin(){
    var body=ClubMidia.openSheet('Entrar num time','<div data-testid="join-sheet"></div><div class="cm-note" style="text-align:left">Carregando…</div>');
    var p=JOIN?Promise.resolve(JOIN):fetch(cb('/api/tournaments/'+encodeURIComponent(TID)+'/join-links'),FO).then(function(r){return r.ok?r.json():{links:{}};}).catch(function(){return {links:{}};});
    p.then(function(j){
      JOIN=j;var links=(j&&j.links)||{},seen={},teams=[];
      ((DATA&&DATA.stand)||[]).forEach(function(s){var e=s.entry;if(e&&!seen[e.id]&&!(e.members&&e.members.length)){seen[e.id]=1;teams.push(e);}});
      teams.sort(function(x,y){return String(x.name).localeCompare(String(y.name));});
      var h='<div data-testid="join-sheet"></div><p class="cm-note" style="text-align:left;margin:0 0 12px">Cada time libera o próprio link. Sem link? Peça ao responsável do time.</p>';
      if(!teams.length)h+='<div class="cm-note">Nenhum time nesta categoria.</div>';
      else h+='<div class="cm-list">'+teams.map(function(e){var L=links[e.id];
        if(L&&!L.full)return '<a href="'+esc(L.url)+'" data-testid="join-team">'+esc(e.name)+' <small>Entrar neste time →</small></a>';
        return '<div class="jrow" data-testid="join-ask"><b>'+esc(e.name)+'</b><small>'+(L&&L.full?'Elenco completo':'Peça o link ao responsável do time')+'</small></div>';}).join('')+'</div>';
      body.innerHTML=h;
    });
  }
  var ART_LABEL={classificacao:'Classificação',artilharia:'Artilharia',campeao:'Campeão',resultado:'Resultado',proximo:'Próximo jogo'};
  document.addEventListener('click',function(ev){
    var t=ev.target.closest?ev.target.closest('[data-m],[data-art],[data-vart],[data-qrm]'):null;
    if(!t||!window.ClubMidia) return;
    var c=curCat();
    if(t.getAttribute('data-art')){
      ClubMidia.openArtSheet({tid:TID,slug:SLUG,title:'Arte · '+ART_LABEL[t.getAttribute('data-art')],tipo:t.getAttribute('data-art'),matchId:t.getAttribute('data-mid'),shareTitle:TNAME});
      return;
    }
    if(t.getAttribute('data-vart')){
      var tp=t.getAttribute('data-vart');
      ClubMidia.openArtSheet({tid:TID,slug:SLUG,title:'Arte · '+ART_LABEL[tp]+' · '+(c.name||''),tipo:tp,categoryId:CURID,shareTitle:TNAME});
      return;
    }
    if(t.getAttribute('data-qrm')){ ClubMidia.openQr({tid:TID,slug:SLUG,name:TNAME,matchId:t.getAttribute('data-qrm')}); return; }
    var a=t.getAttribute('data-m');
    if(a==='share') openShare();
    else if(a==='join') openJoin();
    else if(a==='artes') ClubMidia.openArtSheet({tid:TID,slug:SLUG,title:'Artes do torneio',shareTitle:TNAME,types:[
      ['classificacao','Classificação · '+(c.name||''),{categoryId:CURID}],
      ['artilharia','Artilharia · '+(c.name||''),{categoryId:CURID}],
      ['agenda','Jogos de hoje',{}],
      ['agenda','Próximos jogos',{data:'proximos'}],
      ['campeao','Campeão · '+(c.name||''),{categoryId:CURID}],
      ['torneio','Capa do torneio',{}]
    ]});
    else if(a==='cal') ClubMidia.openCalendar({slug:SLUG,name:TNAME,categories:CATS,teams:teamsOf()});
    else if(a==='qr') ClubMidia.openQr({tid:TID,slug:SLUG,name:TNAME});
    else if(a==='embed') ClubMidia.openEmbed({slug:SLUG,name:TNAME});
  });
  var FIRST=(INIT&&CATS.some(function(c){return c.id===INIT.categoryId;}))?INIT.categoryId:(CATS[0]&&CATS[0].id);
  function renderTabs(){
    elTabs.innerHTML=CATS.map(function(c,i){
      return '<button class="cat'+(c.id===FIRST?' active':'')+'" data-id="'+c.id+'">'+esc(c.name)+' <span class="cnt">'+c.entries+'</span></button>';
    }).join('');
    Array.prototype.forEach.call(elTabs.querySelectorAll('.cat'),function(b){
      b.addEventListener('click',function(){
        Array.prototype.forEach.call(elTabs.querySelectorAll('.cat'),function(x){x.classList.remove('active');});
        b.classList.add('active');load(b.getAttribute('data-id'));
      });
    });
  }
  if(CATS.length){renderTabs();renderViews();load(FIRST);}else{elBody.innerHTML='<div class="empty">Nenhuma categoria criada ainda.</div>';}
  // Safari restaura a página do bfcache (voltar pra aba) com dado velho → recarrega os dados.
  window.addEventListener('pageshow',function(e){ if(e.persisted && CURID){ load(CURID); } });
})();
</script>
</body>
</html>`;
    res.send(html);
  } catch (err) {
    console.error('[/t/:slug] erro:', err);
    res.status(500).send('Erro ao carregar torneio');
  }
});

// Card público do atleta (estilo FIFA) — compartilhável
// /atleta e /creation = área de quem está logado no Club (perfil, com o cupom de atleta ou de Creation). Dono 27/11.
app.get(['/atleta', '/atleta/', '/creation', '/creation/'], (req, res) => res.redirect(302, (require('./services/siteBrand').isSportsTennisHost(req) ? '' : 'https://clubsportsetennis.com.br') + '/#/perfil'));
app.get('/atleta/:username', async (req, res) => {
  try {
    const engine = require('./services/tournamentEngine');
    const userId = await engine.resolveUserId(req.params.username);
    // Liga F6: atleta que apagou os dados esportivos não tem mais página pública
    if (!userId || (await require('./services/ligaPrivacy').isErased(userId))) {
      return res
        .status(404)
        .send('<html><body style="font-family:sans-serif;text-align:center;padding:60px"><h1>Atleta não encontrado</h1></body></html>');
    }
    // Liga F2: perfil antigo juntado a outro → manda para o perfil que ficou
    const { prisma } = require('./middleware');
    const me = await prisma.user.findUnique({ where: { id: userId }, select: { active: true } });
    if (me && me.active === false) {
      const merged = await prisma.profileMergeRequest.findFirst({ where: { otherUserId: userId, status: 'DONE' }, orderBy: { doneAt: 'desc' }, select: { userId: true } }).catch(() => null);
      if (merged) {
        const keep = await prisma.user.findUnique({ where: { id: merged.userId }, select: { id: true, username: true } });
        if (keep) return res.redirect(302, '/atleta/' + encodeURIComponent(keep.username || keep.id));
      }
    }
    // Página pública: só torneios PÚBLICOS (o próprio atleta logado vê os privados pelo JS abaixo)
    const card = await engine.buildAthleteCard(userId, { viewer: null });
    if (!card) return res.status(404).send('Atleta não encontrado');

    const u = card.user;
    const s = card.stats;
    // Nível Glicko-2 (0-7 + confiabilidade + posição). Sem nível ainda → rating legado.
    const levels = await require('./services/clubRating').athleteLevels(userId).catch(() => []);
    const FMT_LABEL = { SINGLES: 'Simples', DOUBLES: 'Duplas', TEAM: 'Time' };
    const top = levels[0];
    const overall = top ? top.level.toFixed(1) : card.ratings.length ? card.ratings[0].rating.toFixed(1) : '—';
    const overallLabel = top ? (top.provisional ? 'NÍVEL PROVISÓRIO' : 'NÍVEL') : 'RATING';
    const bestSport = top ? APEX_SPORT_LABEL[top.sport] || top.sport : card.ratings.length ? APEX_SPORT_LABEL[card.ratings[0].sport] || card.ratings[0].sport : '';
    const levelRows = levels
      .map(
        (l) =>
          '<div class="lv"><div class="lv-v">' + l.level.toFixed(1) + '</div><div class="lv-t"><b>' +
          apexEsc((APEX_SPORT_LABEL[l.sport] || l.sport) + ' · ' + (FMT_LABEL[l.format] || l.format)) + '</b><span>' +
          apexEsc('#' + l.position + ' de ' + l.of + ' · ' + l.wins + 'V ' + (l.draws ? l.draws + 'E ' : '') + l.losses + 'D') +
          '</span><div class="lv-bar" role="img" aria-label="Confiabilidade ' + l.reliability + '%"><i style="width:' + l.reliability + '%"></i></div><span>' +
          (l.provisional ? 'Provisório · ' : '') + 'Confiabilidade ' + l.reliability + '%</span></div></div>'
      )
      .join('');
    const initials = (u.name || '?').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
    const place = [u.city, u.state].filter(Boolean).join('/');

    const ratingChips = card.ratings
      .map(
        (r) =>
          '<div class="rt"><div class="rt-v">' + r.rating.toFixed(1) + '</div><div class="rt-s">' +
          apexEsc(APEX_SPORT_LABEL[r.sport] || r.sport) + '</div><div class="rt-w">' + r.wins + 'V · ' + r.losses + 'D</div></div>'
      )
      .join('');

    const statCell = (val, label) =>
      '<div class="sc"><div class="sc-v">' + apexEsc(val) + '</div><div class="sc-l">' + apexEsc(label) + '</div></div>';
    // Liga F5: foto por /media (data URI antigo não vai inteiro no HTML) + 1ª página dos campeonatos
    u.avatarUrl = await mediaStore.publicUrlFor(u.avatarUrl);
    const HIST_PAGE = 20;
    const histFirst = card.history ? { ...card.history } : {};
    if (Array.isArray(histFirst.tournaments) && histFirst.tournaments.length > HIST_PAGE) {
      const pg = require('./services/pagination').pageArray(histFirst.tournaments, { limit: HIST_PAGE, cursor: null }, (x) => x.id || x.tournamentId);
      histFirst.tournaments = pg.items;
      histFirst.tournamentsNextCursor = pg.nextCursor;
    }
    // F2 — preview no WhatsApp: og:image = arte do card do atleta (PNG gerado no servidor)
    const athOrigin = req.protocol + '://' + req.get('host');
    const athOgImg = athOrigin + '/api/tournaments/club/arte/atleta.png?formato=og&handle=' + encodeURIComponent(u.username || userId);

    const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<title>${apexEsc(u.name)} — Card do Atleta</title>
<meta property="og:title" content="${apexEsc(u.name)} — Card do Atleta">
<meta property="og:description" content="${apexEsc(s.matchesPlayed + ' jogos · ' + s.wins + ' vitórias · ' + (s.goals || 0) + ' gols · ' + (s.titles || 0) + ' títulos · ' + s.tournaments + ' campeonatos · Sports & Tennis')}">
<meta property="og:type" content="profile">
<meta property="og:site_name" content="Club Sports & Tennis">
<meta property="og:url" content="${apexEsc(athOrigin + '/atleta/' + encodeURIComponent(req.params.username))}">
<meta property="og:image" content="${apexEsc(athOgImg)}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:locale" content="pt_BR">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${apexEsc(athOgImg)}">
<style>
  *{box-sizing:border-box;margin:0;padding:0;-webkit-font-smoothing:antialiased}
  body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#0b0b0d;color:#fff;line-height:1.5;min-height:100vh;padding:calc(18px + env(safe-area-inset-top)) 14px calc(18px + env(safe-area-inset-bottom))}
  .wrap{max-width:480px;margin:0 auto}
  .hs{margin-top:18px;position:relative}
  .hs h2{font-size:10px;font-weight:800;letter-spacing:1.2px;color:#E5571E;text-transform:uppercase;margin-bottom:8px}
  .hrow{display:flex;justify-content:space-between;gap:10px;align-items:center;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);border-radius:13px;padding:10px 12px;margin-bottom:8px;min-height:44px}
  .hrow b{font-size:13px}
  .hrow span{font-size:11px;color:#b9b9c0}
  .hrow .n{font-size:12px;color:#fff;font-weight:700;text-align:right;white-space:nowrap}
  a.hrow{color:#fff;text-decoration:none}
  .htabs{display:flex;gap:8px;overflow-x:auto;margin-bottom:8px;scrollbar-width:none}
  .htabs::-webkit-scrollbar{display:none}
  .htab{flex-shrink:0;min-height:44px;padding:0 16px;border-radius:12px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:#fff;font-weight:800;font-size:13px}
  .htab.on{background:#E5571E;border-color:#E5571E}
  .tt{display:flex;align-items:center;gap:10px}
  .tt i{font-style:normal;font-size:18px}
  .priv{font-size:11px;color:#ffd479;margin-top:6px}
  .card{position:relative;background:linear-gradient(155deg,#2a2118 0%,#1a1a1f 45%,#0f0f12 100%);border:1.5px solid #E5571E;border-radius:22px;padding:22px;box-shadow:0 18px 50px rgba(229,87,30,.22),inset 0 1px 0 rgba(255,255,255,.06);overflow:hidden}
  .card:before{content:"";position:absolute;top:-60px;right:-60px;width:180px;height:180px;background:radial-gradient(circle,rgba(229,87,30,.35),transparent 70%);}
  .top{display:flex;gap:16px;align-items:center;position:relative}
  .ovr{text-align:center;flex-shrink:0}
  .ovr-v{font-size:46px;font-weight:900;line-height:1;color:#fff;text-shadow:0 2px 10px rgba(229,87,30,.5)}
  .ovr-l{font-size:10px;font-weight:800;letter-spacing:1.5px;color:#E5571E;margin-top:2px}
  .ovr-s{font-size:11px;color:#b9b9c0;margin-top:4px}
  .avatar{width:80px;height:80px;border-radius:50%;border:2.5px solid #E5571E;object-fit:cover;background:#E5571E;display:flex;align-items:center;justify-content:center;font-size:30px;font-weight:900;color:#fff;flex-shrink:0;margin-left:auto}
  .who{margin-top:18px;position:relative}
  .who h1{font-size:23px;font-weight:900;letter-spacing:.3px}
  .who .at{color:#E5571E;font-size:14px;font-weight:700;margin-top:1px}
  .who .loc{color:#9a9aa2;font-size:13px;margin-top:3px}
  .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:20px;position:relative}
  .sc{background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);border-radius:13px;padding:12px 6px;text-align:center}
  .sc-v{font-size:22px;font-weight:900;color:#fff}
  .sc-l{font-size:10px;color:#9a9aa2;font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-top:3px}
  .rts{display:flex;gap:10px;overflow-x:auto;margin-top:18px;scrollbar-width:none;position:relative}
  .rts::-webkit-scrollbar{display:none}
  .rt{flex-shrink:0;background:linear-gradient(135deg,#E5571E,#EE7240);border-radius:13px;padding:12px 16px;text-align:center;min-width:96px}
  .rt-v{font-size:24px;font-weight:900}
  .rt-s{font-size:11px;font-weight:700;margin-top:2px}
  .rt-w{font-size:10px;opacity:.85;margin-top:2px}
  .lvs{margin-top:18px;position:relative;display:grid;gap:8px}
  .lvs-h{font-size:10px;font-weight:800;letter-spacing:1.2px;color:#E5571E;text-transform:uppercase}
  .lv{display:flex;gap:12px;align-items:center;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);border-radius:13px;padding:10px 12px}
  .lv-v{font-size:26px;font-weight:900;min-width:52px;text-align:center}
  .lv-t{flex:1;min-width:0;display:grid;gap:3px}
  .lv-t b{font-size:13px}
  .lv-t span{font-size:11px;color:#b9b9c0}
  .lv-bar{height:5px;border-radius:5px;background:rgba(255,255,255,.1);overflow:hidden}
  .lv-bar i{display:block;height:100%;background:linear-gradient(90deg,#E5571E,#ffb27a)}
  .bdg{display:flex;flex-wrap:wrap;gap:6px;margin-top:16px;position:relative}
  .bdg span{background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.12);border-radius:8px;padding:5px 9px;font-size:11px;font-weight:700;color:#ffd479}
  .actions{display:flex;gap:10px;margin-top:18px}
  .btn{flex:1;border:none;border-radius:13px;padding:14px;min-height:44px;font-size:14px;font-weight:800;cursor:pointer;-webkit-tap-highlight-color:transparent}
  .btn-p{background:#E5571E;color:#fff}
  .btn-s{background:rgba(255,255,255,.1);color:#fff}
  .foot{text-align:center;color:#5a5a62;font-size:11px;margin-top:18px}
</style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div class="top">
        <div class="ovr">
          <div class="ovr-v">${overall}</div>
          <div class="ovr-l">${overallLabel}</div>
          ${bestSport ? '<div class="ovr-s">' + apexEsc(bestSport) + '</div>' : ''}
        </div>
        ${u.avatarUrl ? '<img class="avatar" src="' + apexEsc(u.avatarUrl) + '" alt="">' : '<div class="avatar">' + apexEsc(initials) + '</div>'}      </div>
      <div class="who">
        <h1>${apexEsc(u.name)}</h1>
        ${u.username ? '<div class="at">@' + apexEsc(u.username) + '</div>' : ''}
        ${place ? '<div class="loc">📍 ' + apexEsc(place) + '</div>' : ''}
      </div>
      <div class="grid">
        ${(card.statCells || []).map((c) => statCell(c.value, c.label)).join('')}
      </div>
      <div id="hist"></div>
      <noscript><div class="hs"><h2>Histórico</h2><div class="hrow"><b>${s.matchesPlayed} jogos · ${s.wins}V ${s.draws || 0}E ${s.losses}D</b></div></div></noscript>
      ${levelRows ? '<div class="lvs"><div class="lvs-h">Nível por esporte (0 a 7)</div>' + levelRows + '</div>' : ''}
      ${ratingChips && !levelRows ? '<div class="rts">' + ratingChips + '</div>' : ''}
      ${card.badges.length ? '<div class="bdg">' + card.badges.map((b) => '<span>🏅 ' + apexEsc(b.key) + '</span>').join('') + '</div>' : ''}
      <div class="actions">
        <button class="btn btn-p" id="shareBtn">Compartilhar</button>
        <button class="btn btn-s" id="artBtn">Arte pro story</button>
      </div>
      <a class="btn btn-s" href="/" style="display:block;margin-top:10px;text-decoration:none;text-align:center">Abrir o app</a>
      <a class="btn btn-s" href="/criar-liga" data-testid="criar-liga" style="display:block;margin-top:10px;text-decoration:none;text-align:center">Criar minha liga</a>
    </div>
    <div class="foot">${PUBLIC_DOMAIN} · Club Sports &amp; Tennis</div>
  </div>
<script src="/club/live-sse.js"></script>
<script src="/club/torneio-midia.js"></script>
<script>
(function(){
  var NAME=${JSON.stringify(u.name).replace(/</g, '\\u003c')};
  var HANDLE=${JSON.stringify(u.username || userId).replace(/</g, '\\u003c')};
  // Liga F2 — histórico entre ligas (público). Logado como o próprio atleta/membro, o JS
  // busca de novo com o login e mostra também os campeonatos privados dele.
  var HIST=${JSON.stringify(histFirst).replace(/</g, '\\u003c')};
  var HAUTH=null; // Liga F5: "Ver mais" dos campeonatos segue com o mesmo login (se houver)
  var SPORT=${JSON.stringify(APEX_SPORT_LABEL).replace(/</g, '\\u003c')};
  var HVIEW='sport';
  function e(x){x=(x==null?'':''+x);return x.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
  function line(r){var t=r.games+' jogos · '+r.wins+'V '+r.draws+'E '+r.losses+'D';var g=[];if(r.goals)g.push(r.goals+' gols');if(r.assists)g.push(r.assists+' assist.');if(r.yellow||r.red)g.push((r.yellow||0)+'🟨 '+(r.red||0)+'🟥');if(r.titles)g.push(r.titles+' 🏆');return {t:t,g:g.join(' · ')};}
  function renderHist(h){
    var el=document.getElementById('hist');if(!el||!h||!h.totals)return;
    var out='';
    if(!h.tournaments||!h.tournaments.length){el.innerHTML='<div class="hs"><h2>Histórico</h2><div class="hrow"><span>Ainda sem jogos encerrados em campeonatos públicos.</span></div></div>';return;}
    out+='<div class="hs"><h2>Histórico</h2><div class="htabs" role="tablist">'+
      '<button class="htab'+(HVIEW==='sport'?' on':'')+'" data-v="sport">Por esporte</button>'+
      '<button class="htab'+(HVIEW==='season'?' on':'')+'" data-v="season">Por temporada</button>'+
      '<button class="htab'+(HVIEW==='camp'?' on':'')+'" data-v="camp">Campeonatos</button></div>';
    if(HVIEW==='sport'){(h.bySport||[]).forEach(function(r){var l=line(r);out+='<div class="hrow"><div><b>'+e(SPORT[r.sport]||r.sport)+'</b><br><span>'+e(l.g||'—')+'</span></div><div class="n">'+e(l.t)+'</div></div>';});}
    else if(HVIEW==='season'){(h.bySeason||[]).forEach(function(r){var l=line(r);out+='<div class="hrow"><div><b>Temporada '+e(r.season)+'</b><br><span>'+e(l.g||'—')+'</span></div><div class="n">'+e(l.t)+'</div></div>';});}
    else{(h.tournaments||[]).forEach(function(t){var l=line(t);var team=(t.teams||[]).map(function(x){return x.name;}).join(', ');var inner='<div><b>'+e(t.name)+'</b><br><span>'+e([SPORT[t.sport]||t.sport,t.season,team].filter(Boolean).join(' · '))+'</span>'+(t.visibility&&t.visibility!=='public'?'<div class="priv">🔒 visível só para você</div>':'')+'</div><div class="n">'+e(l.t)+(l.g?'<br><span>'+e(l.g)+'</span>':'')+'</div>';out+=t.slug&&t.visibility==='public'?'<a class="hrow" href="/t/'+encodeURIComponent(t.slug)+'">'+inner+'</a>':'<div class="hrow">'+inner+'</div>';});
      if(h.tournamentsNextCursor)out+='<button class="btn btn-s" type="button" id="histMore" data-testid="hist-more" style="width:100%">Ver mais campeonatos</button>';}
    out+='</div>';
    if(h.titles&&h.titles.length){out+='<div class="hs"><h2>Títulos</h2>';h.titles.forEach(function(x){out+='<div class="hrow tt"><i>🏆</i><div><b>'+e(x.tournament)+'</b><br><span>'+e([x.category,x.season,x.team].filter(Boolean).join(' · '))+'</span></div></div>';});out+='</div>';}
    el.innerHTML=out;
    Array.prototype.forEach.call(el.querySelectorAll('.htab'),function(b){b.addEventListener('click',function(){HVIEW=b.getAttribute('data-v');renderHist(HIST);});});
    var mb=document.getElementById('histMore');
    if(mb)mb.addEventListener('click',function(){
      mb.disabled=true;mb.textContent='Carregando…';
      fetch('/api/tournaments/athletes/'+encodeURIComponent(HANDLE)+'/history?limit=20&cursor='+encodeURIComponent(HIST.tournamentsNextCursor),{headers:HAUTH?{Authorization:HAUTH}:{},cache:'no-store'}).then(function(r){return r.ok?r.json():null;}).then(function(j){
        if(!j||!j.tournaments){mb.disabled=false;mb.textContent='Ver mais campeonatos';return;}
        HIST.tournaments=(HIST.tournaments||[]).concat(j.tournaments);HIST.tournamentsNextCursor=j.tournamentsNextCursor||null;renderHist(HIST);
      }).catch(function(){mb.disabled=false;mb.textContent='Ver mais campeonatos';});
    });
  }
  renderHist(HIST);
  try{
    var TK=localStorage.getItem('tc_token');
    if(TK){fetch('/api/tournaments/athletes/'+encodeURIComponent(HANDLE)+'/history?limit=20',{headers:{Authorization:'Bearer '+TK},cache:'no-store'}).then(function(r){return r.ok?r.json():null;}).then(function(h){if(h&&h.totals&&h.includesNonPublic){HIST=h;HAUTH='Bearer '+TK;renderHist(HIST);}}).catch(function(){});}
  }catch(_){}
  document.getElementById('artBtn').addEventListener('click',function(){
    if(window.ClubMidia) ClubMidia.openArtSheet({tid:'club',slug:'atleta-'+HANDLE,title:'Arte do atleta',types:[['atleta','Card do atleta',{handle:HANDLE}]],shareTitle:NAME});
  });
  // Liga F4: folha Compartilhar com o card pronto (feed/story) + link do perfil
  function share(){
    var url=location.origin+'/atleta/'+encodeURIComponent(HANDLE);
    var txt='Confira o card de '+NAME+' no Sports & Tennis: '+url;
    if(window.ClubMidia&&ClubMidia.openShareSheet){
      ClubMidia.openShareSheet({title:'Compartilhar',link:url,text:txt,shareTitle:NAME,slug:'atleta-'+HANDLE,images:[
        {key:'atleta',label:'Card do atleta',src:function(fmt){return '/api/tournaments/club/arte/atleta.png?formato='+fmt+'&handle='+encodeURIComponent(HANDLE);}}
      ]});
      return;
    }
    if(navigator.share){navigator.share({title:NAME,text:txt,url:url}).catch(function(){});}
    else{window.open('https://wa.me/?text='+encodeURIComponent(txt),'_blank');}
  }
  document.getElementById('shareBtn').addEventListener('click',share);
})();
</script>
</body>
</html>`;
    res.send(html);
  } catch (err) {
    console.error('[/atleta/:username] erro:', err);
    res.status(500).send('Erro ao carregar card');
  }
});

// Liga F2 — convite de elenco: o jogador abre o link, entra/cria conta e reivindica a vaga
// Liga Aberta F3 — criação em 2 minutos (assistente), racha e link do time (páginas mobile-first)
app.get('/moderacao', (req, res) => { res.set('Cache-Control', 'no-store'); res.set('X-Robots-Tag', 'noindex'); res.sendFile(path.join(__dirname, '../public/moderacao.html'), { cacheControl: false }); });
app.get('/privacidade-club', (req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(__dirname, '../public/privacidade-club.html'), { cacheControl: false }); });
app.get('/criar-liga', (req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(__dirname, '../public/criar-liga.html'), { cacheControl: false }); });
app.get('/racha/:slug', (req, res) => { res.set('Cache-Control', 'no-store'); res.set('X-Robots-Tag', 'noindex'); res.sendFile(path.join(__dirname, '../public/racha.html'), { cacheControl: false }); });
app.get('/convite-time/:token', (req, res) => { res.set('Cache-Control', 'no-store'); res.set('Referrer-Policy', 'no-referrer'); res.sendFile(path.join(__dirname, '../public/convite-time.html'), { cacheControl: false }); });
app.get('/convite-elenco/:token', (req, res) => { res.set('Cache-Control', 'no-store'); res.set('Referrer-Policy', 'no-referrer'); res.sendFile(path.join(__dirname, '../public/convite-elenco.html'), { cacheControl: false }); });
app.get('/ao-vivo/:token', (req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(__dirname, '../public/ao-vivo.html'), { cacheControl: false }); }); // APEX Beacon (sem conta)

// Live commerce — vitrine ao vivo do cliente. /aovivo/LOJA01 (slug lido no front).
app.get(['/aovivo', '/aovivo/:loja'], (req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.sendFile(path.join(__dirname, '../public/aovivo.html'), { cacheControl: false });
});

// Live commerce — painel do vendedor (login próprio + chat + ligar/desligar transmissão).
app.get('/atendimento', (req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.sendFile(path.join(__dirname, '../public/atendimento.html'), { cacheControl: false });
});

// ===================================================================
// INFOPRODUTOS — páginas públicas (mobile-first)
// ===================================================================
const _infoPage = (file) => (req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.sendFile(path.join(__dirname, '../public/' + file), { cacheControl: false });
};
// Página de vendas do produto digital + checkout inline (/pd/:slug e /pay/:slug autocompra)
app.get('/copa', _infoPage('copa.html'));
app.get('/copa-figurinhas', _infoPage('copa-figurinhas.html'));
app.get(['/pd/:slug', '/pay/:slug'], _infoPage('produto.html'));
// Área de membros: player do curso (login-free via accessToken)
app.get('/curso/:token', _infoPage('curso.html'));
// Meus cursos (compras do cliente logado)
app.get('/membros', _infoPage('membros.html'));
// Painel do afiliado
app.get('/afiliado', _infoPage('afiliado.html'));
// Verificação pública de certificado
app.get('/cert/:code', _infoPage('certificado.html'));

// ===================================================================
// DESAPEGA — marketplace de usados (mobile-first)
// ===================================================================
// Vitrine pública + detalhe (detalhe é resolvido no client via /item/:id)
app.get(['/desapega', '/desapega/item/:id'], _infoPage('desapega.html'));
// Link de cadastro do vendedor (fotos + descrição) + acompanhamento por token
app.get(['/desapega/vender', '/desapega/acompanhar/:token'], _infoPage('desapega-vender.html'));
// Painel de moderação (login admin + fila aprovar/reprovar)
app.get('/desapega/admin', _infoPage('desapega-admin.html'));

// META FARDAMENTOS — sistema proprio (ERP/CRM/estoque/categoria/ponto)
app.get('/metafardamentos', _infoPage('metafardamentos.html'));

// Link de afiliado rastreado: conta clique, grava cookie tc_ref, redireciona pra página de vendas
app.get('/r/:code', async (req, res) => {
  const code = String(req.params.code || '').trim();
  try {
    const { prisma } = require('./middleware');
    const link = await prisma.affiliateLink.findUnique({
      where: { code },
      include: { product: { select: { slug: true, visible: true, status: true } } },
    });
    if (!link || !link.product || !link.product.slug) {
      return res.redirect(302, '/');
    }
    // grava clique (não bloqueia o redirect se falhar)
    prisma.affiliateLink.update({ where: { code }, data: { clicks: { increment: 1 } } }).catch(() => {});
    prisma.affiliateClick.create({
      data: {
        affiliateId: link.affiliateId,
        productId: link.productId,
        linkCode: code,
        visitorToken: code,
        ip: (req.headers['x-forwarded-for'] || req.ip || '').toString().split(',')[0].trim().slice(0, 64),
        userAgent: (req.headers['user-agent'] || '').toString(),
      },
    }).catch(() => {});
    // cookie 30 dias, legível pelo front (httpOnly:false)
    res.cookie('tc_ref', code, {
      maxAge: 30 * 24 * 60 * 60 * 1000,
      httpOnly: false,
      sameSite: 'lax',
      path: '/',
    });
    return res.redirect(302, '/pd/' + encodeURIComponent(link.product.slug) + '?ref=' + encodeURIComponent(code));
  } catch (e) {
    console.error('[/r/:code] erro:', e.message);
    return res.redirect(302, '/');
  }
});

// Fallback SPA → app cliente
app.get('*', (req, res) => {
  if (siteBrand.isSportsTennisHost(req)) {
    try { return res.type('html').send(siteBrand.brandedIndexHtml()); } catch (_) { /* cai no padrão */ }
  }
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

require('./services/observability').installErrorHandler(app); // Sentry: captura erro das rotas (no-op sem SENTRY_DSN)

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`TenisCash API rodando na porta ${PORT}`);

  // Migração aditiva/idempotente das colunas novas do APEX (o deploy não roda
  // prisma db push). Garante cashEnabled/prizePaidAt/entryTxId/AppNotification.
  try {
    const { prisma } = require('./middleware');
    const { ensureApexSchema } = require('./services/ensureApexSchema');
    ensureApexSchema(prisma)
      .catch((e) => console.error('[ensureApexSchema] erro:', e.message))
      .finally(() => {
        require('./ai/rede').iniciar().catch((e) => console.error('[RNA] iniciar:', e.message));
        // ranking Glicko-2: gera do histórico os esportes que ainda não têm rating (idempotente)
        require('./services/clubRating').bootstrapEmpty();
        // narrativa da marca: grava as frases prontas que ainda não estão no banco (não sobrescreve edição)
        require('./services/narrativa').garantirFrases(prisma)
          .then((n) => console.log(`[narrativa] frases novas: ${n}`))
          .catch((e) => console.error('[narrativa] frases:', e.message));
        // código paraibano: LugarDaqui, ExpressaoDaqui (com seed) e PostRede (docs/narrativa-da-marca.md 2.8 e 6)
        require('./services/codigoDaqui').ensureSchema(prisma)
          .then(() => console.log('[narrativa] código daqui pronto'))
          .catch((e) => console.error('[narrativa] código daqui:', e.message));
      });
  } catch (e) {
    console.error('[ensureApexSchema] falha ao iniciar:', e.message);
  }

  // Venda com cupom autorizado que ficou 'pending_payment' (PIX manual) vira paga — 1x no boot e de hora em hora.
  try {
    const vp = require('./services/vendaPagaComCupom');
    setTimeout(() => vp.acertarPendentesComCupom().catch((e) => console.error('[venda-paga-cupom]', e.message)), 60000);
    setInterval(() => vp.acertarPendentesComCupom().catch((e) => console.error('[venda-paga-cupom]', e.message)), 3600000);
  } catch (e) { console.error('[venda-paga-cupom] iniciar:', e.message); }
  try { require('./services/clubPush').startClubPushCron(); } catch (e) { console.error('[clubPush] cron:', e.message); } // aviso 30 min antes do jogo
  // Lembrete de treino/jogo ~3h antes (sininho + push; nunca WhatsApp). Desliga com DISABLE_ACTIVITY_REMINDERS=1.
  try { require('./services/activityReminders').startActivityReminders(); } catch (e) { console.error('[activityReminders] falha ao iniciar:', e.message); }

  // Financeiro do varejo: SQL aditivo/idempotente (as rotas /api/fin também garantem antes de responder).
  try {
    finRoutes.ensureFinSchema().then(() => {
      console.log('[finSchema] ok');
      // Contas a pagar: gera as contas das despesas fixas do mês atual e do próximo (sem duplicar),
      // no boot e todo dia às 06:10 de Fortaleza.
      const finPayables = require('./routes/finPayablesRoutes');
      const genFin = () => finPayables.generateRecurring(finPayables.currentAndNext())
        .then((n) => { if (n) console.log('[fin] contas fixas geradas:', n); })
        .catch((e) => console.error('[fin] gerar contas fixas:', e.message));
      genFin();
      require('node-cron').schedule('10 6 * * *', genFin, { timezone: 'America/Fortaleza' });
    }).catch((e) => console.error('[finSchema] erro:', e.message));
  } catch (e) {
    console.error('[finSchema] falha ao iniciar:', e.message);
  }

  // Agenda da equipe (dono 16/11/2026): pedidos de folga do app + agenda do dia no grupo de WhatsApp
  // às 07:00 de Fortaleza (07:20 tenta de novo se a 1ª falhou). AGENDA_WHATSAPP=off desliga.
  try {
    const { prisma: agPrisma } = require('./middleware');
    const agendaDaily = require('./services/agendaDaily');
    agendaDaily.ensureAgendaSchema(agPrisma).then(() => {
      console.log('[agendaSchema] ok');
      require('./services/cityEvents').seed(agPrisma)
        .then((r) => console.log('[eventosCidade] carga inicial', JSON.stringify(r)))
        .catch((e) => console.error('[eventosCidade] carga inicial:', e.message));
      const run = () => agendaDaily.sendDaily(agPrisma)
        .then((r) => console.log('[agenda] envio do dia', JSON.stringify(r)))
        .catch((e) => console.error('[agenda] envio do dia:', e.message));
      require('node-cron').schedule('0 7 * * *', run, { timezone: 'America/Fortaleza' });
      require('node-cron').schedule('20 7 * * *', run, { timezone: 'America/Fortaleza' });
    }).catch((e) => console.error('[agendaSchema] erro:', e.message));
  } catch (e) {
    console.error('[agenda] falha ao iniciar:', e.message);
  }

  // Pulso do vendedor (dono 17/11/2026): mensagem 1 hora antes do expediente de cada vendedor.
  // Roda a cada 5 min (Fortaleza); 1 envio por vendedor por dia. PULSE_WHATSAPP=off desliga.
  try {
    const { prisma: escPrisma } = require('./middleware');
    require('./services/escolaInvertido').ensureSchema(escPrisma)
      .then(() => console.log('[escola] tabelas ok'))
      .catch((e) => console.error('[escola] erro:', e.message));
    // Escola, Seção 14: fecha os dias de ontem (liga venda ao toque, apaga os horários) e avalia as aulas.
    const escolaAulas = require('./services/escolaAulas');
    escolaAulas.ensureSchema(escPrisma).catch((e) => console.error('[escola/aulas] erro:', e.message));
    require('node-cron').schedule('15 3 * * *', async () => {
      try {
        const n = await escolaAulas.fecharDias(escPrisma);
        const sellers = await escPrisma.user.findMany({ where: { role: 'seller', active: true }, select: { id: true } });
        for (const s of sellers) await escolaAulas.avaliarVendedor(escPrisma, s.id).catch((e) => console.error('[escola/aulas] avaliar', s.id, e.message));
        console.log('[escola/aulas] dias fechados:', n);
      } catch (e) { console.error('[escola/aulas] cron:', e.message); }
    }, { timezone: 'America/Fortaleza' });
  } catch (e) {
    console.error('[escola] falha ao iniciar:', e.message);
  }
  try {
    const { prisma: credPrisma } = require('./middleware');
    require('./services/crediario').syncSellers(credPrisma)
      .then((n) => console.log('[crediario] ok, cartões novos de vendedor:', n))
      .catch((e) => console.error('[crediario] erro:', e.message));
  } catch (e) {
    console.error('[crediario] falha ao iniciar:', e.message);
  }
  try {
    const { prisma: pulsePrisma } = require('./middleware');
    const sellerPulse = require('./services/sellerPulse');
    sellerPulse.ensurePulseSchema(pulsePrisma).then(() => {
      console.log('[pulseSchema] ok');
      require('node-cron').schedule('*/5 * * * *', () => sellerPulse.runPreShift(pulsePrisma)
        .then((r) => { if (r && (r.sent || r.failed)) console.log('[pulso] pré-expediente', JSON.stringify(r)); })
        .catch((e) => console.error('[pulso] pré-expediente:', e.message)), { timezone: 'America/Fortaleza' });
    }).catch((e) => console.error('[pulseSchema] erro:', e.message));
  } catch (e) {
    console.error('[pulso] falha ao iniciar:', e.message);
  }

  // Meta do dia (dono 18/12/2026): parabéns no grupo + story da loja de quem bate; 2h antes de fechar,
  // incentivo no grupo; 1h antes, agradecimento a quem está longe. Passo a cada 5 min, idempotente.
  // META_DIA_GRUPO=off desliga tudo; META_DIA_STORY=off desliga só o story.
  try {
    const { prisma: mdPrisma } = require('./middleware');
    const metaDia = require('./services/metaDiaGrupo');
    metaDia.ensureSchema(mdPrisma).then(() => {
      console.log('[metaDia] ok');
      require('node-cron').schedule('*/5 * * * *', () => metaDia.tick(mdPrisma)
        .then((r) => { if (r && (r.parabens || r.duasHoras || r.umaHora || r.erros)) console.log('[metaDia]', JSON.stringify(r)); })
        .catch((e) => console.error('[metaDia] passo:', e.message)), { timezone: 'America/Fortaleza' });
    }).catch((e) => console.error('[metaDia] schema:', e.message));
  } catch (e) {
    console.error('[metaDia] falha ao iniciar:', e.message);
  }

  // Contador de pessoas na porta (detector local YOLOX-Nano, sem custo por imagem).
  // Liga só com PEOPLE_COUNTER_DOORS='LOJA05:loja05_camera1,...'; vazio = desligado.
  try {
    const peopleCounter = require('./services/peopleCounter');
    if (peopleCounter.start()) console.log('[peopleCounter] ligado:', process.env.PEOPLE_COUNTER_DOORS);
  } catch (e) {
    console.error('[peopleCounter] falha ao iniciar:', e.message);
  }

  // Premissa da empresa bilionária (seção 13): recalcula os agregados mensais por loja uma vez por noite.
  try {
    const prePonto = require('./middleware').prisma;
    require('./services/gestao/avaliacaoPonto').ensureSchema(prePonto).catch((e) => console.error('[gestao] schema:', e.message));
    require('./services/gestao/esquema16').ensureSchema(prePonto).catch((e) => console.error('[gestao] schema 16:', e.message)); // seção 16
    require('./services/eixo/banco').ensureSchema(prePonto).catch((e) => console.error('[eixo] schema:', e.message)); // seção 18
    require('./services/roteiro/banco').ensureSchema(prePonto).catch((e) => console.error('[roteiro] schema:', e.message)); // seção 19
    require('./services/fluxo/banco').ensureSchema(prePonto).catch((e) => console.error('[fluxo] schema:', e.message)); // seção 21
    require('./services/avaliacao/banco').ensureSchema(prePonto).catch((e) => console.error('[avaliacao] schema:', e.message)); // seção 22
    try { if (require('./services/si/cron').start(prePonto)) console.log('[si] Super Inteligência ligada'); } catch (e) { console.error('[si] falha ao iniciar:', e.message); }
  } catch (e) {
    console.error('[gestao] falha ao iniciar:', e.message);
  }
  try {
    const { prisma: prePrisma } = require('./middleware');
    const premissa = require('./services/premissa');
    premissa.ensureSchema(prePrisma).then(() => {
      require('node-cron').schedule('30 3 * * *', () => premissa.recompute(prePrisma)
        .then((r) => console.log('[premissa] recalculado', JSON.stringify(r)))
        .catch((e) => console.error('[premissa] recálculo:', e.message)), { timezone: 'America/Fortaleza' });
    }).catch((e) => console.error('[premissa] schema:', e.message));
  } catch (e) {
    console.error('[premissa] falha ao iniciar:', e.message);
  }

  // Roleta do dia (dono 17/12/2026): sorteia o embaixador às 08h, gira sozinha ao meio-dia se ninguém girou,
  // fecha às 22h e avisa o vencedor. Passo a cada 5 min, idempotente. Desliga pelo painel (/roleta-admin.html).
  try {
    const { prisma: rolPrisma } = require('./middleware');
    const roleta = require('./services/roleta');
    roleta.ensureSchema(rolPrisma).then(() => {
      console.log('[roleta] ok');
      require('node-cron').schedule('*/2 * * * *', () => roleta.tick(rolPrisma)
        .then((r) => { if (r && (r.draw || r.spin || r.close || r.ontem || r.ranking)) console.log('[roleta]', JSON.stringify(r)); })
        .catch((e) => console.error('[roleta] passo:', e.message)), { timezone: 'America/Fortaleza' });
    }).catch((e) => console.error('[roleta] schema:', e.message));
  } catch (e) {
    console.error('[roleta] falha ao iniciar:', e.message);
  }

  // Contracheque: SQL aditivo + sementes legais no boot; prévia semanal pelo WhatsApp
  // (dono, 16/11/2026) às segundas 09:07 de Fortaleza. PAYROLL_WHATSAPP=off desliga.
  try {
    payrollRoutes.ensureSchema().then(() => {
      console.log('[payrollSchema] ok');
      const { prisma } = require('./middleware');
      const payrollNotify = require('./services/payroll/notify');
      require('node-cron').schedule('7 9 * * 1', () => payrollNotify.sendWeeklyPreviews(prisma)
        .then((r) => console.log('[payroll] prévia semanal', JSON.stringify(r)))
        .catch((e) => console.error('[payroll] prévia semanal:', e.message)), { timezone: 'America/Fortaleza' });
    }).catch((e) => console.error('[payrollSchema] erro:', e.message));
  } catch (e) {
    console.error('[payrollSchema] falha ao iniciar:', e.message);
  }

  try {
    require('./services/cameraBandCorrection').startCameraBandCorrection(PORT);
  } catch (e) {
    console.error('[camera-correction] falha ao iniciar:', e.message);
  }

  // Estoque, gate e limpeza reversivel da Nuvemshop nao dependem dos crons de IA.
  try { startNuvemshopStockCron(); } catch (e) { console.error('[nsStockCron] falha ao iniciar:', e.message); }
  try { require('./services/nuvemshopAutoUpload').startNuvemshopAutoUpload(); } catch (e) { console.error('[nsAutoUpload] falha ao iniciar:', e.message); }
  // Toda mudança do card publicado vai sozinha pra Nuvemshop (dono 2026-11-18)
  try { require('./services/nuvemshopCardMirror').startNuvemshopCardMirror(); } catch (e) { console.error('[nsCardMirror] falha ao iniciar:', e.message); }
  try { require('./services/nuvemshopCategoriasVazias').iniciar(); } catch (e) { console.error('[ns-categorias-vazias] falha ao iniciar:', e.message); }
  try { require('./services/cupomNuvemshopGuarda').startCupomNuvemshopGuarda(); } catch (e) { console.error('[cupom-ns] falha ao iniciar:', e.message); } // cupom de atleta/Creation sempre válido no site (27/11)
  // Cada gerente de marca preenche sozinho o cadastro que tem prova escrita (regra 31, dono 2026-11-18)
  try { require('./services/cuidadorDeMarca').iniciarCuidadorDeMarca(require('./middleware').prisma); } catch (e) { console.error('[cuidador de marca] falha ao iniciar:', e.message); }
  // REGRA TOTAL: proibido markup abaixo de 100% (dono 2026-11-28) — varredura de hora em hora
  try { require('./services/markupMinimo').iniciarVarreduraMarkup(require('./middleware').prisma); } catch (e) { console.error('[markup 100%] falha ao iniciar:', e.message); }
  // Confere de hora em hora se toda venda deu baixa no estoque da loja (dono 29/11/2026). Só lê.
  try { require('./services/baixaVendasMonitor').iniciarMonitorBaixaVendas(require('./middleware').prisma); } catch (e) { console.error('[baixa vendas] falha ao iniciar:', e.message); }
  // NF-e de compra baixando sozinha da SEFAZ (dono 18/11/2026). NFE_DIST=0 desliga.
  try { require('./services/nfeDistribuicao').start(require('./middleware').prisma); } catch (e) { console.error('[nfe-dist] falha ao iniciar:', e.message); }
  // Recebimento bipado entra sozinho no estoque da loja (dono 2026-11-18)
  try { require('./services/receiptAutoApply').iniciarRecebimentoAutomatico(require('./middleware').prisma); } catch (e) { console.error('[recebimento automático] falha ao iniciar:', e.message); }
  try { startQROffersCron(); } catch (e) { console.error('[qrOffersCron] falha ao iniciar:', e.message); }
  try { startImageRepairCron(); } catch (e) { console.error('[imageRepairCron] falha ao iniciar:', e.message); }

  // Cron mensagens (expira posts de timeline 00:00 America/Fortaleza)
  if (process.env.DISABLE_MESSAGES_CRON !== '1') {
    try { startMessagesCron(); } catch (e) { console.error('[messagesCron] falha ao iniciar:', e.message); }
  }

  // Cron marketing IA (trend 05:00 + content 06:00 America/Fortaleza)
  // Só ativa se FAL_KEY estiver configurada (senão não tem como gerar)
  if (process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY) {
    try { startDailyAgentsCron(); } catch (e) { console.error('[dailyAgentsCron] falha ao iniciar:', e.message); }
  } else {
    console.log('[dailyAgentsCron] desativado - sem OPENAI_API_KEY/ANTHROPIC_API_KEY');
  }

  if (process.env.FAL_KEY) {
    try { startMarketingCron(); } catch (e) { console.error('[marketingCron] falha ao iniciar:', e.message); }
    try { startCatalogEngineCron(); } catch (e) { console.error('[catalogEngineCron] falha ao iniciar:', e.message); }
  } else {
    console.log('[marketingCron] desativado — FAL_KEY não configurada');
  }

  // Cron serviços (barbearia/salão): cobrança do clube de assinatura + lembretes
  if (process.env.DISABLE_SERVICES_CRON !== '1') {
    try { startServicesCron(); } catch (e) { console.error('[servicesCron] falha ao iniciar:', e.message); }
  }

  // Robô do grupo da empresa (relatórios de vendas/presença/tarefas 13h/18h/21h no WhatsApp):
  // DESATIVADO a pedido do dono em 2026-07-29 — não publicar relatórios das pessoas no grupo.
  // Para reativar, descomente a linha abaixo (e faça deploy).
  // try { startEquipeReportsCron(); } catch (e) { console.error('[equipeReports] falha ao iniciar:', e.message); }
  try { startWhatsappHealthCron(); } catch (e) { console.error('[waHealth] falha ao iniciar:', e.message); }
  try { require('./services/igAccount').startIgHealthCheck(); } catch (e) { console.error('[igAccount] falha ao iniciar:', e.message); }

  // Checklist diario dos vendedores escalados. Nao aplica penalidades automaticamente.
  if (process.env.DISABLE_SELLER_PRODUCTION_CRON !== '1') {
    try { startSellerProductionCron(); } catch (e) { console.error('[sellerProductionCron] falha ao iniciar:', e.message); }
  }

  // Cron jobs em background
  if (process.env.DISABLE_FISCAL_DRAFT_JOB !== '1') {
    try {
      const { startFiscalDraftJob } = require('./services/fiscalDraftJob');
      startFiscalDraftJob();
    } catch (e) {
      console.error('[boot] falha ao iniciar fiscalDraftJob:', e.message);
    }
  }

  // Robô do NCM: 1x/dia preenche o NCM faltante/inválido pela NFe de entrada
  if (process.env.DISABLE_NCM_ROBOT !== '1') {
    try {
      const { startNcmRobot } = require('./services/ncmRobot');
      startNcmRobot();
    } catch (e) {
      console.error('[boot] falha ao iniciar ncmRobot:', e.message);
    }
  }
});

// Stop accepting new uploads before retiring workers. Any unacknowledged
// durable job remains in PostgreSQL for the next process to recover.
let shuttingDown = false;
async function shutdownScanner() {
  if (shuttingDown) return;
  shuttingDown = true;
  const deadline = setTimeout(() => process.exit(1), 25000);
  deadline.unref();
  const drained = new Promise(resolve => server.close(resolve));
  try {
    await require('./services/stockReplacementQueue').stopAll();
    await require('./services/scannerImageBroker').shutdown();
    await drained;
    await require('./middleware').prisma.$disconnect();
    process.exitCode = 0;
  } catch (_) { process.exitCode = 1; }
  finally { clearTimeout(deadline); process.exit(process.exitCode || 0); }
}
process.once('SIGTERM', shutdownScanner);
process.once('SIGINT', shutdownScanner);
