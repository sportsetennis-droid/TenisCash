// =====================================================================
// /api/stocktake — Contagem por bipe (público + admin)
// =====================================================================
// Endpoints públicos (sem auth) usados pela página /bipar.html:
//   GET  /api/stocktake/stores            → lista lojas ativas
//   GET  /api/stocktake/sellers?storeId=  → lista vendedores da loja
//   POST /api/stocktake/bipe              → registra um bipe
//
// Endpoints admin (com auth):
//   GET  /api/stocktake/bipes             → lista bipes p/ revisão (filtros)
//   GET  /api/stocktake/summary           → resumo por loja/vendedor
//   DELETE /api/stocktake/bipes/:id       → remove um bipe (caso erro)
// =====================================================================

const express = require('express');
const multer = require('multer');
const sharp = require('sharp');
const { authMiddleware, adminMiddleware, productAdminMiddleware, prisma } = require('../middleware');

const { learnScannerBarcode, validGtin, matchScannerReference } = require('../services/scannerReference');
const { parseScannerText, scannerPendingMessage } = require('../services/scannerText');
const {resolveBarcodeRows,aliasRows}=require('../services/scannerCatalog');
const { isWebsiteBarcode, WEBSITE_BARCODE_ERROR, WEBSITE_BARCODE_ERROR_CODE } = require('../services/barcodeInput');
const router = express.Router();
const rounds = require('../services/stocktakeRounds');
const {captureComplete}=require('../services/scannerCompletion');
const capturePhotos = require('../services/scannerCapturePhoto');
const { createAutomaticRecognizer, matchInternalBarcode } = require('../services/scannerAutomaticRecognition');
const barcodePolicy = require('../../public/scanner-barcode-policy');
const { createSchemaReadiness } = require('../services/stocktakeReconstructionSchema');
const ensureReconstructionSchema = createSchemaReadiness(prisma);
router.use(async (_req, res, next) => {
  try {
    await ensureReconstructionSchema();
    return next();
  } catch (error) {
    console.error('[stocktake/reconstruction-schema]', error);
    return res.status(503).json({ error: 'Estrutura de contagem indisponível; o estoque oficial não foi alterado. Tente novamente.' });
  }
});
router.use('/rounds', require('./stocktakeRounds'));
router.use('/reconstructions', require('./stocktakeReconstruction'));
router.use('/replacements', require('./stockReplacement'));
const replacement=require('../services/stockReplacement');
async function authorizeReplacement(req,res,roundId=req.body?.roundId){
  if(!roundId)return true;
  const round=await prisma.stocktakeRound.findUnique({where:{id:roundId},select:{id:true,storeId:true,operationType:true}});
  if(round?.operationType!=='replacement')return true;
  let authenticated=false;await authMiddleware(req,res,()=>{authenticated=true});
  if(!authenticated)return false;
  const staff=require('../services/scanTransfers'),actor=await staff.operator(prisma,req.userId);
  if(!staff.canSend(actor,round.storeId)){res.status(403).json({error:'Esta loja não está vinculada à sua conta.'});return false;}
  if(req.body?.sellerId&&req.body.sellerId!==actor.id){res.status(409).json({error:'Esta leitura foi guardada com outro operador. Entre na conta original para enviá-la; a identificação não será trocada.'});return false;}
  req.replacementRound=round;
  req.body=req.body||{};req.body.sellerId=actor.id;req.body.sellerName=actor.name;
  return true;
}
const replacementQueue=require('../services/stockReplacementQueue');
const replacementReadToken=Symbol('archived-capture-worker');
replacementQueue.get(prisma).setIdentify((capId,photo,ean,meta)=>processarEtiqueta(capId,photo,ean,{
  captureId:meta?.captureId,photoHash:meta?.photoHash,photoRevision:meta?.photoRevision,
  captureContext:meta?.captureContext,
  ocrText:meta?.ocrText,serverRead:meta?.serverRead,serverReadToken:replacementReadToken,
}));
let replacementRecoveryRunning=false;
const replacementRecovery=setInterval(async()=>{
  if(replacementRecoveryRunning)return;replacementRecoveryRunning=true;
  try{await ensureReconstructionSchema();await replacementQueue.get(prisma).reconcile();}
  catch(e){console.warn('[replacement/recovery]',e.message);}
  finally{replacementRecoveryRunning=false;}
},30000);
replacementRecovery.unref();


