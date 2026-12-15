// Regrava os impostos das notas já importadas a partir do XML guardado em "NfeXmlArchive".
// Notas antigas entraram sem ICMS/PIS/COFINS por item; sem isso não há como saber o crédito.
// Só escreve campos de imposto (e CFOP/CST quando vazios). Não toca em quantidade, valor,
// produto, estoque nem custo.
const { parseNfeXml } = require('./xmlNfeParser');

const TAX = ['icmsBase', 'icmsValue', 'icmsStValue', 'fcpValue', 'fcpStValue', 'difalDestValue', 'ipiValue',
  'pisCst', 'pisBase', 'pisValue', 'cofinsCst', 'cofinsBase', 'cofinsValue', 'cbsValue', 'ibsValue'];
const DOC_TAX = ['icmsValue', 'icmsStValue', 'fcpValue', 'fcpStValue', 'difalDestValue', 'ipiValue', 'pisValue', 'cofinsValue', 'cbsValue', 'ibsValue'];
const cents = (n) => Math.round((Number(n) || 0) * 100);
const keyOf = (i) => [String(i.supplierCode || '').trim(), Math.round((Number(i.quantity) || 0) * 1000), cents(i.totalValue)].join('|');

// Casa item do banco com item do XML pelo código do fornecedor + quantidade + valor, na ordem.
function pairItems(dbItems, xmlItems) {
  const pool = new Map();
  for (const x of xmlItems) { const k = keyOf(x); if (!pool.has(k)) pool.set(k, []); pool.get(k).push(x); }
  const pairs = [], unmatched = [];
  for (const d of dbItems) {
    const list = pool.get(keyOf(d));
    if (list && list.length) pairs.push([d, list.shift()]); else unmatched.push(d);
  }
  return { pairs, unmatched };
}

async function status(prisma) {
  const [row] = await prisma.$queryRawUnsafe(`
    SELECT
      (SELECT count(*)::int FROM "XmlFiscalDocument") AS notas,
      (SELECT count(*)::int FROM "XmlFiscalDocument" d WHERE EXISTS (SELECT 1 FROM "NfeXmlArchive" a WHERE a."accessKey" = d."accessKey")) AS "notasComXml",
      (SELECT count(*)::int FROM "NfeXmlArchive") AS "xmlGuardados",
      (SELECT count(*)::int FROM "XmlFiscalItem") AS itens,
      (SELECT count(*)::int FROM "XmlFiscalItem" i WHERE i."icmsValue" IS NULL AND i."pisValue" IS NULL AND i."cofinsValue" IS NULL) AS "itensSemImposto",
      (SELECT count(*)::int FROM "XmlFiscalItem" i JOIN "XmlFiscalDocument" d ON d.id = i."fiscalDocumentId"
         WHERE i."icmsValue" IS NULL AND i."pisValue" IS NULL AND i."cofinsValue" IS NULL
           AND NOT EXISTS (SELECT 1 FROM "NfeXmlArchive" a WHERE a."accessKey" = d."accessKey")) AS "itensSemImpostoESemXml"`);
  const semXml = await prisma.$queryRawUnsafe(`
    SELECT coalesce(d."docType", 'entrada') AS tipo, extract(year FROM d."issueDate")::int AS ano, count(*)::int AS notas, coalesce(sum(d."totalValue"), 0)::float AS valor
    FROM "XmlFiscalDocument" d
    WHERE NOT EXISTS (SELECT 1 FROM "NfeXmlArchive" a WHERE a."accessKey" = d."accessKey")
    GROUP BY 1, 2 ORDER BY 1, 2`);
  return { ...row, notasSemXml: semXml };
}

async function run(prisma, { limit = 150, after = '' } = {}) {
  const rows = await prisma.$queryRawUnsafe(`
    SELECT a."accessKey", a."xmlContent", d.id AS "docId"
    FROM "NfeXmlArchive" a JOIN "XmlFiscalDocument" d ON d."accessKey" = a."accessKey"
    WHERE a."accessKey" > $1 ORDER BY a."accessKey" ASC LIMIT $2`, String(after || ''), Math.min(Math.max(Number(limit) || 150, 1), 400));
  const out = { examinadas: rows.length, notasAtualizadas: 0, itensAtualizados: 0, itensNaoCasados: 0, erros: [], next: rows.length ? rows[rows.length - 1].accessKey : null };
  for (const row of rows) {
    try {
      const parsed = await parseNfeXml(row.xmlContent);
      const dbItems = await prisma.xmlFiscalItem.findMany({ where: { fiscalDocumentId: row.docId }, select: { id: true, supplierCode: true, quantity: true, totalValue: true, cfop: true, cst: true }, orderBy: { createdAt: 'asc' } });
      const { pairs, unmatched } = pairItems(dbItems, parsed.items);
      const ops = pairs.map(([d, x]) => {
        const data = Object.fromEntries(TAX.map((k) => [k, x[k]]));
        if (!d.cfop && x.cfop) data.cfop = x.cfop;
        if (!d.cst && x.cst) data.cst = x.cst;
        return prisma.xmlFiscalItem.update({ where: { id: d.id }, data });
      });
      ops.push(prisma.xmlFiscalDocument.update({ where: { id: row.docId }, data: Object.fromEntries(DOC_TAX.map((k) => [k, parsed[k]])) }));
      await prisma.$transaction(ops);
      out.notasAtualizadas++; out.itensAtualizados += pairs.length; out.itensNaoCasados += unmatched.length;
    } catch (e) { if (out.erros.length < 30) out.erros.push({ chave: row.accessKey, erro: String(e.message).slice(0, 160) }); }
  }
  return out;
}

module.exports = { status, run, pairItems };
