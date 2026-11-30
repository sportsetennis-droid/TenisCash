const crypto = require('crypto');

let ready = null;

async function ensureSchema(prisma) {
  if (!ready) {
    ready = (async () => {
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "NfeXmlArchive" (
      "accessKey" TEXT PRIMARY KEY,
      "recipientCnpj" TEXT NOT NULL,
      "issueYear" INTEGER NOT NULL,
      "issuerCnpj" TEXT,
      "issuerName" TEXT,
      "number" TEXT,
      "series" TEXT,
      "issueDate" TIMESTAMP(3),
      "fileName" TEXT NOT NULL,
      "xmlContent" TEXT NOT NULL,
      "sha256" TEXT NOT NULL,
      "source" TEXT NOT NULL DEFAULT 'upload',
      "documentId" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT NOW()
    )`);
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "NfeXmlArchive_recipient_year_idx" ON "NfeXmlArchive" ("recipientCnpj", "issueYear")`);
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "NfeXmlArchive_issueDate_idx" ON "NfeXmlArchive" ("issueDate")`);
    })()
      .catch((e) => { ready = null; throw e; });
  }
  return ready;
}

const one = (xml, tag) => (String(xml || '').match(new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([^<]*)<\\/(?:\\w+:)?${tag}>`, 'i')) || [])[1] || null;

function metadata(xml, fileName = 'nfe.xml') {
  const text = String(xml || '').trim();
  const accessKey = (text.match(/\bId=["']NFe(\d{44})["']/i) || [])[1] || one(text, 'chNFe');
  if (!accessKey || !/^\d{44}$/.test(accessKey)) throw new Error('XML sem chave de acesso válida de NF-e');
  const inf = text.match(/<(?:\w+:)?infNFe\b[\s\S]*?<\/(?:\w+:)?infNFe>/i)?.[0] || text;
  const recipient = inf.match(/<(?:\w+:)?dest\b[\s\S]*?<\/(?:\w+:)?dest>/i)?.[0] || '';
  const issuer = inf.match(/<(?:\w+:)?emit\b[\s\S]*?<\/(?:\w+:)?emit>/i)?.[0] || '';
  const ide = inf.match(/<(?:\w+:)?ide\b[\s\S]*?<\/(?:\w+:)?ide>/i)?.[0] || '';
  const recipientCnpj = String(one(recipient, 'CNPJ') || '').replace(/\D/g, '');
  if (recipientCnpj.length !== 14) throw new Error('XML sem CNPJ destinatário válido');
  const issueRaw = one(ide, 'dhEmi') || one(ide, 'dEmi');
  const issueDate = issueRaw ? new Date(issueRaw) : null;
  const issueYear = issueDate && !Number.isNaN(issueDate.getTime()) ? issueDate.getFullYear() : Number(`20${accessKey.slice(2, 4)}`);
  if (!Number.isInteger(issueYear) || issueYear < 2000 || issueYear > 2100) throw new Error('Ano da NF-e inválido');
  return {
    accessKey, recipientCnpj, issueYear,
    issuerCnpj: String(one(issuer, 'CNPJ') || '').replace(/\D/g, '') || null,
    issuerName: one(issuer, 'xNome'), number: one(ide, 'nNF'), series: one(ide, 'serie'),
    issueDate: issueDate && !Number.isNaN(issueDate.getTime()) ? issueDate : null,
    fileName: String(fileName || `${accessKey}.xml`).replace(/[\\/:*?"<>|]/g, '_'),
    xmlContent: text,
    sha256: crypto.createHash('sha256').update(text).digest('hex'),
  };
}

async function save(prisma, xml, { fileName, source = 'upload', documentId = null, allowedRecipients = null } = {}) {
  await ensureSchema(prisma);
  const m = metadata(xml, fileName);
  if (allowedRecipients && !allowedRecipients.has(m.recipientCnpj)) throw new Error(`CNPJ destinatário fora das lojas: ${m.recipientCnpj}`);
  await prisma.$executeRaw`INSERT INTO "NfeXmlArchive"
    ("accessKey","recipientCnpj","issueYear","issuerCnpj","issuerName","number","series","issueDate","fileName","xmlContent","sha256","source","documentId")
    VALUES (${m.accessKey},${m.recipientCnpj},${m.issueYear},${m.issuerCnpj},${m.issuerName},${m.number},${m.series},${m.issueDate},${m.fileName},${m.xmlContent},${m.sha256},${source},${documentId})
    ON CONFLICT ("accessKey") DO UPDATE SET
      "recipientCnpj"=EXCLUDED."recipientCnpj", "issueYear"=EXCLUDED."issueYear", "issuerCnpj"=EXCLUDED."issuerCnpj",
      "issuerName"=EXCLUDED."issuerName", "number"=EXCLUDED."number", "series"=EXCLUDED."series",
      "issueDate"=EXCLUDED."issueDate", "fileName"=EXCLUDED."fileName", "xmlContent"=EXCLUDED."xmlContent",
      "sha256"=EXCLUDED."sha256", "source"=EXCLUDED."source",
      "documentId"=COALESCE(EXCLUDED."documentId", "NfeXmlArchive"."documentId"), "updatedAt"=NOW()`;
  return m;
}

module.exports = { ensureSchema, metadata, save };