// Upload em memória pra foto de conferência (máx 12MB), comprimida com sharp -> webp base64.
const captureUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024 },
  fileFilter: (_r, f, cb) => (/^image\//i.test(f.mimetype) ? cb(null, true) : cb(new Error('arquivo não é imagem'))) });
async function shrinkPhoto(buf) {
  // Preserve the uploaded frame, after verifying all pixels. A readable header
  // is not evidence that a truncated image was archived successfully.
  return require('../services/scannerOriginalPhoto').archiveDataUri(buf);
}

// Extrai tamanho da descricao da NFe (mesmo regex do script create-products-from-nfe-pending.js)
function inferSizeFromDescription(description) {
  if (!description) return 'Único';
  const d = String(description).toUpperCase().trim();
  const acessorios = /\b(MEIA|MEIAS|BOLSA|MOCHILA|GARRAFA|TOALHA|VISEIRA|BONE|BONÉ|BANDEIRA|FAIXA|MUNHEQUEIRA|RAQUETE|BOLA|CORDA|CASQUEIRA|GORRO|TOUCA|LUVA|ÓCULOS|OCULOS|RELOGIO|MEDALHA|TROFEU)\b/;
  if (acessorios.test(d)) return 'Único';
  // Padrao: "TAMANHO:38;COR:..."
  const mTamCol = d.match(/TAMANHO:\s*([A-Z0-9]+)\s*[;,]/);
  if (mTamCol) return mTamCol[1];
  const mTam = d.match(/\bTAM\.?\s*(\d{2})\b(?!\s*\/)/);
  if (mTam) return mTam[1];
  const mTamL = d.match(/\bTAM\.?\s*(PP|P|M|G|GG|XGG|XG)\b/);
  if (mTamL) return mTamL[1];
  if (/\b\d{2}\s*[\/\-A]\s*\d{2}\b/.test(d) || /\b\d{2}\s+A\s+\d{2}\b/.test(d)) return '?';
  const mEnd = d.match(/\s(\d{2})\s*$/);
  if (mEnd) return mEnd[1];
  if (/\b(PP|XGG|XG|GG|G|M|P)\b\s*$/.test(d)) {
    const m = d.match(/\b(PP|XGG|XG|GG|G|M|P)\b\s*$/);
    if (m) return m[1];
  }
  return 'Único';
}

// Tamanho lido da ETIQUETA pela VISÃO (foto). A caixa de tênis mostra US/UK/EUR/CM/BR ao
// mesmo tempo → número solto é AMBÍGUO. Regra do dono: NUNCA chutar/converter tamanho.
// Então SÓ aceita: número marcado BR/BRA (ex "BR 38", "BR 39.5") no range 16–48,
// par consecutivo literal (ex "BR 40/41"); letra
// (PP..XGG); ou Único. Qualquer outra coisa (US/UK/CM, número sem BR, "10/11.5", "9.5"
// que viraria "95") → null = placeholder T-<EAN> (confirma na CAIXA ao bipar).
function normalizeScannedSize(raw) {
  if (!raw) return null;
  const s = String(raw).toUpperCase().replace(',', '.').trim();
  if (/^(U|UNICO|ÚNICO)$/.test(s)) return 'Único';
  // Consume the whole printed token before validating; an invalid suffix
  // such as 40/411 or 40/41X must never backtrack to the first endpoint.
  const brValues = [...s.matchAll(/\bBRA?\s*[:\-]?\s*0*([0-9][A-Z0-9.,]*(?:\s*\/\s*[A-Z0-9.,]*)*)/g)];
  if (brValues.length === 1) {
    const size = brValues[0][1].replace(/\s/g, '');
    if (/^\d{2}\/\d{2}$/.test(size) && +size.slice(3) === +size.slice(0, 2) + 1 && size.split('/').every(n => +n >= 16 && +n <= 48)) return size;
    if (/^\d{2}(?:\.5)?$/.test(size)) { const n = +size; if (n >= 16 && n <= 48) return size; }
  }
  const mL = s.match(/^(XXS|XS|S|L|XL|XXL|XXXL|PP|XGG|XG|GG|G|M|P)$/); // letra é universal (roupa)
  // etiqueta em inglês vira a grade BR (dono 19/12; mesma tabela de src/services/tamanhoRoupa.js). 2XL+/XXS: pendente.
  if (mL) return /^(XXS|XXL|XXXL)$/.test(mL[1]) ? null : ({ XS: 'PP', S: 'P', L: 'G', XL: 'GG' })[mL[1]] || mL[1];
  return null; // US/UK/CM/número-sem-BR/multi-valor/lixo → placeholder, nunca chuta
}

// Variantes do código pra casar UPC-12 ↔ GTIN-13/14 (zero à esquerda).
// A caixa traz UPC-12 (ex 195394510652); a NFe salva GTIN-13 (0195394510652).
// O leitor lê 12 díg e não batia no banco. Aqui geramos as duas formas.
function barcodeVariants(code) {
  return barcodePolicy.variants(code);
}

// ============================================================
// TAMANHO MANUAL NO BIPE — regra Adidas (dono 2026-06-10)
// A NFe da Adidas (ALPAR) NÃO traz o tamanho por código (cProd = o
// próprio EAN, descrição só com a faixa "38/43"). O de-para
// código→tamanho vem da CAIXA física. Então: ao bipar produto ADIDAS
// cujo tamanho ainda é placeholder, a tela PEDE o tamanho manual.
// ============================================================

// Tamanho "placeholder" = ainda não confirmado pela caixa física.
// Padrões: 'T-<EAN>' (desvinculo dos chutados), '?' (faixa na NFe), vazio.
function isPlaceholderSize(size) {
  const s = String(size || '').trim();
  return !s || s === '?' || /^T-/i.test(s);
}

function isAdidas(brand) {
  return String(brand || '').toUpperCase().includes('ADIDAS');
}

// Marcas onde o tamanho BR só é confiável LIDO DA CAIXA pela pessoa (NFe/OCR erram):
//  - ADIDAS: a NFe não traz o tamanho (só a faixa).
//  - NIKE: a NFe não traz tamanho E a caixa mostra US/UK/EUR/cm/BR juntos — o OCR
//    confunde (gravava EUR no lugar do BR, ex BECO box BR 41 virou 43). Conferido 2026-06-13.
function needsBoxSize(brand) {
  const b = String(brand || '').toUpperCase();
  return b.includes('ADIDAS') || b.includes('NIKE');
}

// needsSize = bipe de marca-caixa (Adidas/Nike) com tamanho ainda NÃO confirmado por caixa física.
// Cobre placeholder (T-<EAN>/?) E número não-confirmado (sizeConfirmedAt null).
// Confirmou uma vez → nunca mais pede.
function needsManualSize(brand, productSizeRow) {
  if (!needsBoxSize(brand)) return false;
  if (!productSizeRow) return false;
  return !productSizeRow.sizeConfirmedAt;
}

// Decisão do dono (2026-07-15): tamanho não confirmado gera apenas AVISO em
// qualquer marca. Nunca bloqueia a contagem. Conflitos de GTIN, produto inativo
// e loja ausente continuam bloqueando porque impedem identificar o estoque.
function sizeConfirmationBlocksStock() {
  return false;
}

// Um código só pode movimentar estoque quando existe exatamente UMA variante ativa.
// `findFirst` é proibido aqui: em caso de GTIN compartilhado, escolher a primeira linha
// torna o destino dependente da ordem interna do banco.
function chooseUniqueBarcodeCandidate(matched) {
  const rows = Array.isArray(matched) ? matched : [];
  const active = rows.filter((row) => row?.product?.active === true);
  return {
    chosen: rows.length === 1 && active.length === 1 ? active[0] : null,
    found: rows.length > 0,
    duplicate: rows.length > 1,
    inactiveOnly: rows.length > 0 && active.length === 0,
  };
}

// Único ponto que transforma um bipe em saldo. Mantém a gravação do bipe separada,
// mas só aplica quando produto/loja/variante estão inequívocos. Confirmação de
// tamanho nunca bloqueia nenhuma marca. A transação também
// deixa prova no livro-razão.
async function applyBipeIfReady(tx, bipeId) {
  const bipe = await tx.stocktakeBipe.findUnique({ where: { id: bipeId } });

  if (!bipe) return { applied: false, reason: 'bipe_not_found' };
  if (bipe.applied) return { applied:true,idempotent:true,reason:'already_applied' };
  if(bipe.roundId&&(await tx.stocktakeRound.findUnique({where:{id:bipe.roundId},select:{operationType:true}}))?.operationType==='replacement')return {applied:false,reason:'replacement_validation_pending'};
  return { applied:false,reason:bipe.roundId ? 'round_count_only' : 'historical_read_only' };

}

// Normaliza/valida o tamanho digitado. Aceita:
//   calçado: 15–50, meio tamanho com .5 (ex "38.5", "41"), par consecutivo ("40/41")
//   vestuário: PP P M G GG XG XGG EG EGG
//   infantil por idade: 2A–16A (ex "8A", "14A")
//   acessório sem tamanho: U / UNICO / ÚNICO → 'Único'
// Retorna null se não for plausível — NUNCA grava lixo.
function normalizeManualSize(raw) {
  let s = String(raw || '').trim().toUpperCase().replace(',', '.').replace(/\s+/g, '');
  if (!s) return null;
  s = ({ XS: 'PP', S: 'P', L: 'G', XL: 'GG' })[s] || s; // etiqueta em inglês → P/M/G/GG (dono 19/12; tabela em src/services/tamanhoRoupa.js)
  if (/^\d{2}\/\d{2}$/.test(s) && +s.slice(3) === +s.slice(0, 2) + 1 && s.split('/').every(n => +n >= 15 && +n <= 50)) return s;
  if (/^\d{2}(\.5)?$/.test(s)) {
    const n = parseFloat(s);
    return n >= 15 && n <= 50 ? s : null;
  }
  if (/^(PP|P|M|G|GG|XG|XGG|EG|EGG)$/.test(s)) return s;
  if (/^\d{1,2}A$/.test(s)) {
    const n = parseInt(s, 10);
    return n >= 2 && n <= 16 ? s : null;
  }
  if (/^(U|UNICO|ÚNICO)$/.test(s)) return 'Único';
  return null;
}

// Extrai a FAIXA de tamanhos escrita no ITEM do produto (descrição ALPAR/Adidas)
// e devolve a lista de opções pro modal — só os tamanhos POSSÍVEIS daquele produto.
//   "TENIS TURNAROUND 34/39"   → ['34','35','36','37','38','39']
//   "CAMISA ESTRO INF 7A/14A"  → ['7A','8A',...,'14A']
//   "CAMISA ESTRO P/GG"        → ['P','M','G','GG']
//   "TENSAUR SPORT 18/24"      → ['18',...,'24']
// Sem faixa detectável (acessório etc) → null (front usa grade padrão + Único).
const LETTER_SEQ = ['PP', 'P', 'M', 'G', 'GG', 'XG', 'XGG'];
function extractSizeOptions(text) {
  const t = String(text || '').toUpperCase();
  if (!t) return null;
  // idades infantis: 7A/14A
  let m = t.match(/\b(\d{1,2})A\s*\/\s*(\d{1,2})A\b/);
  if (m) {
    const a = parseInt(m[1], 10), b = parseInt(m[2], 10);
    if (a >= 1 && b > a && b <= 16) return Array.from({ length: b - a + 1 }, (_, i) => (a + i) + 'A');
  }
  // numérica (calçado/infantil): 38/43, 34/39, 18/24
  m = t.match(/\b(\d{2})\s*\/\s*(\d{2})\b/);
  if (m) {
    const a = parseInt(m[1], 10), b = parseInt(m[2], 10);
    if (a >= 15 && b > a && b <= 50 && b - a <= 14) return Array.from({ length: b - a + 1 }, (_, i) => String(a + i));
  }
  // letras (vestuário): P/GG, PP/XGG
  m = t.match(/\b(PP|P|M|G|GG|XG|XGG)\s*\/\s*(PP|P|M|G|GG|XG|XGG)\b/);
  if (m) {
    const i0 = LETTER_SEQ.indexOf(m[1]), i1 = LETTER_SEQ.indexOf(m[2]);
    if (i0 >= 0 && i1 > i0) return LETTER_SEQ.slice(i0, i1 + 1);
  }
  return null;
}

// Opções de tamanho pro bipe: tenta o nome do card; se não tiver faixa,
// tenta a descrição da NFe de entrada do próprio código bipado.
async function sizeOptionsForBipe(productName, code, knownSize) {
  // A confirmed catalog variant is one choice, even when its literal size
  // contains a slash. Without that evidence, existing NF-e grade ranges stay
  // ranges; do not reinterpret every "NN/NN" as a paired size.
  const pairedSize = normalizeManualSize(knownSize);
  if (/^\d{2}\/\d{2}$/.test(pairedSize || '')) return [pairedSize];
  let opts = extractSizeOptions(productName);
  if (opts) return opts;
  try {
    const item = await prisma.xmlFiscalItem.findFirst({
      where: { ean: { in: barcodeVariants(code) } },
      select: { description: true },
      orderBy: { createdAt: 'desc' },
    });
    if (item) opts = extractSizeOptions(item.description);
  } catch (_) {}
  return opts;
}

// ============== PÚBLICOS ==============

// GET /api/stocktake/stores → lojas ativas (dropdown)
router.get('/stores', async (_req, res) => {
  try {
    const stores = await prisma.store.findMany({
      where: { active: true },
      select: { id: true, name: true, code: true, mall: true },
      orderBy: { name: 'asc' },
    });
    res.json({ stores });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/stocktake/sellers?storeId=X → vendedores da loja (dropdown)
router.get('/sellers', async (req, res) => {
  try {
    const where = { active: true, role: 'seller' };
    if (req.query.storeId) where.storeId = String(req.query.storeId);
    const sellers = await prisma.user.findMany({
      where,
      select: { id: true, name: true, employeeCode: true, storeId: true },
      orderBy: { name: 'asc' },
    });
    res.json({ sellers });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Aparelhos com leituras de contagem ainda não enviadas (dono 14/11/2026). Só informa contagem;
// nunca cria bipe nem mexe em estoque.
const devicePending=()=>require('../services/scannerDevicePending');
const devicePendingLast=new Map();
// Fica ANTES da trava de administrador: quem informa é o celular do vendedor logado.
router.post('/device-pending', express.json({limit:'32kb'}), authMiddleware, async (req,res)=>{
  try{
    const id=String(req.body?.deviceId||'');const now=Date.now();
    if(now-(devicePendingLast.get(id)||0)<5000)return res.json({ok:true,throttled:true});
    devicePendingLast.set(id,now);if(devicePendingLast.size>5000)devicePendingLast.clear();
    res.json(await devicePending().report(prisma,req.body||{},req.headers['user-agent']));
  }catch(e){res.status(e.status||500).json({ok:false,error:e.message});}
});

// POST /api/stocktake/bipe → registra bipe + retorna produto (se achou)
//
// HOTFIX-BIPE: bipe é SALVO PRIMEIRO (StocktakeBipe.create), só depois
// fazemos lookups que enriquecem o registro. Se lookup falhar, o bipe
// bruto não é perdido. Idempotência opcional via clientScanId (embutido
// no userAgent — sem mudar schema). Logs estruturados pra auditoria.
router.post('/bipe', async (req, res) => {
  try { if(!await authorizeReplacement(req,res))return; } catch(e){return res.status(e.status||500).json({error:e.message})}
  const ip = (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').toString().split(',')[0].trim();
  const uaRaw = (req.headers['user-agent'] || '').toString().slice(0, 160);

  try {
    const { barcode, storeId, sellerId, sellerName, clientScanId, roundId } = req.body || {};
    await rounds.roundForScan(prisma,storeId,roundId);
    const key=rounds.scanKey(roundId,clientScanId);

    if (!barcode) {
      console.log('[bipe] BIPE_RECEBIDO_INVALIDO', JSON.stringify({ motivo: 'barcode_ausente', storeId: storeId || null, sellerId: sellerId || null }));
      return res.status(400).json({ error: 'barcode obrigatório', retry: false });
    }

    const code = String(barcode).trim();
    if (!code) {
      console.log('[bipe] BIPE_RECEBIDO_INVALIDO', JSON.stringify({ motivo: 'barcode_vazio', storeId: storeId || null, sellerId: sellerId || null }));
      return res.status(400).json({ error: 'barcode vazio', retry: false });
    }

    console.log('[bipe] BIPE_RECEBIDO', JSON.stringify({ storeId: storeId || null, sellerId: sellerId || null, barcodeLen: code.length, clientScanId: clientScanId || null }));

    // Idempotência via clientScanId embutido no userAgent (suffix " | cs:<id>")
    // Sem mudar schema — usa userAgent como carrier. Limitação registrada.
    const csId = clientScanId ? String(clientScanId).slice(0, 40).replace(/[^a-zA-Z0-9_-]/g, '') : null;
    const ua = csId ? `${uaRaw} | cs:${csId}` : uaRaw;

    if (csId) {
      // Procura bipe recente (últimos 60s) com mesmo clientScanId pra evitar duplicação
      const sinceMs = new Date(Date.now() - 60_000);
      try {
        const existing = await prisma.stocktakeBipe.findFirst({
          where: {
            barcode: code,
            roundId, scanKey:key, storeId,
            userAgent: { contains: `cs:${csId}` },
          },
          orderBy: { bipedAt: 'desc' },
        });
        if (existing) {
          console.log('[bipe] BIPE_DUPLICADO_IGNORADO', JSON.stringify({ bipeIdExistente: existing.id, clientScanId: csId }));
          // Regra Adidas: checa o estado ATUAL do ProductSize (snapshot pode estar velho)
          let needsSizeIdem = false;
          let sizeOptionsIdem;
          if (existing.productSizeId && needsBoxSize(existing.productBrand)) {
            try {
              const psNow = await prisma.productSize.findUnique({ where: { id: existing.productSizeId }, select: { size: true, sizeConfirmedAt: true } });
              needsSizeIdem = needsManualSize(existing.productBrand, psNow);
              if (needsSizeIdem) sizeOptionsIdem = await sizeOptionsForBipe(existing.productName, code, psNow?.size);
            } catch (_) {}
          }
          return res.json({
            success: true,
            bipeId: existing.id,
            appliedToStock: existing.applied,
            found: existing.found,
            duplicate: existing.duplicate,
            idempotent: true,
            needsSize: needsSizeIdem,
            sizeOptions: sizeOptionsIdem || undefined,
            product: existing.productName ? {
              name: existing.productName,
              brand: existing.productBrand,
              size: existing.productSize,
              sku: null, imageUrl: null, active: true,
            } : null,
          });
        }
      } catch (e) {
        // Falha do check de idempotência não bloqueia: segue criando bipe normal
        console.warn('[bipe] check_idempotencia_falhou:', e.message);
      }
    }

    // ========================================================================
    // PASSO 1: SALVA O BIPE BRUTO IMEDIATAMENTE (antes de qualquer lookup)
    // Garantia: se qualquer etapa seguinte falhar, o bipe não some.
    // ========================================================================
    let bipe;
    try {
      bipe = await rounds.createRoundBipe(prisma, {
          roundId, scanKey:key,
          repeatConfirmedCount:req.body?.repeatConfirmedCount,
          barcode: code,
          storeId: storeId || null,
          sellerId: sellerId || null,
          sellerName: sellerName || null,
          productId: null,
          productSizeId: null,
          productName: null,
          productSize: null,
          productBrand: null,
          found: false,
          duplicate: false,
          ip: ip || null,
          userAgent: ua || null,
      });
      console.log('[bipe] BIPE_SALVO', JSON.stringify({ bipeId: bipe.id, barcode: code, storeId: storeId || null, sellerId: sellerId || null }));
    } catch (e) {
      if(e.repeat)return res.status(409).json({error:e.message,repeat:e.repeat});
      // Falha em criar o bipe bruto é catastrófica — bipe será perdido. Retorna 503 pra cliente retentar.
      console.error('[bipe] BIPE_ERRO_CRIAR_BRUTO', JSON.stringify({ error: e.message, barcode: code }));
      return res.status(503).json({ error: 'Falha ao salvar bipe — tente de novo', retry: true });
    }

    // ========================================================================
    // PASSO 2: lookups enriquecedores (rede de proteção: erros não derrubam o bipe)
    // ========================================================================
    // Casa por barcode tolerando zero à esquerda (UPC-12 ↔ GTIN-13/14).
    let matched = [];
    try {
      matched = await prisma.productSize.findMany({
        where: { barcode: { in: barcodeVariants(code) } },
        include: {
          product: { select: { id: true, name: true, brand: true, sku: true, internalBarcode: true, active: true, imageUrl: true } },
        },
      });
    } catch (e) {
      console.warn('[bipe] BIPE_ETAPA_SECUNDARIA_FALHOU', JSON.stringify({ bipeId: bipe.id, etapa: 'lookup_productSize', error: e.message }));
    }

    if(!matched.length)matched=await aliasRows(prisma,code);
    // FALLBACK NFe — regra CLAUDE.md ativa.
    if (matched.length === 0) {
      try {
        const nfeItem = await prisma.xmlFiscalItem.findFirst({
          where: { ean: { in: barcodeVariants(code) }, productId: { not: null } },
          select: { ean: true, description: true, productId: true, product: { select: { id: true, name: true, brand: true, sku: true, internalBarcode: true, active: true, imageUrl: true } } },
          orderBy: { createdAt: 'desc' },
        });
        if (nfeItem && nfeItem.product) {
          // ADIDAS/NIKE: a NFe não traz o tamanho por código — inferir da descrição dá lixo.
          // Cria como placeholder → modal pede o da caixa (BR). (Nike incluída 2026-06-13.)
          const sizeStr = needsBoxSize(nfeItem.product.brand)
            ? ('T-' + code)
            : inferSizeFromDescription(nfeItem.description);
          try {
            const newSize = await prisma.productSize.create({
              data: { productId: nfeItem.productId, size: sizeStr, barcode: code, stock: 0 },
            });
            matched = [{ id: newSize.id, size: sizeStr, barcode: code, product: nfeItem.product }];
            console.log('[bipe] BIPE_AUTOCRIOU_PRODUCTSIZE', JSON.stringify({ bipeId: bipe.id, productId: nfeItem.productId, size: sizeStr, barcode: code }));
          } catch (e) {
            console.warn('[bipe] BIPE_ETAPA_SECUNDARIA_FALHOU', JSON.stringify({ bipeId: bipe.id, etapa: 'fallback_create_productSize', error: e.message }));
          }
        }
      } catch (e) {
        console.warn('[bipe] BIPE_ETAPA_SECUNDARIA_FALHOU', JSON.stringify({ bipeId: bipe.id, etapa: 'fallback_nfe_query', error: e.message }));
      }
    }

    // CÃ³digo interno identifica o card inteiro, nÃ£o uma numeraÃ§Ã£o isolada.
    // Por isso retornamos o produto mesmo quando ele tem vÃ¡rios tamanhos;
    // o estoque fica pendente de tamanho, sem escolher uma variante por chute.
    let internalProduct = null;
    if (matched.length === 0) {
      try {
        internalProduct = await prisma.product.findFirst({
          where: { internalBarcode: { in: barcodeVariants(code) }, active: true },
          select: {
            id: true, name: true, brand: true, sku: true, internalBarcode: true, active: true, imageUrl: true,
            sizes: { select: { id: true, size: true, barcode: true, sizeConfirmedAt: true, stock: true }, orderBy: { size: 'asc' } },
          },
        });
      } catch (e) {
        console.warn('[bipe] BIPE_ETAPA_SECUNDARIA_FALHOU', JSON.stringify({ bipeId: bipe.id, etapa: 'lookup_internal_barcode', error: e.message }));
      }
    }

    matched=await resolveBarcodeRows(prisma,matched);
    const resolution = chooseUniqueBarcodeCandidate(matched);
    const found = resolution.found || Boolean(internalProduct);
    const duplicate = resolution.duplicate;
    const internalOnlySize = internalProduct?.sizes?.length === 1 ? internalProduct.sizes[0] : null;
    const chosen = resolution.chosen || (internalProduct
      ? { id: internalOnlySize?.id || null, size: internalOnlySize?.size || null, barcode: code, product: internalProduct }
      : null);

    // Snapshot do vendedor (se sellerId enviado e sellerName ausente)
    let sellerNameSnap = sellerName || null;
    if (sellerId && !sellerNameSnap) {
      try {
        const u = await prisma.user.findUnique({ where: { id: sellerId }, select: { name: true } });
        sellerNameSnap = u?.name || null;
      } catch (e) {
        console.warn('[bipe] BIPE_ETAPA_SECUNDARIA_FALHOU', JSON.stringify({ bipeId: bipe.id, etapa: 'lookup_seller', error: e.message }));
      }
    }

    // ========================================================================
    // PASSO 3: enriquece o bipe (update) — não é catastrófico se falhar
    // ========================================================================
    if (found || sellerNameSnap !== sellerName) {
      try {
        await prisma.stocktakeBipe.update({
          where: { id: bipe.id },
          data: {
            sellerName: sellerNameSnap,
            productId: chosen?.product.id || null,
            productSizeId: chosen?.id || null,
            productName: chosen?.product.name || null,
            productSize: chosen?.size || null,
            productBrand: chosen?.product.brand || null,
            found,
            duplicate,
          },
        });
        console.log('[bipe] BIPE_ENRIQUECIDO', JSON.stringify({ bipeId: bipe.id, productId: chosen?.product.id || null, found }));
      } catch (e) {
        console.warn('[bipe] BIPE_ETAPA_SECUNDARIA_FALHOU', JSON.stringify({ bipeId: bipe.id, etapa: 'enriquecer_bipe', error: e.message }));
      }
    }

    if (!found) {
      console.log('[bipe] BIPE_PRODUTO_NAO_ENCONTRADO', JSON.stringify({ bipeId: bipe.id, barcode: code }));
    }

    // ========================================================================
    // PASSO 4: real-time StoreStock (já era protegido por try/catch local)
    // ========================================================================
    let appliedToStock = false;
    let blockedReason = null;
    if (chosen && storeId && chosen.id) {
      try {
        const result = await prisma.$transaction((tx) => applyBipeIfReady(tx, bipe.id));
        appliedToStock = result.applied;
        blockedReason = result.applied ? null : result.reason;
      } catch (e) {
        console.warn('[bipe] BIPE_ETAPA_SECUNDARIA_FALHOU', JSON.stringify({ bipeId: bipe.id, etapa: 'storestock_apply', error: e.message }));
        blockedReason = 'stock_apply_failed';
      }
    } else if (chosen && !chosen.id) {
      blockedReason = 'missing_size';
    } else if (duplicate) {
      blockedReason = 'ambiguous_barcode';
    } else if (resolution.inactiveOnly) {
      blockedReason = 'inactive_product';
    } else if (!storeId) {
      blockedReason = 'missing_store';
    }

    // Regra Adidas (dono 2026-06-10): tamanho não-confirmado → frontend pede o número da caixa.
    // As opções vêm da FAIXA escrita no item (dono 2026-06-11): só os tamanhos daquele produto.
    const needsSizeResp = chosen ? (!chosen.id || needsManualSize(chosen.product.brand, chosen)) : false;
    const internalSizeOptions = internalProduct?.sizes?.map((s) => ({
      size: s.size,
      stock: s.stock,
      productSizeId: s.id,
      barcode: s.barcode,
    })) || [];
    const sizeOptionsResp = needsSizeResp
      ? (internalSizeOptions.length ? internalSizeOptions : await sizeOptionsForBipe(chosen.product.name, code, chosen.size))
      : null;

    // CHECAGEM INTELIGENTE (dono 2026-06-11): contraprova pelo COMPRADO — Σbipes do código
    // não pode passar do comprado. Passou => alerta na tela (registro fica; regra: conferir, não apagar).
    let alertaDup = null;
    if (chosen?.id) {
      try {
        const psRow = await prisma.productSize.findUnique({ where: { id: chosen.id }, select: { stock: true } });
        const comprado = (psRow && psRow.stock) || 0;
        const jaBipados = await prisma.stocktakeBipe.count({ where: { barcode: code, roundId, storeId, excludedAt:null } });
        if (comprado > 0 && jaBipados > comprado) alertaDup = '⚠ Este código já tem ' + jaBipados + ' bipes e o COMPRADO é ' + comprado + ' — possível DUPLICADO, confira na prateleira';
      } catch (_) {}
    }

    require('../ai/rede/ganchos').bipeRegistrado(bipe.id);
    res.json({
      success: true,
      bipeId: bipe.id,
      appliedToStock,
      found,
      duplicate,
      blockedReason: blockedReason || undefined,
      alerta: alertaDup || undefined,
      needsSize: needsSizeResp,
      sizeOptions: sizeOptionsResp || undefined,
      product: chosen
        ? {
            name: chosen.product.name,
            brand: chosen.product.brand,
            size: chosen.size,
            sku: chosen.product.sku,
            internalBarcode: chosen.product.internalBarcode || null,
            imageUrl: chosen.product.imageUrl,
            active: chosen.product.active,
          }
        : null,
      candidates: duplicate ? matched.map((m) => ({ name: m.product.name, size: m.size, sku: m.product.sku, active: m.product.active })) : undefined,
    });
  } catch (err) {
    console.error('[bipe] BIPE_ERRO', JSON.stringify({ error: err.message }));
    res.status(err.status || 500).json({ error: err.message, retry: !err.status });
  }
});

// POST /api/stocktake/bipe/:id/size (PÚBLICO) — vendedor informa o TAMANHO lido na CAIXA física.
// Regra Adidas (dono 2026-06-10): a NFe não traz tamanho por código → ao bipar Adidas
// com tamanho placeholder a tela pede o número da caixa. Aqui ele é gravado.
// Proteções: só preenche PLACEHOLDER (nunca sobrescreve tamanho real já confirmado);
// valida formato plausível; recusa tamanho que já existe noutro código do mesmo card.
router.post('/bipe/:id/size', async (req, res) => {
  try {const b=await prisma.stocktakeBipe.findUnique({where:{id:req.params.id}});if(!await authorizeReplacement(req,res,b?.roundId))return;}catch(e){return res.status(e.status||500).json({error:e.message})}
  try {
    const size = normalizeManualSize(req.body?.size);
    if (!size) {
      return res.status(400).json({ error: 'Tamanho inválido. Use número (ex: 41, 38.5), tamanho duplo (40/41, 42/43), letra (P, M, G, GG) ou idade (8A).' });
    }
    const bipe = await prisma.stocktakeBipe.findUnique({ where: { id: req.params.id } });
    if (!bipe) return res.status(404).json({ error: 'Bipe não encontrado' });
    if (bipe.roundId) {
      const round = await prisma.stocktakeRound.findUnique({where:{id:bipe.roundId}});
      if (bipe.excludedAt || !round || !['counting','review'].includes(round.status)) return res.status(409).json({error:'Esta leitura está encerrada ou retirada da contagem.'});
    }
    if (!bipe.productSizeId) return res.status(400).json({ error: 'Bipe sem produto vinculado — bipe de novo' });
    if (bipe.duplicate) return res.status(409).json({ error: 'Código de barras ambíguo. Resolva o conflito de GTIN antes de confirmar tamanho.', conflict: true });

    const ps = await prisma.productSize.findUnique({
      where: { id: bipe.productSizeId },
      select: { id: true, size: true, barcode: true, productId: true, sizeConfirmedAt: true },
    });
    if (!ps) return res.status(404).json({ error: 'Tamanho do produto não existe mais' });

    const barcodeMatches = ps.barcode ? await prisma.productSize.findMany({
      where: { barcode: { in: barcodeVariants(ps.barcode) } },
      select: { id: true, productId: true },
      take: 3,
    }) : [];
    if (barcodeMatches.length > 1) {
      return res.status(409).json({ error: 'Este GTIN está vinculado a mais de uma variante. O estoque ficou bloqueado para evitar escolher o card errado.', conflict: true });
    }

    // Já confirmado por CAIXA antes (1 código = 1 tamanho, pra sempre).
    // O mesmo valor pode apenas concluir um bipe pendente; valor diferente nunca sobrescreve.
    const alreadySet = Boolean(ps.sizeConfirmedAt && !isPlaceholderSize(ps.size));
    if (alreadySet && ps.size !== size) {
      return res.status(409).json({ error: `Este código já foi confirmado como tamanho ${ps.size}. Não foi alterado.`, conflict: true });
    }

    // Conflito: o MESMO card já tem esse tamanho noutro código.
    // CAIXA VENCE CHUTE (dono 2026-06-10: "eu nao tenho autonomia pra escolher o tamanho"):
    //   - se o ocupante NUNCA foi confirmado por caixa (chute de importação) → REMANEJA:
    //     ocupante volta pra placeholder (vai pedir tamanho quando for bipado) e o
    //     código bipado AGORA (caixa na mão) fica com o número.
    //   - se o ocupante FOI confirmado por caixa → conflito real entre 2 leituras → 409.
    const clash = alreadySet ? null : await prisma.productSize.findFirst({
      where: { productId: ps.productId, size, NOT: { id: ps.id } },
      select: { id: true, barcode: true, sizeConfirmedAt: true },
    });

    if (clash && clash.sizeConfirmedAt) {
      console.warn('[bipe] SIZE_CONFLITO_CONFIRMADO', JSON.stringify({ bipeId: bipe.id, productId: ps.productId, size, barcodeNovo: ps.barcode, barcodeJaTem: clash.barcode }));
      return res.status(409).json({ error: `O tamanho ${size} já foi CONFIRMADO em outro código deste produto. Confira o número na caixa — se a caixa diz ${size} mesmo, avise o admin.`, conflict: true });
    }

    const now = new Date();
    const applyResult = await prisma.$transaction(async (tx) => {
      if (clash) {
        // chute do ocupante → placeholder único ('T-<barcode>'; sem barcode usa o id)
        const ph = 'T-' + (clash.barcode || clash.id.slice(0, 12));
        await tx.productSize.update({ where: { id: clash.id }, data: { size: ph, sizeConfirmedAt: null } });
        await tx.stocktakeBipe.updateMany({ where: { productSizeId: clash.id }, data: { productSize: ph } });
        console.log('[bipe] SIZE_REMANEJADO_CHUTE', JSON.stringify({ productId: ps.productId, size, deBarcode: clash.barcode, paraBarcode: ps.barcode }));
      }
      if (!alreadySet) {
        await tx.productSize.update({ where: { id: ps.id }, data: { size, sizeConfirmedAt: now } });
      }
      // Snapshot de TODOS os bipes desse código fica consistente na revisão do admin
      await tx.stocktakeBipe.updateMany({ where: { productSizeId: ps.id }, data: { productSize: alreadySet ? ps.size : size } });
      return applyBipeIfReady(tx, bipe.id);
    });
    console.log('[bipe] SIZE_MANUAL_GRAVADO', JSON.stringify({ bipeId: bipe.id, productSizeId: ps.id, barcode: ps.barcode, size: alreadySet ? ps.size : size, remanejou: !!clash, applied: applyResult.applied }));
    res.json({ ok: true, size: alreadySet ? ps.size : size, moved: !!clash, alreadySet, appliedToStock: applyResult.applied, blockedReason: applyResult.applied ? undefined : applyResult.reason });
  } catch (e) {
    console.error('[bipe] SIZE_MANUAL_ERRO', JSON.stringify({ error: e.message }));
    res.status(500).json({ error: e.message });
  }
});

// GET /api/stocktake/lookup/:barcode (PÚBLICO) — só CONSULTA se o código é reconhecido (NÃO grava bipe)
router.get('/lookup/:barcode', async (req, res) => {
  try {
    const code = String(req.params.barcode || '').trim();
    if (!code) return res.status(400).json({ error: 'barcode vazio' });
    if (isWebsiteBarcode(code)) return res.status(400).json({ error: WEBSITE_BARCODE_ERROR, code: WEBSITE_BARCODE_ERROR_CODE });
    let sizes = await prisma.productSize.findMany({ where: { barcode: { in: barcodeVariants(code) } }, include: { product: { select: { id: true, name: true, brand: true, sku: true, internalBarcode: true, active: true, price: true, promoPrice: true } } }, take: 5 });
    if(!sizes.length)sizes=await aliasRows(prisma,code);
    sizes=await resolveBarcodeRows(prisma,sizes);
    const active = sizes.filter((s) => s.product && s.product.active);
    if (active.length) {
      if (sizes.length > 1) return res.json({ recognized: true, ambiguous: true, product: null });
      const s = active[0];
      return res.json({ recognized: true, ambiguous: false, product: { id: s.product.id, productSizeId: s.id, name: s.product.name, brand: s.product.brand, size: s.size, sizeConfirmedAt: s.sizeConfirmedAt, price: s.product.price, promoPrice: s.product.promoPrice, internalBarcode: s.product.internalBarcode || null } });
    }
    const internal = await prisma.product.findFirst({
      where: { internalBarcode: { in: barcodeVariants(code) }, active: true },
      select: {
        id: true, name: true, brand: true, sku: true, internalBarcode: true, price: true, promoPrice: true,
        sizes: { select: { id: true, size: true, barcode: true, stock: true, sizeConfirmedAt: true }, orderBy: { size: 'asc' } },
      },
    });
    if (internal) {
      return res.json({
        recognized: true,
        ambiguous: false,
        needsSize: internal.sizes.length > 1,
        sizeOptions: internal.sizes.map((s) => ({ productSizeId: s.id, size: s.size, stock: s.stock, barcode: s.barcode })),
        product: { id: internal.id, productSizeId: internal.sizes.length === 1 ? internal.sizes[0].id : null, name: internal.name, brand: internal.brand, size: internal.sizes.length === 1 ? internal.sizes[0].size : null, sizeConfirmedAt: internal.sizes.length === 1 ? internal.sizes[0].sizeConfirmedAt : null, sku: internal.sku, internalBarcode: internal.internalBarcode, price: internal.price, promoPrice: internal.promoPrice },
      });
    }
    const x = await prisma.xmlFiscalItem.findFirst({ where: { ean: code }, select: { id: true, description: true } });
    res.json({ recognized: false, inNfe: !!x, nfeDescription: x ? x.description : null });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/stocktake/capture (PÚBLICO) — equipe bate foto de produto NÃO reconhecido.
// FormData: barcode?, storeId?, sellerId?, sellerName?, note?, bipeId?, files[] (1-4 fotos)
router.post('/capture',
  (req, res, next) => captureUpload.array('files', 4)(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    next();
  }),
  async (req, res) => {
    try {
      if(!await authorizeReplacement(req,res))return;
      const { barcode, storeId, sellerId, sellerName, note, bipeId, roundId, clientScanId } = req.body || {};
      await rounds.roundForScan(prisma,storeId,roundId);
      const key=rounds.scanKey(roundId,clientScanId);
      const files = req.files || [];
      if (!files.length && !barcode) return res.status(400).json({ error: 'mande ao menos uma foto ou o código' });
      const shots = [];
      for (const f of files.slice(0, 4)) shots.push(await shrinkPhoto(f.buffer));
      const cap = await rounds.createRoundCapture(prisma, { roundId,scanKey:key,
        barcode: barcode ? String(barcode).trim() : null,
        storeId: storeId || null, sellerId: sellerId || null, sellerName: sellerName ? String(sellerName).slice(0, 80) : null,
        note: note ? String(note).slice(0, 500) : null,
        photo: shots[0] || null, photos: shots.length > 1 ? shots.slice(1) : undefined,
        bipeId: bipeId || null, status: 'pendente',
      });
      res.json({ ok: true, id: cap.id, fotos: shots.length });
    } catch (e) { console.error('[capture] erro:', e.message); res.status(e.status || 500).json({ error: e.message }); }
  }
);

// POST /api/stocktake/etiqueta (PÚBLICO) — modo scanner de etiquetas (Nike/FIBER: o de-para código↔produto
// só existe na etiqueta física). FLUXO: salva a foto e responde {salvo:true} NA HORA (a pessoa segue pro
// próximo produto); o reconhecimento (visão) + vínculo rodam em BACKGROUND e o front consulta /etiqueta-status.
//   a) sku lido casa ProductSize.barcode (cProd, ex FIBER) -> barcode vira o EAN + bipes órfãos casam + StoreStock
//   b) ean já existe em ProductSize -> religa bipes órfãos
//   c) nome lido casa EXATAMENTE 1 card ativo -> vincula (cria tamanho stock=0; 2+ candidatos = pendente)
// O VÍNCULO TARDIO TAMBÉM É CONTAGEM (dono 2026-06-11: cada foto de etiqueta = 1 peça na mão).
// Captura vinculada pela visão/cron SEM bipe síncrono (câmera não leu o código na hora) ganha o
// StocktakeBipe aqui — senão a peça some do ranking e do físico. bipedAt = hora da foto (dia certo).
async function garantirBipeDaCaptura(capId, pid, psId, barcodePref, expectedPhoto) {
  try {
    return await prisma.$transaction(async tx => {
      // Recovery and scanner writes lock the round before a capture. Read its
      // context without a lock, then revalidate after acquiring that order.
      const initial = await tx.productCapture.findUnique({ where: { id: capId } });
      if (!initial) return null;
      if (initial.roundId) await tx.$queryRaw`SELECT id FROM "StocktakeRound" WHERE id = ${initial.roundId} FOR SHARE`;
      await tx.$queryRaw`SELECT id FROM "ProductCapture" WHERE id = ${capId} FOR UPDATE`;
      const cap = await tx.productCapture.findUnique({ where: { id: capId } });
      if (!cap || cap.excludedAt || cap.status==='descartado') return null;
      if (['roundId','storeId','scanKey','barcode','sellerId','sellerName','photo'].some(key=>cap[key]!==initial[key]) ||
          capturePhotos.revisionOf(cap.note)!==capturePhotos.revisionOf(initial.note)) return null;
      // New manual captures acquire their first bipe through a camera request
      // with a decoded barcode, never through OCR or the background status job.
      if (capturePhotos.revisionOf(cap.note) && !cap.bipeId) return null;
      if (expectedPhoto && (cap.photo !== expectedPhoto.photo || capturePhotos.revisionOf(cap.note) !== expectedPhoto.photoRevision)) return null;
      if (expectedPhoto?.context && ['roundId','storeId','scanKey','sellerId'].some(key=>cap[key]!==expectedPhoto.context[key])) return null;
      // A reference/size or a saved photograph is not an actually read barcode.
      if (!cap.barcode || !barcodePref || !barcodeVariants(cap.barcode).includes(barcodePref)) return null;
      if (cap.roundId) {
        const round=await tx.stocktakeRound.findUnique({where:{id:cap.roundId}});
        if(!round||!['counting','review'].includes(round.status)||round.storeId!==cap.storeId)return null;
      }
      const ps = await tx.productSize.findUnique({ where: { id: psId }, include: { product: true } });
      if (!ps || ps.productId !== pid) return null;
      let bipeId = cap.bipeId;
      const data = { barcode: barcodePref,
        productId: ps.productId, productSizeId: ps.id, productName: ps.product.name,
        productSize: ps.size, productBrand: ps.product.brand, found: true, duplicate: false };
      if (bipeId) {
        const bipe = await tx.stocktakeBipe.findUnique({ where: { id: bipeId } });
        if (!bipe || bipe.excludedAt || (bipe.roundId||null)!==(cap.roundId||null) || bipe.storeId!==cap.storeId || (bipe.applied && bipe.productSizeId !== ps.id)) return null;
        if (!bipe.applied) await tx.stocktakeBipe.update({ where: { id: bipeId }, data });
        else if (barcodePref && bipe.productSizeId === ps.id) await tx.stocktakeBipe.update({where:{id:bipeId},data:{barcode:barcodePref}});
      } else {
        const bipe = await tx.stocktakeBipe.create({ data: { ...data, roundId:cap.roundId||null, storeId: cap.storeId,
          sellerId: cap.sellerId, sellerName: cap.sellerName, applied: false,
          userAgent: 'scanner-etiqueta', bipedAt: cap.createdAt } });
        bipeId = bipe.id;
        await tx.productCapture.update({ where: { id: cap.id }, data: { bipeId } });
      }
      const result = await applyBipeIfReady(tx, bipeId);
      return { bipeId, applied: result.applied, blockedReason: result.applied ? null : result.reason,
        needsSize: needsManualSize(ps.product.brand, ps) };
    });
  } catch (e) { console.warn('[etiqueta] bipe-tardio falhou:', e.message); return null; }
}

// Extrai o PRIMEIRO objeto {...} balanceado de um texto (conserta a raiz das "510 não-lidas":
// o match guloso /\{[\s\S]*\}/ pegava lixo depois do JSON e estourava "Unexpected non-whitespace after").
function parseJsonSeguro(t) {
  if (!t) return null;
  const start = t.indexOf('{');
  if (start < 0) return null;
  let depth = 0, quoted = false, escaped = false;
  for (let i = start; i < t.length; i++) {
    const c = t[i];
    if (quoted) { if (escaped) escaped = false; else if (c === '\\') escaped = true; else if (c === '"') quoted = false; continue; }
    if (c === '"') quoted = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) { try { return JSON.parse(t.slice(start, i + 1)); } catch (_) { return null; } }
  }
  return null;
}

function archivedCaptureRead(capture,photo,ean,meta){
  const observed=meta?.serverRead;
  // Only the server's queue callback can provide this capability. HTTP text
  // and stored notes never acquire an archived-photo verdict by naming fields.
  if(meta?.serverReadToken!==replacementReadToken||!observed||observed.pending||observed.conflict||observed.reason||
    observed.source!=='archived-photo-local-ocr-v1'||meta.captureId!==capture.id||
    !meta.captureContext||['roundId','storeId','scanKey','sellerId'].some(key=>capture[key]!==meta.captureContext[key])||
    !meta.photoRevision||capturePhotos.revisionOf(capture.note)!==meta.photoRevision||capture.photo!==photo||
    typeof photo!=='string'||!photo.startsWith('data:image/')||
    !/^[a-f0-9]{64}$/.test(meta.photoHash||'')||require('node:crypto').createHash('sha256').update(photo).digest('hex')!==meta.photoHash||
    !barcodePolicy.isScanCode(ean)||barcodePolicy.identity(ean)!==barcodePolicy.identity(capture.barcode)||
    !Array.isArray(observed.decodedBarcodes)||observed.decodedBarcodes.length!==1||
    barcodePolicy.identity(observed.decodedBarcodes[0])!==barcodePolicy.identity(capture.barcode)||
    !Array.isArray(observed.references)||!observed.references.length||
    observed.references.some(ref=>typeof ref!=='string'||!ref.trim()||ref.length>50)||typeof observed.size!=='string')return null;
  const size=normalizeScannedSize('BR '+observed.size);
  if(!size||size!==observed.size)return null;
  const brands=[...new Set([...String(observed.text||'').toUpperCase().matchAll(/\b(SKECHERS|NIKE|ADIDAS|FIBER|TOPPER|MIZUNO|ASICS|PUMA|FILA|REEBOK|OLYMPIKUS|UMBRO|EVERLAST|NEW BALANCE|UNDER ARMOUR)\b/g)].map(match=>match[1]))];
  if(brands.length>1)return null;
  // Geometry already paired the Brazilian scale and full printed reference.
  // Re-parsing flattened OCR text here would discard that same-photo evidence.
  return {codigos:[...observed.references],sku:observed.references[0],ean,
    tamanho:'BR '+size,marca:brands[0]||null,source:observed.source};
}

async function processarEtiqueta(capId, photo, eanLocal, meta) {
  const capture = await prisma.productCapture.findUnique({ where: { id: capId } });
  if (!capture || capture.excludedAt || capture.status === 'descartado') return;
  if (capturePhotos.revisionOf(capture.note) && !capture.bipeId) return;
  if (meta?.photoRevision && (capturePhotos.revisionOf(capture.note) !== meta.photoRevision || capture.photo !== photo)) return;
  if (!capture.barcode) return { vinculado: false, mensagem: 'Foto salva. Aguardando código de barras.' };
  const ean = eanLocal || capture.barcode;
  // An unreadable photograph stays saved and pending. Never substitute SKU,
  // catalogue barcode or OCR digits for the barcode actually decoded/received.
  if (!ean || !capture.barcode) return { vinculado: false, mensagem: 'Foto salva. Aguardando código de barras.' };
  const hasServerRead=!!meta&&Object.prototype.hasOwnProperty.call(meta,'serverRead');
  const lido=hasServerRead?archivedCaptureRead(capture,photo,ean,meta):(parseScannerText(meta?.ocrText)||meta?.previousRead||null);
  if(hasServerRead&&!lido)return {vinculado:false,reason:'photo_evidence_conflict',mensagem:'A conferência não corresponde à foto atual desta peça.'};
  const scannedSize = normalizeScannedSize(lido?.tamanho);
  const match = barcodePolicy.isInternalCode(ean)
    ? await matchInternalBarcode(prisma, ean, scannedSize)
    : await learnScannerBarcode(prisma, { barcode: ean, read: lido, size: scannedSize });
  let vinculado = match.reason === 'matched';
  let bipesCasados = 0;
  const cardNome = match.name, matchedProductId = match.productId, psId = match.productSizeId;
  if (vinculado && psId) {
    const linked = await garantirBipeDaCaptura(capId, matchedProductId, psId, ean, meta?.photoRevision ? {
      photo,photoRevision:meta.photoRevision,...(hasServerRead?{context:meta.captureContext}:{}),
    } : null);
    bipesCasados = linked ? 1 : 0;
    if (!linked) vinculado = false;
  }
  const mensagem = vinculado
    ? '✓ ' + (cardNome || '').slice(0, 60) + (bipesCasados ? ' — ' + bipesCasados + ' bipe(s) casaram' : ' — vinculado')
    : scannerPendingMessage(meta?.ocrText, lido, match.reason);
  const savedRead = lido || { ocrStatus: meta?.ocrText ? 'validation_rejected' : 'no_text',
    preview: String(meta?.ocrText || '').slice(0, 120) };
  const finalCapture=await prisma.$transaction(async tx=>{
    // Exclusion locks the round first. A late recognition result must either
    // finish before that correction or observe the excluded/closed state.
    if(capture.roundId)await tx.$queryRaw`SELECT id FROM "StocktakeRound" WHERE id=${capture.roundId} FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM "ProductCapture" WHERE id=${capId} FOR UPDATE`;
    const current=await tx.productCapture.findUnique({where:{id:capId}});
    if(!current||current.excludedAt||current.status==='descartado')return null;
    if(['roundId','storeId','scanKey','barcode','sellerId'].some(key=>current[key]!==capture[key]))return null;
    let replacementRound=false;
    if(capture.roundId){
      const round=await tx.stocktakeRound.findUnique({where:{id:capture.roundId},select:{status:true,storeId:true,operationType:true}});
      if(!round||!['counting','review'].includes(round.status)||round.storeId!==current.storeId)return null;
      replacementRound=round.operationType==='replacement';
    }
    if(meta?.photoRevision&&(capturePhotos.revisionOf(current.note)!==meta.photoRevision||current.photo!==photo))return null;
    // A manual/verified application can finish while this older OCR is still
    // running, without changing the photo revision. Re-read under the same
    // round -> capture -> bipe lock order before touching its saved snapshot.
    if(current.bipeId){
      await tx.$queryRaw`SELECT id FROM "StocktakeBipe" WHERE id=${current.bipeId} FOR UPDATE`;
      const currentBipe=await tx.stocktakeBipe.findUnique({where:{id:current.bipeId},select:{applied:true}});
      const currentCheck=replacementRound?await tx.stockReplacementCheck.findUnique({where:{bipeId:current.bipeId},select:{appliedAt:true,reversedAt:true}}):null;
      if(currentBipe?.applied||(currentCheck?.appliedAt&&!currentCheck.reversedAt))return {bipeId:current.bipeId,preservedApplied:true};
    }
    const data={
      barcode:ean||null,
      note:capturePhotos.photoNote(current.note,'etiqueta '+mensagem+' '+JSON.stringify(savedRead)),
      status:vinculado?'vinculado':'pendente',matchedProductId:matchedProductId||null,resolvedAt:new Date(),
    };
    const saved=await tx.productCapture.updateMany({where:{id:capId,excludedAt:null,status:{not:'descartado'},photo:current.photo,note:current.note},data});
    return saved.count===1?{bipeId:current.bipeId}:null;
  });
  if(!finalCapture)return;
  if(finalCapture.preservedApplied)return {vinculado:true,mensagem:'Leitura já aplicada; vínculo preservado.'};
  if(!meta?.serverRead)await replacement.enqueue(prisma,finalCapture?.bipeId);
  return { vinculado, mensagem };
}

// Automatic recognition records the read code and OCR result, not a photograph.
// Saving a camera frame is reserved for the explicit manual /etiqueta action.
const recognizeAutomatic = createAutomaticRecognizer({ db: prisma, normalizeScannedSize,
  needsManualSize, sizeOptionsForBipe });
router.post('/recognize', async (req, res) => {
  try {
    if(!await authorizeReplacement(req,res))return;
    const result = await recognizeAutomatic(req.body || {}, {
      ip: (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').toString().split(',')[0].trim(),
    });
    if(req.replacementRound){const b=result.bipeId?await prisma.stocktakeBipe.findUnique({where:{id:result.bipeId}}):null;result.complete=!!b?.applied;result.appliedToStock=!!b?.applied;result.blockedReason=b?.applied?null:'replacement_validation_pending';if(b)replacement.enqueue(prisma,b.id);}
    res.json(result);
  } catch (error) {
    res.status(error.status || 500).json({ ok: false, error: error.message,
      barcodeRequired: error.barcodeRequired || undefined, repeat: error.repeat || undefined });
  }
});

router.post('/etiqueta',
  (req, res, next) => captureUpload.single('file')(req, res, (err) => (err ? res.status(400).json({ error: err.message }) : next())),
  async (req, res) => {
    let savedPhotoAck = null;
    try {
      if (!req.file) return res.status(400).json({ error: 'sem foto' });
      if(!await authorizeReplacement(req,res))return;
      const { storeId, sellerId, sellerName, eanLocal, clientScanId, ocrText, roundId, photoRevision } = req.body || {};
      await rounds.roundForScan(prisma,storeId,roundId);
      const key=rounds.scanKey(roundId,clientScanId);
      const photo = await shrinkPhoto(req.file.buffer);
      let eanCam = eanLocal ? String(eanLocal).replace(/\D/g, '') : null;
      // Persist first. Barcode/OCR work must never block the manual-photo ACK.
      // Save the frame independently of barcode recognition. A pending photo
      // belongs to this one physical piece, store and round; it is not a bipe.
      const queue=req.replacementRound?replacementQueue.get(prisma):null;
      if(queue)await queue.start();
      const savedPhoto = await capturePhotos.savePhoto(prisma, { storeId, sellerId, sellerName,
        roundId, scanKey: key, photo, barcode: eanCam, photoRevision }, queue?{afterSave:async(tx,capture)=>{
          const confirmed=await require('../services/scannerRepeatConfirmation').record(tx,capture,{
            actorId:req.userId,confirmedCount:req.body.repeatConfirmedCount,photo,photoRevision,barcode:eanCam,
          });
          return queue.enqueueCapture(confirmed,{tx});
        }}:{});
      const previousCapture = savedPhoto.capture;
      const photoAck = { ok: true, salvo: true, photoSaved: true, capId: previousCapture.id,
        photoRevision: savedPhoto.photoRevision, receivedPhotoRevision: savedPhoto.receivedPhotoRevision };
      savedPhotoAck = photoAck;
      if (savedPhoto.stale) return res.json({ ...photoAck, stale: true, barcodeRequired: !previousCapture.barcode });
      // UPC/EAN aliases of the same read keep the barcode already tied to its
      // scanKey, so a retry cannot conflict with its own existing bipe.
      if (previousCapture.barcode) eanCam = previousCapture.barcode;
      if (!eanCam) return res.json({ ...photoAck, barcodeRequired: true,
        error: 'Foto salva. Continue com a mesma etiqueta para ler o código de barras.' });

      // O SCANNER TAMBÉM É CONTAGEM (dono 2026-06-11: equipe usa o scanner no lugar do bipe).
      // Código lido pela câmera => registra StocktakeBipe igual ao bipe normal: achou card -> conta no físico;
      // não achou -> órfão (casa sozinho quando a etiqueta for vinculada).
      let bipeId = null, alertaDup = null, scanResult = null;
      if (eanCam && eanCam.length >= 8) {
        try {
          const variants = barcodeVariants(eanCam);
          const csId = clientScanId ? String(clientScanId).slice(0, 40).replace(/[^a-zA-Z0-9_-]/g, '') : null;
          const userAgent = csId ? `scanner-etiqueta | cs:${csId}` : 'scanner-etiqueta';
          let bipe = csId ? await prisma.stocktakeBipe.findFirst({
            where: { barcode: eanCam, storeId, roundId, scanKey:key },
            orderBy: { bipedAt: 'desc' },
          }) : null;
          let ps = null;
          let resolution = null;
          if (!bipe) {
            const rows = await prisma.productSize.findMany({
              where: { barcode: { in: variants } },
              include: { product: { select: { id: true, name: true, brand: true, active: true } } },
              take: 3,
            });
            if(!rows.length)rows.push(...await aliasRows(prisma,eanCam));
            resolution = chooseUniqueBarcodeCandidate(await resolveBarcodeRows(prisma,rows));
            ps = resolution.chosen;
            bipe = await rounds.createRoundBipe(prisma, { captureId:previousCapture.id,roundId,scanKey:key,repeatConfirmedCount:req.body.repeatConfirmedCount,
              barcode: eanCam, storeId: storeId || null, sellerId: previousCapture.sellerId || null,
              sellerName: previousCapture.sellerName || null,
              bipedAt: previousCapture.createdAt,
              productId: ps ? ps.productId : null, productSizeId: ps ? ps.id : null,
              productName: ps ? ps.product.name : null, productSize: ps ? ps.size : null, productBrand: ps ? ps.product.brand : null,
              found: resolution.found, duplicate: resolution.duplicate, applied: false,
              ip: (req.headers['x-forwarded-for'] || '').toString().split(',')[0].trim() || null,
              userAgent,
            });
          } else if (bipe.productSizeId) {
            ps = await prisma.productSize.findUnique({
              where: { id: bipe.productSizeId },
              include: { product: { select: { name: true, brand: true, active: true } } },
            });
          }
          bipeId = bipe.id;
          const applied = await prisma.$transaction((tx) => applyBipeIfReady(tx, bipe.id));
          const needsSize = Boolean(ps && needsManualSize(ps.product.brand, ps));
          scanResult = {
            bipeId,
            found: bipe.found,
            duplicate: bipe.duplicate,
            appliedToStock: applied.applied,
            blockedReason: applied.applied ? null : applied.reason,
            needsSize,
            sizeOptions: needsSize ? await sizeOptionsForBipe(ps.product.name, eanCam, ps.size) : null,
            product: ps ? { name: ps.product.name, brand: ps.product.brand, size: ps.size, sku: null, imageUrl: null, active: ps.product.active } : null,
          };
          // CHECAGEM INTELIGENTE: Σbipes do código não pode passar do COMPRADO — passou => alerta (registro fica)
          if (ps && (ps.stock || 0) > 0) {
            const jaBipados = await prisma.stocktakeBipe.count({ where: { barcode: eanCam,roundId,storeId,excludedAt:null } });
            if (jaBipados > ps.stock) alertaDup = '⚠ Este código já tem ' + jaBipados + ' bipes e o COMPRADO é ' + ps.stock + ' — possível DUPLICADO, confira na prateleira';
          }
        } catch (e) { if(e.status)throw e;console.warn('[etiqueta] bipe do scanner falhou:', e.message); }
      }
      if (!bipeId) return res.json({ ...photoAck, barcodeRequired: false, pending: true,
        error: 'Foto salva. Aguardando registrar o código; tentando novamente.' });
      const cap = await prisma.$transaction(async tx => {
        await rounds.roundForScan(tx,storeId,roundId,true);
        await tx.$queryRaw`SELECT id FROM "ProductCapture" WHERE id = ${previousCapture.id} FOR UPDATE`;
        const current = await tx.productCapture.findUnique({ where: { id: previousCapture.id } });
        if (current.excludedAt) return null;
        if (current.barcode && !barcodeVariants(current.barcode).includes(eanCam)) rounds.fail('Código diferente da peça em leitura.');
        if (current.photo !== photo || capturePhotos.revisionOf(current.note) !== savedPhoto.photoRevision) {
          await tx.productCapture.update({ where: { id: current.id }, data: { barcode: eanCam, bipeId } });
          return null;
        }
        let alreadyApplied=false,appliedCheck=null;
        if(req.replacementRound){
          await tx.$queryRaw`SELECT id FROM "StocktakeBipe" WHERE id=${bipeId} FOR UPDATE`;
          const linked=await tx.stocktakeBipe.findUnique({where:{id:bipeId},select:{applied:true}});
          appliedCheck=await tx.stockReplacementCheck.findUnique({where:{bipeId},select:{appliedAt:true,reversedAt:true}});
          alreadyApplied=!!linked?.applied&&!!appliedCheck?.appliedAt&&!appliedCheck.reversedAt;
        }
        const pendingReason=req.replacementRound&&!alreadyApplied?replacementQueue.pendingReason(current.note):null;
        if(pendingReason)await replacementQueue.syncPendingCheck(tx,current,bipeId,pendingReason);
        return tx.productCapture.update({ where: { id: current.id }, data: { barcode: eanCam, bipeId,
          ...(alreadyApplied?{status:'vinculado',resolvedAt:appliedCheck.appliedAt}:pendingReason?{status:'pendente'}:{note: capturePhotos.photoNote(current.note, 'etiqueta processando…'), status: 'processando'}) } });
      });
      if (!cap) return res.json({ ...photoAck, stale: true });
      replacement.enqueue(prisma,bipeId);
      // responde JÁ — a pessoa segue pro próximo produto; reconhecimento roda em background
      res.json({
        ...photoAck,
        bipou: Boolean(scanResult?.appliedToStock),
        bipeId,
        found: scanResult?.found,
        duplicate: scanResult?.duplicate,
        appliedToStock: scanResult?.appliedToStock,
        blockedReason: scanResult?.blockedReason || undefined,
        needsSize: scanResult?.needsSize || false,
        sizeOptions: scanResult?.sizeOptions || undefined,
        product: scanResult?.product || undefined,
        alerta: alertaDup || undefined,
      });
      if(!req.replacementRound)setImmediate(() => processarEtiqueta(cap.id, photo, eanCam, { photoRevision: savedPhoto.photoRevision,
        previousRead: parseJsonSeguro(previousCapture.note), ocrText: typeof ocrText === 'string' ? ocrText.slice(0, 4000) : '' })
        .catch((e) => { console.error('[etiqueta] processar:', e.message); prisma.productCapture.updateMany({
          where: { id: cap.id, photo, note: cap.note }, data: { status: 'pendente', note: capturePhotos.photoNote(cap.note, 'etiqueta erro-processamento') } }).catch(() => {}); }));
    } catch (e) { console.error('[etiqueta] erro:', e.message); res.status(e.status || 500).json({ ...savedPhotoAck, ok: false, error: e.message, repeat:e.repeat }); }
  }
);

// An explicit cancellation of the duplicate warning keeps the evidence but
// removes this uncounted attempt from the active round. It cannot cancel a bipe.
router.post('/etiqueta/cancelar', async (req, res) => {
  try {
    if(!await authorizeReplacement(req,res))return;
    const { storeId, roundId, clientScanId } = req.body || {};
    const scanKey = rounds.scanKey(roundId, clientScanId);
    const result = await prisma.$transaction(async tx => {
      await rounds.roundForScan(tx, storeId, roundId, true);
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${scanKey}))::text`;
      const capture = await tx.productCapture.findUnique({ where: { scanKey } });
      if (!capture || capture.storeId !== storeId || capture.roundId !== roundId) rounds.fail('Captura não encontrada nesta loja e rodada.', 404);
      if (capture.excludedAt) return capture;
      if (String(req.body.photoRevision||'') !== capturePhotos.revisionOf(capture.note)) rounds.fail('A foto desta peça mudou. Confira a leitura atual antes de cancelar.');
      const bipe = await tx.stocktakeBipe.findUnique({ where: { scanKey } });
      if (capture.bipeId || bipe) rounds.fail('Esta leitura já foi registrada. Use a revisão da rodada para corrigi-la.');
      if (!capture.barcode || !capturePhotos.revisionOf(capture.note)) rounds.fail('Esta foto permanece pendente de identificação.');
      const previous = await tx.stocktakeBipe.count({ where: { storeId, roundId, excludedAt: null,
        barcode: { in: barcodeVariants(capture.barcode) } } });
      if (!previous) rounds.fail('Não há repetição anterior para cancelar nesta rodada.');
      return tx.productCapture.update({ where: { id: capture.id }, data: { excludedAt: new Date(),
        exclusionReason: 'Repetição cancelada pelo operador — tentativa não contada', status: 'descartado' } });
    });
    res.json({ ok: true, capId: result.id, excluded: true, photoSaved: !!result.photo });
  } catch (error) { res.status(error.status || 500).json({ error: error.message }); }
});

// TRATADOR CONTÍNUO (dono 2026-06-11: "todos os scanner já vá automaticamente pro card e seja tratado").
// A cada 10min re-tenta vincular as capturas pendentes: SKU lido ↔ linha do card ↔ cProd da NFe ↔ nome único.
// Pendente sem destino = produto sem NFe importada; quando a nota entrar, casa sozinho na próxima rodada.
let pendingEtiquetaRunning=false;
async function tratarPendentesEtiqueta() {
  if(pendingEtiquetaRunning)return;pendingEtiquetaRunning=true;
  try {
    const caps = await prisma.productCapture.findMany({ where: { status: 'pendente', excludedAt:null, OR:[{roundId:null},{round:{operationType:{not:'replacement'}}}] },
      select: { id: true, note: true, barcode: true, photo: true, bipeId: true }, take: 300 });
    for (const cap of caps) {
      if (!cap.barcode) continue; // A photo without a read barcode remains pending.
      if (capturePhotos.revisionOf(cap.note) && !cap.bipeId) continue;
      const read = parseJsonSeguro(cap.note);
      const scannedSize = normalizeScannedSize(read?.tamanho);
      const match = barcodePolicy.isInternalCode(cap.barcode)
        ? await matchInternalBarcode(prisma, cap.barcode, scannedSize)
        : await learnScannerBarcode(prisma, { barcode: cap.barcode, read, size: scannedSize });
      if (match.reason !== 'matched') continue;
      const linked = await garantirBipeDaCaptura(cap.id, match.productId, match.productSizeId, cap.barcode,
        { photo: cap.photo, photoRevision: capturePhotos.revisionOf(cap.note) });
      if (!linked) continue;
      await prisma.productCapture.updateMany({ where: { id: cap.id, note: cap.note, photo: cap.photo }, data: {
        status: 'vinculado', matchedProductId: match.productId, resolvedAt: new Date(),
        note: capturePhotos.photoNote(cap.note, 'etiqueta ✓ ' + match.name + ' ' + JSON.stringify(read || {})),
      } });
    }
  } catch (e) { console.warn('[etiqueta-cron] erro:', e.message); } finally {pendingEtiquetaRunning=false;}
}

setInterval(tratarPendentesEtiqueta, 60 * 1000);
setTimeout(tratarPendentesEtiqueta, 90 * 1000); // 1ª rodada após o boot

// GET /api/stocktake/etiqueta-status?ids=a,b,c (PÚBLICO) — front consulta o resultado do reconhecimento
router.get('/etiqueta-status', async (req, res) => {
  try {
    const ids = String(req.query.ids || '').split(',').filter(Boolean).slice(0, 40);
    if (!ids.length) return res.json({ rows: [] });
    const rows = await prisma.productCapture.findMany({ where: { id: { in: ids } }, select: { id: true, roundId:true, status: true, note: true, bipeId: true, barcode:true, excludedAt:true } });
    const replacementIds=new Set((await prisma.stocktakeRound.findMany({where:{id:{in:[...new Set(rows.map(r=>r.roundId).filter(Boolean))]},operationType:'replacement'},select:{id:true}})).map(r=>r.id));
    for(const id of replacementIds)if(!await authorizeReplacement(req,res,id))return;
    const outcomeMap=new Map((await replacementQueue.outcomes(prisma,rows.filter(r=>replacementIds.has(r.roundId)).map(r=>r.id))).map(x=>[x.captureId,x]));
    const withPhotos = new Set((await prisma.productCapture.findMany({
      where: { id: { in: ids }, AND: [{ photo: { not: null } }, { photo: { not: '' } }] }, select: { id: true } })).map(row => row.id));
    const bipeIds = rows.map((row) => row.bipeId).filter(Boolean);
    const bipeRows = bipeIds.length ? await prisma.stocktakeBipe.findMany({ where: { id: { in: bipeIds } } }) : [];
    const liveBipeIds = [...new Set(rows.filter(row => replacementIds.has(row.roundId) && row.bipeId).map(row => row.bipeId))];
    const checks = liveBipeIds.length ? await prisma.stockReplacementCheck.findMany({
      where: { bipeId: { in: liveBipeIds } }, select: { bipeId:true,appliedAt:true,reversedAt:true,reason:true },
    }) : [];
    const checkMap = new Map(checks.map(check => [check.bipeId, check]));
    const sizeIds = bipeRows.map((row) => row.productSizeId).filter(Boolean);
    const sizeRows = sizeIds.length ? await prisma.productSize.findMany({
      where: { id: { in: sizeIds } },
      include: { product: { select: { name: true, brand: true, active: true } } },
    }) : [];
    const bipeMap = Object.fromEntries(bipeRows.map((row) => [row.id, row]));
    const sizeMap = Object.fromEntries(sizeRows.map((row) => [row.id, row]));
    const payload = await Promise.all(rows.map(async (row) => {
      const bipe = row.bipeId ? bipeMap[row.bipeId] : null;
      const ps = bipe?.productSizeId ? sizeMap[bipe.productSizeId] : null;
      const needsSize = Boolean(bipe && ps && needsManualSize(ps.product.brand, ps));
      const live=replacementIds.has(row.roundId);
      const check=live&&bipe?checkMap.get(bipe.id)||null:null;
      const outcome=outcomeMap.get(row.id);
      const reasonCode=live?(['completed','failed','cancelled'].includes(outcome?.state)&&outcome.reason||replacementQueue.pendingReason(row.note)||check?.reason||null):null;
      const excludedAt=row.excludedAt||bipe?.excludedAt||null;
      const discarded=!!excludedAt||row.status==='descartado';
      return {
        id: row.id,
        photoSaved: withPhotos.has(row.id),
        photoRevision: capturePhotos.revisionOf(row.note),
        complete: live?Boolean(check?.appliedAt&&!check.reversedAt):captureComplete(row,bipe,ps,needsSize),
        barcode:row.barcode,
        status: discarded?'descartado':live&&check?.appliedAt&&!check.reversedAt?'vinculado':live&&reasonCode&&!check?.appliedAt?'pendente':row.status,
        excludedAt,
        reasonCode,
        mensagem: live ? (check?.appliedAt&&!check.reversedAt?'Uma peça incluída no novo estoque oficial.':replacement.reasonText(reasonCode,{autoReprocess:outcome?.autoReprocess===true})) : capturePhotos.visibleNote(row.note).replace(/^etiqueta\s*/, '').replace(/\s*\{.*$/, '').trim(),
        bipeId: bipe?.id || null,
        appliedToStock: Boolean(bipe?.applied),
        needsSize,
        sizeOptions: needsSize ? await sizeOptionsForBipe(ps.product.name, bipe.barcode, ps.size) : undefined,
        product: ps ? { name: ps.product.name, brand: ps.product.brand, size: ps.size, active: ps.product.active } : undefined,
      };
    }));
    res.json({ rows: payload });
  } catch (e) { res.status(500).json({ error: e.message }); }
});


// ============== ADMIN ==============

router.use(authMiddleware, (req, res, next) => {
  if (['/located-product-ids', '/biped-product-ids'].includes(req.path.replace(/\/$/, ''))) return productAdminMiddleware(req, res, next);
  return adminMiddleware(req, res, next);
});

// GET /api/stocktake/unrecognized — bipes NÃO reconhecidos agrupados por código (pra recontagem)
router.get('/unrecognized', async (req, res) => {
  try {
    const rows = await prisma.$queryRawUnsafe(`
      SELECT b.barcode,
        count(*)::int vezes,
        max(b."bipedAt") ultimo,
        array_agg(DISTINCT COALESCE(s.name,'(sem loja)')) lojas,
        bool_or(EXISTS(SELECT 1 FROM "XmlFiscalItem" x WHERE x.ean=b.barcode OR (length(x.ean)<>16 AND length(b.barcode)<>16 AND ltrim(x.ean,'0')=ltrim(b.barcode,'0')))) em_nfe,
        bool_or(EXISTS(SELECT 1 FROM "ProductSize" z JOIN "Product" pr ON pr.id=z."productId" WHERE (z.barcode=b.barcode OR (length(z.barcode)<>16 AND length(b.barcode)<>16 AND ltrim(z.barcode,'0')=ltrim(b.barcode,'0'))) AND pr.active)) tem_card,
        bool_or(EXISTS(SELECT 1 FROM "ProductCapture" c WHERE c.barcode=b.barcode)) tem_foto
      FROM "StocktakeBipe" b
      LEFT JOIN "Store" s ON s.id=b."storeId"
      WHERE b.found=false AND b."roundId" IS NULL
      GROUP BY b.barcode
      ORDER BY vezes DESC, ultimo DESC
      LIMIT 1500`);
    res.json({ total: rows.length, rows });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /api/stocktake/captures?status=pendente[&light=1] — fila de fotos de conferência
// ?light=1 → omite o campo photo (base64 pesado) — use para listar metadados antes de carregar foto por demand
router.get('/captures', async (req, res) => {
  try {
    const status = req.query.status || 'pendente';
    const light = req.query.light === '1';
    const select = light ? {
      id: true, barcode: true, storeId: true, sellerId: true, sellerName: true,
      note: true, status: true, matchedProductId: true, createdProductId: true,
      nfeItemId: true, bipeId: true, createdAt: true, resolvedAt: true,
      // photo e photos omitidos no modo light
    } : undefined;
    const caps = await prisma.productCapture.findMany({
      where: { ...(status === 'all' ? {} : {status}), ...(req.query.historical==='1'?{roundId:null}:{}) },
      orderBy: { createdAt: 'desc' },
      take: 500,
      ...(select ? { select } : {}),
    });
    const storeIds = [...new Set(caps.map((c) => c.storeId).filter(Boolean))];
    const stores = storeIds.length ? await prisma.store.findMany({ where: { id: { in: storeIds } }, select: { id: true, name: true } }) : [];
    const sm = Object.fromEntries(stores.map((s) => [s.id, s.name]));
    // marca se o barcode existe em NFe (recuperável automático)
    const out = [];
    for (const c of caps) {
      let emNfe = false;
      if (c.barcode) { const x = await prisma.xmlFiscalItem.findFirst({ where: { ean: { in: barcodeVariants(c.barcode) } }, select: { id: true } }); emNfe = !!x; }
      out.push({ ...c, storeName: sm[c.storeId] || null, emNfe });
    }
    res.json({ total: caps.length, captures: out });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /api/stocktake/capture/:id/photo — serve a foto de uma captura como image/webp
// Evita carregamento de 490 base64 num só JSON; cada <img> carrega sob demanda com lazy.
router.get('/capture/:id/photo', async (req, res) => {
  try {
    const cap = await prisma.productCapture.findUnique({ where: { id: req.params.id }, select: { photo: true } });
    if (!cap || !cap.photo) return res.status(404).send('sem foto');
    // photo é data:image/webp;base64,...
    const b64 = cap.photo.replace(/^data:image\/\w+;base64,/, '');
    const buf = Buffer.from(b64, 'base64');
    res.set('Content-Type', 'image/webp');
    res.set('Cache-Control', 'private, max-age=3600');
    return res.send(buf);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Confirmed association from the review screen. Reuses the original capture/bipe.
router.post('/captures/:id/learn-barcode', async (req, res) => {
  try {
    const cap = await prisma.productCapture.findUnique({ where: { id: req.params.id } });
    if (!cap) return res.status(404).json({ error: 'Captura não encontrada' });
    const { productId, reference, size, brand } = req.body || {};
    if (!productId || !normalizeScannedSize(size)) return res.status(400).json({ error: 'Informe produto e tamanho da etiqueta' });
    if (cap.matchedProductId && cap.matchedProductId !== productId) return res.status(409).json({ error: 'Captura já vinculada a outro produto' });
    if (cap.bipeId) {
      const bipe = await prisma.stocktakeBipe.findUnique({ where: { id: cap.bipeId } });
      if (bipe?.applied && bipe.productId !== productId) return res.status(409).json({ error: 'Bipe já aplicado a outro produto' });
    }
    const read = { sku: reference, tamanho: size, marca: brand };
    const match = await learnScannerBarcode(prisma, { barcode: cap.barcode, read,
      size: normalizeScannedSize(size), confirmedProductId: productId });
    if (match.reason !== 'matched') return res.status(409).json({ error: 'Vínculo não aplicado: ' + match.reason });
    const linked = await garantirBipeDaCaptura(cap.id, match.productId, match.productSizeId, cap.barcode);
    if (!linked) return res.status(503).json({ error: 'Código salvo; contagem pendente. Tente novamente para concluir sem duplicar.' });
    await prisma.productCapture.update({ where: { id: cap.id }, data: { status: 'vinculado',
      matchedProductId: match.productId, resolvedAt: new Date(),
      note: capturePhotos.photoNote(cap.note, 'etiqueta ✓ confirmado pelo operador ' + JSON.stringify(read)),
    } });
    res.json({ ok: true, product: match, ...linked });
  } catch (e) { res.status(500).json({ error: 'Falha ao vincular captura; tente novamente' }); }
});

// POST /api/stocktake/captures/:id/resolve { status, matchedProductId?, createdProductId?, note? }
router.post('/captures/:id/resolve', async (req, res) => {
  try {
    const { status, matchedProductId, createdProductId, note } = req.body || {};
    const original = await prisma.productCapture.findUnique({where:{id:req.params.id}});
    if (!original) return res.status(404).json({error:'Captura não encontrada.'});
    if (original.roundId) {
      const round = await prisma.stocktakeRound.findUnique({where:{id:original.roundId}});
      if (original.excludedAt || !round || !['counting','review'].includes(round.status)) return res.status(409).json({error:'Rodada encerrada ou leitura retirada. Histórico preservado.'});
      if (status === 'descartado' && original.bipeId) return res.status(409).json({error:'Retire esta leitura pela tela do inventário, informando o motivo.'});
    }
    const ok = ['pendente', 'em_nfe', 'vinculado', 'criado', 'descartado', 'identificado'];
    if (status && !ok.includes(status)) return res.status(400).json({ error: 'status inválido' });
    const data = {};
    if (status) { data.status = status; if (status !== 'pendente') data.resolvedAt = new Date(); }
    if (matchedProductId !== undefined) data.matchedProductId = matchedProductId || null;
    if (createdProductId !== undefined) data.createdProductId = createdProductId || null;
    if (note !== undefined) data.note = capturePhotos.photoNote(original.note, note ? String(note) : '');
    const cap = await prisma.productCapture.update({ where: { id: req.params.id }, data });
    res.json({ ok: true, capture: { id: cap.id, status: cap.status } });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /api/stocktake/located-product-ids?minPct=&maxPct= → productIds com localizado/comprado na faixa
router.get('/located-product-ids', async (req, res) => {
  try {
    const minPct = Math.max(0, Math.min(100000, Number(req.query.minPct) || 0));
    const maxPct = Math.max(minPct, Math.min(100000, Number(req.query.maxPct) || 100000));
    const rows = await prisma.$queryRawUnsafe(`
      WITH ps AS (SELECT "productId", SUM(stock) c FROM "ProductSize" GROUP BY "productId"),
      loc AS (SELECT pz."productId", SUM(ss.stock) l FROM "StoreStock" ss JOIN "ProductSize" pz ON pz.id=ss."productSizeId" GROUP BY pz."productId")
      SELECT ps."productId" id FROM ps LEFT JOIN loc ON loc."productId"=ps."productId"
      WHERE ps.c>0 AND round(COALESCE(loc.l,0)::numeric*100/ps.c) >= ${minPct} AND round(COALESCE(loc.l,0)::numeric*100/ps.c) <= ${maxPct}`);
    res.json({ productIds: rows.map((r) => r.id), total: rows.length, minPct, maxPct });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /api/stocktake/biped-product-ids
// Retorna lista única de productIds que já apareceram em bipes (com found=true)
// Usado pelo card de classificação pra filtrar só produtos que foram bipados.
router.get('/biped-product-ids', async (req, res) => {
  try {
    const { storeId, days } = req.query;
    const where = { productId: { not: null }, found: true };
    if (storeId) where.storeId = String(storeId);
    if (days && /^\d+$/.test(String(days))) {
      const since = new Date(Date.now() - parseInt(days, 10) * 86400000);
      where.bipedAt = { gte: since };
    }
    const rows = await prisma.stocktakeBipe.findMany({
      where,
      select: { productId: true },
      distinct: ['productId'],
    });
    const productIds = rows.map(r => r.productId).filter(Boolean);
    res.json({ productIds, total: productIds.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/stocktake/bipes?storeId=&sellerId=&dateFrom=&dateTo=&applied=&found=&today=1&limit=
router.get('/bipes', async (req, res) => {
  try {
    const { storeId, sellerId, sellerName, dateFrom, dateTo, applied, found, today, limit } = req.query;
    const where = { roundId: req.query.roundId ? String(req.query.roundId) : null };
    if (storeId) where.storeId = String(storeId);
    if (sellerId) where.sellerId = String(sellerId);
    if (sellerName) where.sellerName = String(sellerName);
    if (applied === 'true') where.applied = true;
    if (applied === 'false') where.applied = false;
    if (found === 'true') where.found = true;
    if (found === 'false') where.found = false;
    if (req.query.roundId) { /* A round may span several days. */ } else if (today === '1') {
      // hoje pela timezone America/Fortaleza
      const r = await prisma.$queryRaw`SELECT DATE_TRUNC('day', NOW() AT TIME ZONE 'America/Fortaleza')::timestamp AS today`;
      where.bipedAt = { gte: r[0].today };
    } else if (dateFrom || dateTo) {
      where.bipedAt = {};
      if (dateFrom) where.bipedAt.gte = new Date(dateFrom);
      if (dateTo) where.bipedAt.lte = new Date(dateTo);
    }
    const bipes = await prisma.stocktakeBipe.findMany({
      where,
      orderBy: { bipedAt: 'desc' },
      take: Math.min(parseInt(limit, 10) || 500, 5000),
    });
    res.json({ bipes });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/stocktake/summary?date=YYYY-MM-DD → contagem total + dia + por vendedor
// (sem ?date usa hoje no fuso America/Fortaleza)
router.get('/summary', async (req, res) => {
  try {
    let dayStart, dayEnd;
    if (req.query.date && /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date))) {
      // Range exato do dia escolhido em UTC-3 (Fortaleza)
      dayStart = new Date(req.query.date + 'T00:00:00-03:00');
      dayEnd = new Date(req.query.date + 'T23:59:59.999-03:00');
    } else {
      const r = await prisma.$queryRaw`SELECT DATE_TRUNC('day', NOW() AT TIME ZONE 'America/Fortaleza')::timestamp AS today, (DATE_TRUNC('day', NOW() AT TIME ZONE 'America/Fortaleza') + INTERVAL '1 day' - INTERVAL '1 millisecond')::timestamp AS end_today`;
      dayStart = r[0].today;
      dayEnd = r[0].end_today;
    }

    const dayWhere = { roundId:null,bipedAt: { gte: dayStart, lte: dayEnd } };

    const [total, totalDay, foundDay, notFoundDay, sellerGroupsDay, storeGroupsDay] = await Promise.all([
      prisma.stocktakeBipe.count({where:{roundId:null}}),
      prisma.stocktakeBipe.count({ where: dayWhere }),
      prisma.stocktakeBipe.count({ where: { ...dayWhere, found: true } }),
      prisma.stocktakeBipe.count({ where: { ...dayWhere, found: false } }),
      prisma.stocktakeBipe.groupBy({
        by: ['sellerId', 'sellerName'],
        where: dayWhere,
        _count: { id: true },
      }),
      prisma.stocktakeBipe.groupBy({
        by: ['storeId'],
        where: dayWhere,
        _count: { id: true },
      }),
    ]);

    // Hidrata nome da loja — TODAS as ativas (mesmo as sem bipe)
    const stores = await prisma.store.findMany({
      where: { active: true },
      select: { id: true, name: true, code: true },
      orderBy: { code: 'asc' },
    });
    const storeMap = Object.fromEntries(stores.map((s) => [s.id, s]));

    // Mapa dos grupos que tiveram bipe (acesso O(1))
    const groupedById = {};
    storeGroupsDay.forEach(g => { groupedById[g.storeId || 'NULL'] = g._count.id; });

    // Loop por TODAS as lojas ativas (lista completa)
    const byStoreWithFound = [];
    for (const store of stores) {
      const where = { ...dayWhere, storeId: store.id };
      const [f, nf, total] = await Promise.all([
        prisma.stocktakeBipe.count({ where: { ...where, found: true } }),
        prisma.stocktakeBipe.count({ where: { ...where, found: false } }),
        prisma.stocktakeBipe.count({ where }),
      ]);
      byStoreWithFound.push({
        id: store.id,
        name: store.name,
        code: store.code,
        total,
        found: f,
        notFound: nf,
      });
    }
    // Bipes sem storeId (vendedor não escolheu loja)
    const semLojaCount = groupedById['NULL'] || 0;
    if (semLojaCount > 0) {
      const where = { ...dayWhere, storeId: null };
      const [f, nf] = await Promise.all([
        prisma.stocktakeBipe.count({ where: { ...where, found: true } }),
        prisma.stocktakeBipe.count({ where: { ...where, found: false } }),
      ]);
      byStoreWithFound.push({
        id: null,
        name: '(sem loja selecionada)',
        code: '⚠️',
        total: semLojaCount,
        found: f,
        notFound: nf,
      });
    }
    // Ordena: mais bipes primeiro, depois alfabético
    byStoreWithFound.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));

    const bySellerWithFound = [];
    for (const g of sellerGroupsDay) {
      const where = { ...dayWhere, sellerId: g.sellerId, sellerName: g.sellerName };
      const [f, nf, storeBreak] = await Promise.all([
        prisma.stocktakeBipe.count({ where: { ...where, found: true } }),
        prisma.stocktakeBipe.count({ where: { ...where, found: false } }),
        prisma.stocktakeBipe.groupBy({ by: ['storeId'], where, _count: { id: true } }),
      ]);
      // Lojas onde esse vendedor bipou no dia
      const stores = storeBreak.map(s => ({
        id: s.storeId,
        name: storeMap[s.storeId]?.name || '(sem loja)',
        count: s._count.id,
      })).sort((a, b) => b.count - a.count);
      bySellerWithFound.push({
        id: g.sellerId,
        name: g.sellerName || '(sem nome)',
        total: g._count.id,
        found: f,
        notFound: nf,
        stores,
      });
    }
    bySellerWithFound.sort((a, b) => b.total - a.total);

    res.json({
      total,
      day: {
        total: totalDay,
        found: foundDay,
        notFound: notFoundDay,
        sellers: sellerGroupsDay.length,
        stores: storeGroupsDay.length,
      },
      // alias 'today' pra compat
      today: {
        total: totalDay,
        found: foundDay,
        notFound: notFoundDay,
        sellers: sellerGroupsDay.length,
      },
      byStore: byStoreWithFound,
      bySeller: bySellerWithFound,
    });
  } catch (err) {
    console.error('[stocktake/summary]', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/stocktake/apply-to-stock — reaplica somente bipes pendentes e elegíveis.
// Nunca sobrescreve o saldo e nunca usa o histórico como inventário. Cada bipe passa
// pelo mesmo gate do fluxo em tempo real e gera seu próprio movimento de auditoria.
router.post('/apply-to-stock', (_req,res)=>res.status(409).json({error:'A contagem agora é por rodada. Confira e feche o inventário em /inventario.html. O histórico anterior não é somado novamente.'}));

// DELETE /api/stocktake/bipes/:id → remove bipe (caso erro)
router.delete('/bipes/:id', async (req, res) => {
  try {
    const bipe = await prisma.stocktakeBipe.findUnique({ where: { id: req.params.id }, select: { applied: true, roundId:true } });
    if (!bipe) return res.status(404).json({ error: 'Bipe não encontrado' });
    if (bipe.roundId) return res.status(409).json({error:'Use Corrigir leitura na rodada. O histórico será preservado.'});
    if (bipe.applied) return res.status(409).json({ error: 'Bipe já aplicado ao estoque não pode ser apagado. Faça um ajuste auditado.' });
    await prisma.stocktakeBipe.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/device-pending', authMiddleware, adminMiddleware, async (_req,res)=>{
  try{res.json({devices:await devicePending().list(prisma)});}catch(e){res.status(500).json({error:e.message});}
});
module.exports = router;
