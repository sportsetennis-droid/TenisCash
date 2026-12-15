// =====================================================================
// Routes: /api/admin/xml — Importação XML NF-e e exportação operacional
// =====================================================================

const express = require('express');
const multer = require('multer');
const { authMiddleware, adminMiddleware, prisma } = require('../middleware');
const { parseNfeXml } = require('../services/xmlNfeParser');
const { groupItemsByBase } = require('../services/nfeSizeParser');
const { importNfeXml } = require('../services/nfeXmlImporter');
const zlib = require('zlib');
const archive = require('../services/nfeXmlArchive');

const router = express.Router();
router.use(authMiddleware);
router.use(adminMiddleware);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
});

const archiveUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 250 * 1024 * 1024 },
});

// Arquivo fiscal permanente: XML bruto organizado logicamente por CNPJ/ano.
router.get('/archive', async (req, res) => {
  try {
    await archive.ensureSchema(prisma);
    const cnpj = String(req.query.cnpj || '').replace(/\D/g, '');
    const year = parseInt(req.query.year, 10) || null;
    const rows = await prisma.$queryRawUnsafe(
      `SELECT "accessKey","recipientCnpj","issueYear","issuerCnpj","issuerName","number","series","issueDate","fileName","sha256","source","documentId","createdAt","updatedAt"
         FROM "NfeXmlArchive" WHERE ($1::text = '' OR "recipientCnpj"=$1) AND ($2::int IS NULL OR "issueYear"=$2)
         ORDER BY "recipientCnpj","issueYear","issueDate","accessKey"`, cnpj, year,
    );
    const summary = await prisma.$queryRaw`SELECT "recipientCnpj", "issueYear", count(*)::int AS quantidade
      FROM "NfeXmlArchive" GROUP BY "recipientCnpj", "issueYear" ORDER BY "recipientCnpj", "issueYear"`;
    res.json({ documentos: rows, resumo: summary });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/archive/:accessKey/xml', async (req, res) => {
  try {
    await archive.ensureSchema(prisma);
    const [row] = await prisma.$queryRaw`SELECT "fileName","xmlContent" FROM "NfeXmlArchive" WHERE "accessKey"=${req.params.accessKey}`;
    if (!row) return res.status(404).json({ error: 'XML não encontrado' });
    res.set({ 'Content-Type': 'application/xml; charset=utf-8', 'Content-Disposition': `attachment; filename="${row.fileName}"` });
    res.send(row.xmlContent);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Lote produzido localmente como JSON gzip: [{fileName,xml}]. Deduplica pela chave.
router.post('/archive/batch', archiveUpload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Envie o lote gzip.' });
    const raw = req.file.originalname.endsWith('.gz') ? zlib.gunzipSync(req.file.buffer, { maxOutputLength: 1024 * 1024 * 1024 }) : req.file.buffer;
    const entries = JSON.parse(raw.toString('utf8'));
    if (!Array.isArray(entries)) return res.status(400).json({ error: 'Lote inválido.' });
    const issuers = await prisma.fiscalIssuer.findMany({ where: { active: true }, select: { cnpj: true } });
    const allowed = new Set(issuers.map((x) => String(x.cnpj).replace(/\D/g, '')));
    let salvos = 0, ignorados = 0; const erros = [];
    for (const entry of entries) {
      try { await archive.save(prisma, entry.xml, { fileName: entry.fileName, source: 'arquivo-local', allowedRecipients: allowed }); salvos++; }
      catch (e) { ignorados++; if (erros.length < 50) erros.push({ fileName: entry.fileName, erro: e.message }); }
    }
    res.json({ ok: true, recebidos: entries.length, salvos, ignorados, erros });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Recupera transferências/NF-e próprias já autorizadas e guardadas no emissor fiscal.
router.post('/archive/backfill-issued', async (_req, res) => {
  try {
    const issuers = await prisma.fiscalIssuer.findMany({ where: { active: true }, select: { cnpj: true } });
    const allowed = new Set(issuers.map((x) => String(x.cnpj).replace(/\D/g, '')));
    const docs = await prisma.fiscalDocument.findMany({
      where: { docType: 'NFE', status: { in: ['authorized', 'cancelled'] }, xmlContent: { not: null } },
      select: { id: true, accessKey: true, xmlContent: true }, orderBy: { createdAt: 'asc' },
    });
    let salvos = 0, ignorados = 0; const erros = [];
    for (const d of docs) {
      try { await archive.save(prisma, d.xmlContent, { fileName: `${d.accessKey || d.id}.xml`, source: 'emissao-teniscash', allowedRecipients: allowed }); salvos++; }
      catch (e) { ignorados++; if (erros.length < 50) erros.push({ id: d.id, erro: e.message }); }
    }
    res.json({ ok: true, examinados: docs.length, salvos, ignorados, erros });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Impostos das notas: quantas têm o XML guardado e regravação de ICMS/PIS/COFINS a partir dele.
router.get('/archive/tax-status', async (_req, res) => {
  try { await archive.ensureSchema(prisma); res.json(await require('../services/nfeTaxBackfill').status(prisma)); }
  catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/archive/backfill-taxes', async (req, res) => {
  try { await archive.ensureSchema(prisma); res.json(await require('../services/nfeTaxBackfill').run(prisma, { limit: req.body && req.body.limit, after: req.body && req.body.after })); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

// Concilia o arquivo bruto com a consulta operacional: todo XML arquivado que
// ainda não tem XmlFiscalDocument passa pelo mesmo importador oficial.
router.post('/archive/import-missing', async (req, res) => {
  try {
    await archive.ensureSchema(prisma);
    const limit = Math.min(Math.max(Number(req.body && req.body.limit) || 500, 1), 2000);
    const rows = await prisma.$queryRawUnsafe(`SELECT a."accessKey",a."fileName",a."xmlContent"
      FROM "NfeXmlArchive" a LEFT JOIN "XmlFiscalDocument" d ON d."accessKey"=a."accessKey"
      WHERE d.id IS NULL ORDER BY a."issueDate" ASC NULLS LAST LIMIT $1`, limit);
    let importados = 0, duplicados = 0; const erros = [];
    for (const row of rows) {
      try {
        const r = await importNfeXml(prisma, row.xmlContent, { fileName: row.fileName, userId: req.userId });
        if (r.duplicate) duplicados++; else importados++;
      } catch (e) { if (erros.length < 100) erros.push({ chave: row.accessKey, erro: e.message }); }
    }
    res.json({ ok: true, encontrados: rows.length, importados, duplicados, erros });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Lista NFes importadas com filtros (issuer cnpj, docType, supplier, search)
router.get('/nfes', async (req, res) => {
  try {
    const { docType, supplierId, issuerCnpj, search, limit } = req.query;
    const where = {};
    if (docType) where.docType = String(docType);
    if (supplierId) where.supplierId = String(supplierId);
    if (issuerCnpj) where.issuerCnpj = String(issuerCnpj);
    if (search) {
      const s = String(search).trim();
      where.OR = [
        { number: { contains: s, mode: 'insensitive' } },
        { accessKey: { contains: s } },
        { issuerName: { contains: s, mode: 'insensitive' } },
        { recipientName: { contains: s, mode: 'insensitive' } },
        { issuerCnpj: { contains: s.replace(/\D/g, '') } },
      ];
    }
    const docs = await prisma.xmlFiscalDocument.findMany({
      where,
      orderBy: [{ issueDate: 'desc' }, { number: 'desc' }],
      take: Math.min(parseInt(limit, 10) || 500, 2000),
      select: {
        id: true, number: true, series: true, accessKey: true, docType: true,
        issuerCnpj: true, issuerName: true, recipientCnpj: true, recipientName: true,
        issueDate: true, totalValue: true, brand: true, supplierId: true, status: true,
        _count: { select: { items: true } },
      },
    });
    res.json({ nfes: docs.map(d => ({ ...d, itemsCount: d._count.items, _count: undefined })) });
  } catch (err) {
    res.status(500).json({ error: 'Erro ao listar NFes', detail: err.message });
  }
});

// Stats: contagens por tipo + por loja (via recipientCnpj) + top emissores
router.get('/nfes/stats', async (req, res) => {
  try {
    const byType = await prisma.$queryRaw`
      SELECT "docType" as type, COUNT(*)::int qty, COALESCE(SUM("totalValue"),0)::float value
      FROM "XmlFiscalDocument" GROUP BY "docType" ORDER BY qty DESC`;

    // Por loja — agrupa só ENTRADA por recipientCnpj e mapeia pra Store via FiscalIssuer
    const byStore = await prisma.$queryRaw`
      SELECT
        d."recipientCnpj" as cnpj,
        d."recipientName" as name,
        s.code as "storeCode",
        s.name as "storeName",
        COUNT(*)::int qty,
        COALESCE(SUM(d."totalValue"),0)::float value
      FROM "XmlFiscalDocument" d
      LEFT JOIN "FiscalIssuer" fi ON fi.cnpj = d."recipientCnpj"
      LEFT JOIN "Store" s ON s."fiscalIssuerId" = fi.id
      WHERE d."docType" = 'entrada' AND d."recipientCnpj" IS NOT NULL
      GROUP BY d."recipientCnpj", d."recipientName", s.code, s.name
      ORDER BY qty DESC`;

    const topIssuers = await prisma.$queryRaw`
      SELECT "issuerCnpj" as cnpj, "issuerName" as name, COUNT(*)::int qty,
             COALESCE(SUM("totalValue"),0)::float value
      FROM "XmlFiscalDocument"
      WHERE "issuerCnpj" IS NOT NULL AND "docType" = 'entrada'
      GROUP BY "issuerCnpj", "issuerName"
      ORDER BY qty DESC LIMIT 50`;
    res.json({ byType, byStore, topIssuers });
  } catch (err) {
    res.status(500).json({ error: 'Erro stats', detail: err.message });
  }
});

// Detalhes de uma NFe (incluindo items)
router.get('/nfes/:id', async (req, res) => {
  try {
    const doc = await prisma.xmlFiscalDocument.findUnique({
      where: { id: req.params.id },
      include: { items: { take: 200 } },
    });
    if (!doc) return res.status(404).json({ error: 'NFe não encontrada' });
    res.json({ nfe: doc });
  } catch (err) {
    res.status(500).json({ error: 'Erro', detail: err.message });
  }
});

// Atualiza marca/tipo da NFe
router.put('/nfes/:id', async (req, res) => {
  try {
    const { brand, docType } = req.body || {};
    const data = {};
    if (brand !== undefined) { data.brand = brand || null; data.brandSetAt = new Date(); data.brandSetById = req.userId || null; }
    if (docType !== undefined) data.docType = docType || null;
    const r = await prisma.xmlFiscalDocument.update({ where: { id: req.params.id }, data });
    res.json({ nfe: r });
  } catch (err) {
    res.status(500).json({ error: 'Erro', detail: err.message });
  }
});

// NF-e baixadas sozinhas da SEFAZ (distribuição DF-e): situação e rodada manual.
router.get('/dist', async (_req, res) => {
  try { res.json({ estado: require('../services/nfeDistribuicao').getState(), ...(await require('../services/nfeDistribuicao').resumo(prisma)) }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/dist/docs', async (req, res) => {
  try {
    await require('../services/nfeDistribuicao').ensureSchema(prisma);
    const cnpjs = String(req.query.cnpjs || '')
      .split(',').map((v) => v.replace(/\D/g, '')).filter((v) => v.length === 14);
    const from = req.query.from ? new Date(String(req.query.from)) : null;
    const to = req.query.to ? new Date(String(req.query.to)) : null;
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 500, 1), 2000);
    if (!cnpjs.length) return res.status(400).json({ error: 'Informe cnpjs.' });
    if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime()))) {
      return res.status(400).json({ error: 'Período inválido.' });
    }
    const rows = await prisma.$queryRawUnsafe(
      `SELECT "chNFe", "cnpjDest", "emitCnpj", "emitNome", "valor", "dhEmi", "situacao", "nsu", "kind",
              "cienciaAt", "cienciaStatus", "importedAt", "documentId", "erro"
         FROM "NfeDistDoc"
        WHERE "cnpjDest" = ANY($1::text[])
          AND ($2::timestamp IS NULL OR "dhEmi" >= $2::timestamp)
          AND ($3::timestamp IS NULL OR "dhEmi" < $3::timestamp)
        ORDER BY "dhEmi" DESC NULLS LAST, "chNFe" DESC
        LIMIT $4`,
      cnpjs, from, to, limit,
    );
    res.json({ documentos: rows });
  } catch (err) {
    res.status(500).json({ error: 'Erro ao listar documentos da distribuição DF-e', detail: err.message });
  }
});
router.post('/dist/run', async (_req, res) => {
  try { res.json(await require('../services/nfeDistribuicao').run(prisma)); }
  catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/dist/archive-recover', async (req, res) => {
  try { res.json(await require('../services/nfeDistribuicao').recoverArchive(prisma, { limit: req.body && req.body.limit })); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

// Importação NF-e (upload de XML)
router.post('/nfe/import', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Envie o arquivo XML no campo "file"' });
    const r = await importNfeXml(prisma, req.file.buffer.toString('utf8'), { fileName: req.file.originalname, userId: req.userId });
    if (r.duplicate) return res.status(409).json({ error: 'XML já importado anteriormente', detail: r.detail });
    const { duplicate, ...out } = r;
    res.json(out);
  } catch (err) {
    console.error('[xml/nfe/import] erro:', err);
    res.status(500).json({ error: 'Erro ao processar XML', detail: err.message });
  }
});

router.get('/nfe/:documentId/import-preview', async (req, res) => {
  try {
    const items = await prisma.xmlFiscalItem.findMany({ where: { fiscalDocumentId: req.params.documentId } });
    const groups = groupItemsByBase(items);
    res.json({ groups: groups.map(({ baseName, variants }) => ({ baseName, sizes: variants.map(({ size }) => size) })) });
  } catch (err) {
    res.status(500).json({ error: 'Erro ao conferir a grade da NF-e' });
  }
});

// Aplica XML — agrupa itens por produto base (tamanhos viram ProductSize),
// cria 1 Product + N ProductSizes por grupo, soma estoque cumulativo.
router.post('/nfe/:documentId/apply', async (req, res) => {
  try {
    const document = await prisma.xmlFiscalDocument.findUnique({
      where: { id: req.params.documentId },
      include: { items: true },
    });
    if (!document) return res.status(404).json({ error: 'Documento não encontrado' });

    // 1. Separa itens já matchados (productId presente) dos novos
    //    Itens matchados mantêm o produto existente — só somam estoque por tamanho.
    //    Itens novos passam pelo agrupamento por baseKey.
    const matchedItems = document.items.filter(i => i.productId);
    const newItems = document.items.filter(i => !i.productId);

    // 2. Agrupa só os novos por baseKey (mesmo produto, vários tamanhos)
    const groups = groupItemsByBase(newItems);

    let createdProducts = 0;
    let updatedProducts = 0;
    let createdSizes = 0;
    let updatedSizes = 0;
    let totalStockAdded = 0;
    let skippedTransfer = 0;
    const cnpjSuffix = (document.issuerCnpj || '').slice(-4) || 'NFE';
    // REGRA: transferência NUNCA cria Product (só vincula no que já existe).
    const isTransfer = document.docType === 'transferencia';

    // 3. Para cada grupo: cria 1 Product + N ProductSizes
    for (const g of groups) {
      // Custo médio ponderado pela quantidade
      let totalQty = 0, totalCost = 0;
      for (const v of g.variants) {
        totalQty += v.qty;
        totalCost += v.qty * v.unitValue;
      }
      const avgCost = totalQty > 0 ? Math.round((totalCost / totalQty) * 100) / 100 : null;

      // SKU base: usa primeiro EAN (se houver) ou supplierCode + sufixo CNPJ
      const baseRef = g.variants.find(v => v.ean)?.ean
                    || g.variants.find(v => v.supplierCode)?.supplierCode
                    || g.baseKey.slice(0, 20);
      const sku = `${cnpjSuffix}-${baseRef}`.slice(0, 64);

      // Referência fornecedor: cProd alfanumérico (se não for EAN)
      const supplierRef = g.variants
        .map(v => v.supplierCode)
        .find(c => c && !/^\d{12,14}$/.test(c)) || null;

      // 1º) MATCH POR CÓDIGO DE BARRAS (EAN) — mesmo produto de CNPJ diferente NÃO duplica.
      const groupEans = g.variants.map(v => v.ean).filter(e => e && /^\d{8,14}$/.test(e));
      let product = null;
      if (groupEans.length) {
        const szMatch = await prisma.productSize.findFirst({
          where: { barcode: { in: groupEans } },
          include: { product: true },
        });
        if (szMatch && szMatch.product) product = szMatch.product;
      }
      // 2º) fallback: SKU (cnpj-ean) — compat com base antiga
      if (!product) product = await prisma.product.findUnique({ where: { sku } });

      if (!product) {
        // transferência NUNCA cria Product — fica órfão esperando a NFe de entrada
        if (isTransfer) { skippedTransfer++; continue; }
        try {
          product = await prisma.product.create({
            data: {
              sku,
              name: g.baseName,
              brand: 'A DEFINIR',
              category: 'geral',
              price: 0, // markup aplicado depois
              costPrice: avgCost,
              active: true,
              source: 'xml-nfe',
              aiContext: {
                supplierCnpj: document.issuerCnpj,
                supplierRef,
                baseProductKey: g.baseKey,
              },
            },
          });
          createdProducts++;
        } catch (err) {
          // Race condition raro — tenta de novo lendo
          product = await prisma.product.findUnique({ where: { sku } });
          if (!product) throw err;
          updatedProducts++;
        }
      } else {
        // Produto existe. Custo/fornecedor SÓ mudam em ENTRADA (transferência não muda fornecedor).
        const data = { aiContext: { ...(product.aiContext || {}), baseProductKey: g.baseKey } };
        if (!isTransfer) {
          data.costPrice = avgCost;
          data.aiContext.supplierCnpj = document.issuerCnpj; // emissor da entrada = fornecedor real
          data.aiContext.supplierRef = supplierRef || product.aiContext?.supplierRef || null;
        }
        await prisma.product.update({ where: { id: product.id }, data });
        updatedProducts++;
      }

      // ProductSize por variante.
      // ESTOQUE ÚNICO: a NFe NÃO escreve estoque. Ela só garante o produto e o EAN.
      // Estoque (StoreStock) entra fisicamente pelo bipe. ProductSize.stock é espelho
      // do StoreStock — por isso aqui ele nasce 0 e nunca é incrementado pela compra.
      for (const v of g.variants) {
        if (!v.size) continue; // produto sem variante → sem ProductSize
        const existing = await prisma.productSize.findFirst({
          where: { productId: product.id, size: v.size },
        });
        if (existing) {
          // só completa o EAN se faltava; NÃO mexe no stock
          if (v.ean && !existing.barcode) {
            await prisma.productSize.update({
              where: { id: existing.id },
              data: { barcode: v.ean },
            });
          }
          updatedSizes++;
        } else {
          await prisma.productSize.create({
            data: {
              productId: product.id,
              size: v.size,
              stock: 0, // espelho do StoreStock; bipe preenche
              barcode: v.ean || null,
            },
          });
          createdSizes++;
        }
        totalStockAdded += v.qty; // unidades COMPRADAS na NFe (relatório), não estoque

        // Linka o XmlFiscalItem ao produto criado
        if (v.itemId) {
          await prisma.xmlFiscalItem.update({
            where: { id: v.itemId },
            data: { productId: product.id, matchStatus: 'matched' },
          });
        }
      }

      // Pra grupos SEM tamanho (variants sem size), linka os items mesmo assim
      for (const v of g.variants) {
        if (v.size || !v.itemId) continue;
        await prisma.xmlFiscalItem.update({
          where: { id: v.itemId },
          data: { productId: product.id, matchStatus: 'matched' },
        });
      }
    }

    // 4. Items já matchados: só soma estoque no produto existente
    for (const item of matchedItems) {
      // Não conseguimos saber o tamanho do item matchado sem reparsing —
      // por enquanto só conta como update (estoque agregado vem por outra via).
      updatedProducts++;
    }

    await prisma.xmlFiscalDocument.update({
      where: { id: document.id },
      data: { status: 'matched' },
    });

    res.json({
      ok: true,
      groupsProcessed: groups.length,
      createdProducts,
      updatedProducts,
      createdSizes,
      updatedSizes,
      totalStockAdded,
      skippedTransfer,
      message: isTransfer
        ? `Transferência: ${updatedProducts} vinculado(s) ao produto existente, ${skippedTransfer} sem produto (aguardando NF de entrada). Não criei produto.`
        : `${groups.length} produto(s) base agrupados de ${newItems.length} linha(s) da NF-e`,
    });
  } catch (err) {
    console.error('[xml/nfe/apply] erro:', err);
    res.status(500).json({ error: 'Erro ao aplicar XML', detail: err.message });
  }
});

router.get('/nfe', async (req, res) => {
  try {
    const docs = await prisma.xmlFiscalDocument.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { _count: { select: { items: true } } },
    });
    res.json({ documents: docs });
  } catch (err) {
    res.status(500).json({ error: 'Erro ao listar XMLs' });
  }
});

router.get('/nfe/:id', async (req, res) => {
  try {
    const doc = await prisma.xmlFiscalDocument.findUnique({
      where: { id: req.params.id },
      include: { items: true },
    });
    if (!doc) return res.status(404).json({ error: 'Documento não encontrado' });
    res.json({ document: doc });
  } catch (err) {
    res.status(500).json({ error: 'Erro ao carregar documento' });
  }
});

// Exportação operacional simples — XML básico de produtos
router.get('/export/products', async (req, res) => {
  try {
    const products = await prisma.product.findMany({
      where: { active: true },
      include: { sizes: true },
      take: 1000,
    });
    const items = products.map((p) => {
      const sizesXml = (p.sizes || [])
        .map((s) => `<Size value="${escapeXml(s.size)}" stock="${s.stock}"/>`)
        .join('');
      return `<Product>
        <Id>${p.id}</Id>
        <Sku>${escapeXml(p.sku)}</Sku>
        <Name>${escapeXml(p.name)}</Name>
        <Brand>${escapeXml(p.brand)}</Brand>
        <Category>${escapeXml(p.category)}</Category>
        <Price>${p.price}</Price>
        <PromoPrice>${p.promoPrice ?? ''}</PromoPrice>
        <Sizes>${sizesXml}</Sizes>
      </Product>`;
    }).join('\n');
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<TenisCashOSExport version="1.0" generatedAt="${new Date().toISOString()}" exportType="PRODUCTS">
  <Metadata>
    <Company>Sports &amp; Tennis</Company>
    <Count>${products.length}</Count>
  </Metadata>
  <Records>${items}</Records>
</TenisCashOSExport>`;
    res.set({ 'Content-Type': 'application/xml', 'Content-Disposition': 'attachment; filename="produtos.xml"' });
    res.send(xml);
  } catch (err) {
    res.status(500).json({ error: 'Erro ao exportar' });
  }
});

function escapeXml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

module.exports = router;
