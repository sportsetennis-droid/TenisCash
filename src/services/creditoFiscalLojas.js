// Crédito fiscal por loja (Lucro Real).
// Para cada CNPJ do grupo: notas que entraram (compra e transferência recebida), notas que saíram
// (transferência emitida, cupons e notas de venda) e se o estoque que está hoje na loja tem nota
// de entrada NAQUELE CNPJ. Estoque vendido por um CNPJ que não recebeu a nota gera débito sem crédito.
//
// Só lê. Não muda estoque, nota nem preço. Os valores de imposto são os DESTACADOS nas notas;
// o que é efetivamente creditável é decisão da contabilidade.

const GROUP_ROOT = process.env.GROUP_CNPJ_ROOT || '44052617';
const DIG = (col) => `regexp_replace(coalesce(${col}, ''), '\\D', '', 'g')`;
const EAN_OK = (col) => `${col} ~ '^[0-9]{8,14}$'`;
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const num = (n) => Number(n) || 0;

function periodBounds(quarter) {
  const m = /^(\d{4})-Q([1-4])$/.exec(String(quarter || ''));
  if (!m) return null;
  const y = Number(m[1]), q = Number(m[2]);
  // Trimestre no horário de João Pessoa (UTC-3).
  return { from: new Date(Date.UTC(y, (q - 1) * 3, 1, 3)), to: new Date(Date.UTC(y, q * 3, 1, 3)) };
}
function currentQuarter(now = new Date()) {
  const local = new Date(now.getTime() - 3 * 3600000);
  return `${local.getUTCFullYear()}-Q${Math.floor(local.getUTCMonth() / 3) + 1}`;
}

const TAX_SUMS = `
  count(DISTINCT d.id)::int AS notas,
  coalesce(sum(i."totalValue"), 0)::float AS valor,
  coalesce(sum(i.quantity), 0)::float AS pecas,
  coalesce(sum(i."icmsValue"), 0)::float AS icms,
  coalesce(sum(i."icmsStValue"), 0)::float AS "icmsSt",
  coalesce(sum(i."pisValue"), 0)::float AS pis,
  coalesce(sum(i."cofinsValue"), 0)::float AS cofins,
  coalesce(sum(i."ipiValue"), 0)::float AS ipi`;

function emptyMove() { return { notas: 0, valor: 0, pecas: 0, icms: 0, icmsSt: 0, pis: 0, cofins: 0, ipi: 0 }; }
function move(row) {
  if (!row) return emptyMove();
  return { notas: num(row.notas), valor: r2(row.valor), pecas: num(row.pecas), icms: r2(row.icms), icmsSt: r2(row.icmsSt), pis: r2(row.pis), cofins: r2(row.cofins), ipi: r2(row.ipi) };
}

// Notas importadas (XML) agrupadas por CNPJ do grupo, no papel de destinatário ou de emitente.
async function xmlMoves(prisma, side, bounds) {
  const col = side === 'recipient' ? 'd."recipientCnpj"' : 'd."issuerCnpj"';
  const params = [GROUP_ROOT + '%'];
  let when = '';
  if (bounds) { params.push(bounds.from, bounds.to); when = 'AND d."issueDate" >= $2 AND d."issueDate" < $3'; }
  return prisma.$queryRawUnsafe(`
    SELECT ${DIG(col)} AS cnpj, coalesce(d."docType", 'entrada') AS tipo, ${TAX_SUMS}
    FROM "XmlFiscalDocument" d LEFT JOIN "XmlFiscalItem" i ON i."fiscalDocumentId" = d.id
    WHERE ${DIG(col)} LIKE $1 ${when}
    GROUP BY 1, 2`, ...params);
}

// Documentos emitidos pelo TenisCash (cupom e nota própria), com os impostos lidos do XML autorizado.
async function ownEmissions(prisma, bounds) {
  const params = [];
  let when = '';
  if (bounds) { params.push(bounds.from, bounds.to); when = 'AND f."createdAt" >= $1 AND f."createdAt" < $2'; }
  const tot = (tag) => `coalesce(sum(nullif(substring(f."xmlContent" from '<ICMSTot>.*?<${tag}>([0-9.]+)</${tag}>'), '')::float), 0)::float`;
  return prisma.$queryRawUnsafe(`
    SELECT f."issuerId" AS "issuerId", f."docType" AS doc,
      CASE WHEN substring(f."xmlContent" from '<CFOP>([0-9]{4})</CFOP>') IN ('5152', '6152') THEN 'transferencia'
           WHEN substring(f."xmlContent" from '<CFOP>([0-9]{4})</CFOP>') ~ '^[123]' THEN 'devolucao'
           ELSE 'venda' END AS tipo,
      count(*)::int AS notas,
      coalesce(sum(f."totalValue"), 0)::float AS valor,
      count(*) FILTER (WHERE f."xmlContent" IS NULL)::int AS "semXml",
      ${tot('vICMS')} AS icms, ${tot('vPIS')} AS pis, ${tot('vCOFINS')} AS cofins, ${tot('vST')} AS "icmsSt"
    FROM "FiscalDocument" f
    WHERE f.status = 'authorized' ${when}
    GROUP BY 1, 2, 3`, ...params);
}

// ---------- Estoque de hoje contra as notas do CNPJ da loja, PRODUTO a PRODUTO ----------
// Cada item de nota é ligado a um produto por: código de barras do item; vínculo gravado na importação;
// ou código do fornecedor que é o próprio código de barras. O que não liga a produto nenhum é contado à parte.
const BC = `bc AS (SELECT ps.barcode, (array_agg(ps."productId" ORDER BY p.active DESC, ps."productId"))[1] AS pid FROM "ProductSize" ps JOIN "Product" p ON p.id = ps."productId" WHERE ${EAN_OK('ps.barcode')} GROUP BY 1),
  des AS (SELECT upper(trim(e.description)) AS k, min(coalesce(eb.pid, e."productId")) AS pid
    FROM "XmlFiscalItem" e JOIN "XmlFiscalDocument" ed ON ed.id = e."fiscalDocumentId" LEFT JOIN bc eb ON eb.barcode = e.ean
    WHERE coalesce(ed."docType", 'entrada') = 'entrada' AND length(trim(e.description)) >= 8
    GROUP BY 1 HAVING count(DISTINCT coalesce(eb.pid, e."productId")) = 1 AND count(*) FILTER (WHERE coalesce(eb.pid, e."productId") IS NULL) = 0),
  -- Notas de transferência com crédito de ICMS emitidas pelo TenisCash para regularizar peça que já está na loja.
  procdocs AS (SELECT "accessKey" FROM "FiscalDocument" WHERE status = 'authorized' AND "docType" <> 'NFCE' AND "xmlContent" LIKE '%<CST>90</CST>%' AND "xmlContent" ~ '<CFOP>[56]152</CFOP>')`;
const PID_JOINS = `
  LEFT JOIN "Product" px ON px.id = i."supplierCode"
  LEFT JOIN bc b1 ON b1.barcode = i.ean
  LEFT JOIN bc b2 ON b2.barcode = i."supplierCode"
  LEFT JOIN bc b3 ON b3.barcode = ltrim(i."supplierCode", '0')
  LEFT JOIN bc b4 ON b4.barcode = substring(i."supplierCode" from '-([0-9]{8,14})$')
  LEFT JOIN des ON des.k = upper(trim(i.description))`;
// A descrição só liga quando é idêntica à de nota de compra e essa descrição pertence a um único produto.
const PID = `coalesce(px.id, b1.pid, i."productId", b2.pid, b3.pid, b4.pid, des.pid)`;
const VIA = `CASE WHEN px.id IS NOT NULL OR b1.pid IS NOT NULL THEN 'codigo de barras' WHEN i."productId" IS NOT NULL THEN 'vinculo da importacao' WHEN b2.pid IS NOT NULL OR b3.pid IS NOT NULL OR b4.pid IS NOT NULL THEN 'codigo do fornecedor' WHEN des.pid IS NOT NULL THEN 'descricao da compra' ELSE 'sem ligacao' END`;

async function noteMoves(prisma) {
  const side = (col, tipos) => prisma.$queryRawUnsafe(`
    WITH ${BC}
    SELECT ${DIG(col)} AS cnpj, coalesce(d."docType", 'entrada') AS tipo, ${PID} AS pid, ${VIA} AS via,
      sum(i.quantity)::float AS q, sum(coalesce(i."icmsValue", 0))::float AS icms, array_agg(DISTINCT d."accessKey") FILTER (WHERE d."docType" = 'transferencia') AS chaves,
      (d."accessKey" IN (SELECT "accessKey" FROM procdocs)) AS proc
    FROM "XmlFiscalItem" i JOIN "XmlFiscalDocument" d ON d.id = i."fiscalDocumentId" ${PID_JOINS}
    WHERE ${DIG(col)} LIKE $1 AND coalesce(d."docType", 'entrada') IN (${tipos}) AND i.quantity > 0
    GROUP BY 1, 2, 3, 4, d."accessKey" IN (SELECT "accessKey" FROM procdocs)`, GROUP_ROOT + '%');
  const [inRows, outRows] = await Promise.all([side('d."recipientCnpj"', `'entrada', 'transferencia'`), side('d."issuerCnpj"', `'transferencia'`)]);
  return { inRows, outRows };
}
// Transferências emitidas pelo próprio TenisCash que não estão entre as notas importadas.
async function ownTransfers(prisma, knownKeys) {
  const docs = await prisma.$queryRawUnsafe(`
    SELECT f."accessKey" AS chave, ${DIG('fi.cnpj')} AS cnpj, f."xmlContent" AS xml
    FROM "FiscalDocument" f JOIN "FiscalIssuer" fi ON fi.id = f."issuerId"
    WHERE f.status = 'authorized' AND f."docType" <> 'NFCE' AND f."xmlContent" ~ '<CFOP>[56]152</CFOP>'`);
  const tag = (x, t) => { const m = new RegExp('<' + t + '>([^<]*)</' + t + '>').exec(x); return m ? m[1] : ''; };
  const out = []; const procSent = {}; // por destino e código de barras: peças já transferidas por nota de regularização
  for (const d of docs) {
    const isProc = d.xml.includes('<CST>90</CST>');
    if (isProc) { const to = (/<dest>[\s\S]*?<CNPJ>(\d+)<\/CNPJ>/.exec(d.xml) || [])[1] || '';
      for (const det of d.xml.match(/<det[\s>][\s\S]*?<\/det>/g) || []) { const k = to + '|' + tag(det, 'cEAN'); procSent[k] = (procSent[k] || 0) + (Number(tag(det, 'qCom')) || 0); } }
    if (d.chave && knownKeys.has(d.chave)) continue;
    const dest = (/<dest>[\s\S]*?<CNPJ>(\d+)<\/CNPJ>/.exec(d.xml) || [])[1] || '';
    for (const det of d.xml.match(/<det[\s>][\s\S]*?<\/det>/g) || []) {
      const q = Number(tag(det, 'qCom')) || 0; if (q <= 0) continue;
      out.push({ from: d.cnpj, to: dest, ean: tag(det, 'cEAN'), code: tag(det, 'cProd'), q, icms: Number(tag(det, 'vICMS')) || 0, proc: d.xml.includes('<CST>90</CST>') });
    }
  }
  out.procSent = procSent;
  return out;
}
// "Bipado" = bipe aplicado das contagens de substituição não canceladas (a contagem nova de cada loja).
// O que já saiu depois da contagem não conta: vale o menor entre o bipado e o que a loja tem hoje.
const BIPADO = `(SELECT coalesce(b."storeId", r."storeId") AS "storeId", b."productSizeId", count(*)::float AS cnt
  FROM "StocktakeBipe" b JOIN "StocktakeRound" r ON r.id = b."roundId"
  WHERE r."operationType" = 'replacement' AND r.status NOT IN ('cancelled', 'canceled') AND b.applied = true AND b."excludedAt" IS NULL AND b."productSizeId" IS NOT NULL
  GROUP BY 1, 2)`;
async function countSummary(prisma) {
  const [bip, tot] = await Promise.all([
    prisma.$queryRawUnsafe(`SELECT x."storeId" AS store, sum(x.cnt)::float AS bipadas, sum(least(x.cnt, greatest(coalesce(ss.stock, 0), 0)))::float AS "naLoja"
      FROM ${BIPADO} x LEFT JOIN "StoreStock" ss ON ss."storeId" = x."storeId" AND ss."productSizeId" = x."productSizeId" GROUP BY 1`),
    prisma.$queryRawUnsafe(`SELECT "storeId" AS store, sum(stock)::float AS total FROM "StoreStock" WHERE stock > 0 GROUP BY 1`),
  ]);
  const out = {};
  for (const r of tot) out[r.store] = { bipadas: 0, naLoja: 0, estoqueTotal: num(r.total) };
  for (const r of bip) { const o = (out[r.store] = out[r.store] || { bipadas: 0, naLoja: 0, estoqueTotal: 0 }); o.bipadas = num(r.bipadas); o.naLoja = num(r.naLoja); }
  for (const o of Object.values(out)) { o.jaSaiu = o.bipadas - o.naLoja; o.naoBipado = Math.max(0, o.estoqueTotal - o.naLoja); }
  return out;
}
async function coverageData(prisma, base) {
  const stockSql = base === 'tudo' ? `
      SELECT ss."storeId" AS store, ps."productId" AS pid, sum(ss.stock)::float AS qty, sum(ss.stock * coalesce(p.price, 0))::float AS venda
      FROM "StoreStock" ss JOIN "ProductSize" ps ON ps.id = ss."productSizeId" JOIN "Product" p ON p.id = ps."productId"
      WHERE ss.stock > 0 GROUP BY 1, 2` : `
      SELECT x."storeId" AS store, ps."productId" AS pid, sum(least(x.cnt, ss.stock))::float AS qty, sum(least(x.cnt, ss.stock) * coalesce(p.price, 0))::float AS venda
      FROM ${BIPADO} x JOIN "StoreStock" ss ON ss."storeId" = x."storeId" AND ss."productSizeId" = x."productSizeId"
      JOIN "ProductSize" ps ON ps.id = x."productSizeId" JOIN "Product" p ON p.id = ps."productId"
      WHERE ss.stock > 0 GROUP BY 1, 2`;
  const [moves, stock, sold, grupo] = await Promise.all([
    noteMoves(prisma),
    prisma.$queryRawUnsafe(stockSql),
    prisma.$queryRawUnsafe(`
      SELECT sa."storeId" AS store, coalesce(ps."productId", si."productId") AS pid, sum(si.quantity)::float AS q
      FROM "SaleItem" si JOIN "Sale" sa ON sa.id = si."saleId" LEFT JOIN "ProductSize" ps ON ps.id = si."productSizeId"
      WHERE sa.status = 'completed' AND coalesce(ps."productId", si."productId") IS NOT NULL GROUP BY 1, 2`),
    prisma.$queryRawUnsafe(`
      WITH ${BC}
      SELECT ${PID} AS pid, sum(i.quantity)::float AS q, sum(coalesce(i."icmsValue", 0))::float AS icms, sum(coalesce(i."pisValue", 0))::float AS pis,
        sum(coalesce(i."cofinsValue", 0))::float AS cofins, sum(i."totalValue")::float AS valor, mode() WITHIN GROUP (ORDER BY i.ncm) AS ncm,
        (array_agg(${DIG('d."recipientCnpj"')} ORDER BY i.quantity DESC))[1] AS comprador
      FROM "XmlFiscalItem" i JOIN "XmlFiscalDocument" d ON d.id = i."fiscalDocumentId" ${PID_JOINS}
      WHERE coalesce(d."docType", 'entrada') = 'entrada' AND i.quantity > 0 AND ${PID} IS NOT NULL
      GROUP BY 1`),
  ]);
  const known = new Set();
  for (const r of [...moves.inRows, ...moves.outRows]) for (const k of r.chaves || []) if (k) known.add(k);
  const own = await ownTransfers(prisma, known);
  if (own.length) {
    const tail = (c) => (/-([0-9]{8,14})$/.exec(String(c || '')) || [])[1] || '';
    const codes = [...new Set(own.flatMap((o) => [o.ean, o.code, String(o.code || '').replace(/^0+/, ''), tail(o.code)]).filter((c) => /^[0-9]{8,14}$/.test(c)))];
    const sizes = codes.length ? await prisma.productSize.findMany({ where: { barcode: { in: codes } }, select: { id: true, barcode: true, productId: true } }) : [];
    // O mesmo código de barras pode estar em dois produtos: vale o que tem estoque na loja de destino da nota.
    const cands = new Map();
    for (const x of sizes) { if (!cands.has(x.barcode)) cands.set(x.barcode, []); cands.get(x.barcode).push(x); }
    const amb = sizes.filter((x) => new Set(cands.get(x.barcode).map((c) => c.productId)).size > 1).map((x) => x.id);
    const where = amb.length ? await prisma.$queryRawUnsafe(`SELECT ss."productSizeId" AS sid, ${DIG('fi.cnpj')} AS cnpj FROM "StoreStock" ss JOIN "Store" st ON st.id = ss."storeId" JOIN "FiscalIssuer" fi ON fi.id = st."fiscalIssuerId" WHERE ss.stock > 0 AND ss."productSizeId" = ANY($1::text[])`, amb) : [];
    const hasAt = new Set(where.map((w) => w.sid + '|' + w.cnpj));
    const byCodeAt = (code, cnpj) => { const c = cands.get(code); if (!c) return null; const hit = c.find((x) => hasAt.has(x.id + '|' + cnpj)); return (hit || c[0]).productId; };
    // Nota nossa nova traz o código do produto no cProd: liga direto, sem depender do código de barras.
    const ids = [...new Set(own.map((o) => String(o.code || '')).filter((c) => c && !/^[0-9]+$/.test(c) && c.length >= 20))];
    const direct = new Set(ids.length ? (await prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((p) => p.id) : []);
    for (const o of own) {
      const at = (c) => byCodeAt(c, o.to);
      const pid = (direct.has(String(o.code)) ? String(o.code) : null) || at(o.ean) || at(o.code) || at(String(o.code || '').replace(/^0+/, '')) || at(tail(o.code)) || null;
      const via = pid ? (direct.has(String(o.code)) || cands.has(o.ean) ? 'codigo de barras' : 'codigo do fornecedor') : 'sem ligacao';
      moves.outRows.push({ cnpj: o.from, tipo: 'transferencia', pid, via, q: o.q, icms: o.icms, proc: o.proc });
      if (o.to.startsWith(GROUP_ROOT)) moves.inRows.push({ cnpj: o.to, tipo: 'transferencia', pid, via, q: o.q, icms: o.icms, proc: o.proc });
    }
  }
  return { moves, stock, sold, grupo, ownTransferItems: own.length, procSent: own.procSent || {} };
}

function emptyCoverage() {
  return {
    pecasEstoque: 0, comNota: 0, semNotaNestaLoja: 0, semNotaDeCompra: 0,
    vendaEstoque: 0, vendaComNota: 0,
    creditoEmEstoque: { icms: 0, pis: 0, cofins: 0 },
    creditoEmOutroCnpj: { icms: 0, pis: 0, cofins: 0 },
    notaEmOutroCnpj: {},
  };
}

// Regra do saldo: o que entrou por nota no CNPJ, menos o que saiu por transferência e por venda.
// O que a loja tem acima desse saldo está lá sem nota de entrada naquele CNPJ.
function splitCoverage(row) {
  const qty = num(row.qty);
  const saldo = row.saldo != null ? Math.max(0, num(row.saldo)) : Math.max(0, num(row.compra) + num(row.recebida) - num(row.enviada) - num(row.vendida));
  const comNota = row.cnpj ? Math.min(qty, saldo) : 0;
  const semNota = qty - comNota;
  const temCompra = num(row.grupoQ) > 0;
  const unit = (v) => (temCompra ? num(v) / num(row.grupoQ) : 0);
  return {
    qty, comNota,
    semNotaNestaLoja: temCompra ? semNota : 0,
    semNotaDeCompra: temCompra ? 0 : semNota,
    unit: { icms: unit(row.grupoIcms), pis: unit(row.grupoPis), cofins: unit(row.grupoCofins) },
    // Crédito por peça que entrou de fato neste CNPJ: a compra traz o imposto da compra; a transferência só o ICMS destacado nela.
    unitAqui: (() => { const c = num(row.compra), e = c + num(row.recebida); if (e <= 0) return { icms: 0, pis: 0, cofins: 0 };
      return { icms: (c * unit(row.grupoIcms) + num(row.icmsRecebido)) / e, pis: c * unit(row.grupoPis) / e, cofins: c * unit(row.grupoCofins) / e }; })(),
  };
}

// Junta tudo por (CNPJ, produto). Lojas que dividem o mesmo CNPJ dividem o mesmo saldo de notas.
function coverageRows(data, stores, cnpjByStore) {
  const K = (c, p) => c + '|' + p;
  const bal = new Map();
  const at = (c, p) => { const k = K(c, p); if (!bal.has(k)) bal.set(k, { compra: 0, recebida: 0, recebidaProc: 0, enviada: 0, vendida: 0, icmsRecebido: 0 }); return bal.get(k); };
  const semLigacao = {}; // por CNPJ: peças de nota que não ligaram a produto nenhum
  const via = {};
  const miss = (c) => (semLigacao[c] = semLigacao[c] || { compra: 0, recebida: 0, enviada: 0 });
  for (const r of data.moves.inRows) {
    const campo = r.tipo === 'transferencia' ? 'recebida' : 'compra';
    via[r.via] = (via[r.via] || 0) + num(r.q);
    if (!r.pid) { miss(r.cnpj)[campo] += num(r.q); continue; }
    const b = at(r.cnpj, r.pid); b[campo] += num(r.q); if (campo === 'recebida') { b.icmsRecebido += num(r.icms); if (r.proc) b.recebidaProc += num(r.q); }
  }
  for (const r of data.moves.outRows) { if (!r.pid) { miss(r.cnpj).enviada += num(r.q); continue; } at(r.cnpj, r.pid).enviada += num(r.q); }
  for (const r of data.sold) { const c = cnpjByStore.get(r.store); if (c) at(c, r.pid).vendida += num(r.q); }
  const grupo = new Map(data.grupo.map((g) => [g.pid, g]));
  const left = new Map(); // saldo de notas ainda não usado por outra loja do mesmo CNPJ
  const order = new Map(stores.map((s, i) => [s.id, i]));
  const rows = [];
  for (const st of [...data.stock].sort((x, y) => (order.get(x.store) ?? 99) - (order.get(y.store) ?? 99))) {
    const cnpj = cnpjByStore.get(st.store) || null;
    const b = cnpj ? at(cnpj, st.pid) : { compra: 0, recebida: 0, enviada: 0, vendida: 0, icmsRecebido: 0 };
    const k = K(cnpj, st.pid);
    // Nota emitida para regularizar peça que já está na loja cobre essa peça: venda antiga sem nota não a consome.
    if (cnpj && !left.has(k)) left.set(k, Math.max(0, b.compra + b.recebida - num(b.recebidaProc) - b.enviada - b.vendida) + num(b.recebidaProc));
    const g = grupo.get(st.pid) || {};
    const row = { store: st.store, cnpj, pid: st.pid, qty: num(st.qty), venda: num(st.venda), saldo: cnpj ? left.get(k) : 0, ...b,
      grupoQ: g.q, grupoIcms: g.icms, grupoPis: g.pis, grupoCofins: g.cofins, grupoValor: g.valor, grupoNcm: g.ncm, comprador: g.comprador };
    if (cnpj) left.set(k, Math.max(0, left.get(k) - Math.min(row.qty, row.saldo)));
    rows.push(row);
  }
  // Crédito de ICMS da compra das peças que a loja recebeu por transferência e que não veio destacado na transferência.
  const naoTransferido = {};
  for (const [k, b] of bal) {
    const [c, pid] = k.split('|'); const g = grupo.get(pid);
    const liquido = Math.max(0, b.recebida - b.enviada);
    if (!liquido || !g || !num(g.q)) continue;
    const t = (naoTransferido[c] = naoTransferido[c] || { pecas: 0, icmsDaCompra: 0, icmsDestacado: 0 });
    t.pecas += liquido; t.icmsDaCompra += liquido * num(g.icms) / num(g.q); t.icmsDestacado += b.recebida ? b.icmsRecebido * liquido / b.recebida : 0;
  }
  return { rows, semLigacao, via, naoTransferido };
}

async function build(prisma, { quarter, base } = {}) {
  const q = periodBounds(quarter) ? quarter : currentQuarter();
  const bounds = periodBounds(q);
  const [stores, issuers, inAll, outAll, inQ, outQ, ownAll, ownQ, cov, semXml, contagem] = await Promise.all([
    prisma.store.findMany({ where: { active: true }, select: { id: true, code: true, name: true, fiscalIssuerId: true }, orderBy: { code: 'asc' } }),
    prisma.fiscalIssuer.findMany({ select: { id: true, cnpj: true, fantasyName: true, companyName: true } }),
    xmlMoves(prisma, 'recipient', null), xmlMoves(prisma, 'issuer', null),
    xmlMoves(prisma, 'recipient', bounds), xmlMoves(prisma, 'issuer', bounds),
    ownEmissions(prisma, null), ownEmissions(prisma, bounds),
    coverageData(prisma, base), missingXml(prisma), countSummary(prisma),
  ]);
  const digits = (s) => String(s || '').replace(/\D/g, '');
  const issuerById = new Map(issuers.map((i) => [i.id, { ...i, cnpj: digits(i.cnpj) }]));
  const storeCodeByCnpj = new Map();
  for (const s of stores) { const i = issuerById.get(s.fiscalIssuerId); if (i && !storeCodeByCnpj.has(i.cnpj)) storeCodeByCnpj.set(i.cnpj, s.code); }

  const cnpjByStore = new Map();
  for (const s of stores) { const i = issuerById.get(s.fiscalIssuerId); if (i && i.cnpj) cnpjByStore.set(s.id, i.cnpj); }
  const cv = coverageRows(cov, stores, cnpjByStore);

  const pick = (rows, cnpj, tipo) => move(rows.find((r) => r.cnpj === cnpj && r.tipo === tipo));
  const own = (rows, issuerId) => {
    const out = { cupons: { notas: 0, valor: 0, icms: 0, pis: 0, cofins: 0, icmsSt: 0, semXml: 0 }, notasVenda: { notas: 0, valor: 0, icms: 0, pis: 0, cofins: 0, icmsSt: 0, semXml: 0 }, transferencias: { notas: 0, valor: 0 }, devolucoes: { notas: 0, valor: 0, icms: 0, pis: 0, cofins: 0 } };
    for (const r of rows.filter((x) => x.issuerId === issuerId)) {
      const target = r.tipo === 'transferencia' ? out.transferencias : r.tipo === 'devolucao' ? out.devolucoes : (r.doc === 'NFCE' ? out.cupons : out.notasVenda);
      for (const k of Object.keys(target)) target[k] = r2(num(target[k]) + num(r[k]));
    }
    return out;
  };
  const periodo = (inRows, outRows, ownRows, cnpj, issuerId) => {
    const compras = pick(inRows, cnpj, 'entrada');
    const transferRecebidas = pick(inRows, cnpj, 'transferencia');
    const transferEmitidas = pick(outRows, cnpj, 'transferencia');
    const emitidas = issuerId ? own(ownRows, issuerId) : own([], null);
    const debito = {
      icms: r2(emitidas.cupons.icms + emitidas.notasVenda.icms),
      pis: r2(emitidas.cupons.pis + emitidas.notasVenda.pis),
      cofins: r2(emitidas.cupons.cofins + emitidas.notasVenda.cofins),
    };
    // Devolução de venda (nota de entrada própria) devolve o imposto da venda desfeita.
    const credito = {
      icms: r2(compras.icms + transferRecebidas.icms - transferEmitidas.icms + emitidas.devolucoes.icms),
      pis: r2(compras.pis + emitidas.devolucoes.pis),
      cofins: r2(compras.cofins + emitidas.devolucoes.cofins),
    };
    return {
      compras, transferRecebidas, transferEmitidas, emitidas, debito, credito,
      saldo: { icms: r2(credito.icms - debito.icms), pis: r2(credito.pis - debito.pis), cofins: r2(credito.cofins - debito.cofins) },
    };
  };

  const lojas = stores.map((s) => {
    const issuer = issuerById.get(s.fiscalIssuerId) || null;
    const cnpj = issuer ? issuer.cnpj : null;
    const c = emptyCoverage();
    for (const row of cv.rows.filter((r) => r.store === s.id)) {
      const p = splitCoverage(row);
      c.pecasEstoque += p.qty; c.comNota += p.comNota; c.semNotaNestaLoja += p.semNotaNestaLoja; c.semNotaDeCompra += p.semNotaDeCompra;
      c.vendaEstoque += row.venda; c.vendaComNota += p.qty ? row.venda * p.comNota / p.qty : 0;
      for (const k of ['icms', 'pis', 'cofins']) {
        c.creditoEmEstoque[k] += p.comNota * p.unitAqui[k];
        c.creditoEmOutroCnpj[k] += p.semNotaNestaLoja * p.unit[k];
      }
      if (p.semNotaNestaLoja > 0) {
        const from = storeCodeByCnpj.get(row.comprador) || row.comprador || 'outro';
        c.notaEmOutroCnpj[from] = (c.notaEmOutroCnpj[from] || 0) + p.semNotaNestaLoja;
      }
    }
    c.vendaEstoque = r2(c.vendaEstoque); c.vendaComNota = r2(c.vendaComNota);
    for (const k of ['icms', 'pis', 'cofins']) { c.creditoEmEstoque[k] = r2(c.creditoEmEstoque[k]); c.creditoEmOutroCnpj[k] = r2(c.creditoEmOutroCnpj[k]); }
    const nt = cnpj ? cv.naoTransferido[cnpj] : null;
    c.contagem = contagem[s.id] || { bipadas: 0, naLoja: 0, jaSaiu: 0, naoBipado: 0, estoqueTotal: 0 };
    c.transferencias = {
      pecasRecebidas: nt ? nt.pecas : 0,
      icmsDaCompra: nt ? r2(nt.icmsDaCompra) : 0, icmsDestacado: nt ? r2(nt.icmsDestacado) : 0,
      icmsQueNaoVeio: nt ? r2(Math.max(0, nt.icmsDaCompra - nt.icmsDestacado)) : 0,
      semLigacao: (cnpj && cv.semLigacao[cnpj]) || { compra: 0, recebida: 0, enviada: 0 },
    };
    return {
      storeId: s.id, code: s.code, name: s.name, cnpj,
      semCnpj: !cnpj,
      acumulado: cnpj ? periodo(inAll, outAll, ownAll, cnpj, issuer.id) : null,
      trimestre: cnpj ? periodo(inQ, outQ, ownQ, cnpj, issuer.id) : null,
      estoque: c,
    };
  });

  // Se a loja vender o estoque de hoje pelo preço de etiqueta: o imposto da venda contra o crédito das notas.
  // Alíquota = o que os cupons da própria loja destacaram até hoje; loja sem cupom usa a média do grupo.
  const vendaDe = (l) => (l.acumulado ? num(l.acumulado.emitidas.cupons.valor) + num(l.acumulado.emitidas.notasVenda.valor) : 0);
  const TAXES = ['icms', 'pis', 'cofins'];
  const grupoVenda = lojas.reduce((t, l) => t + vendaDe(l), 0);
  const grupoRate = {}; for (const k of TAXES) grupoRate[k] = grupoVenda > 0 ? lojas.reduce((t, l) => t + num(l.acumulado?.debito[k]), 0) / grupoVenda : null;
  const compraValor = lojas.reduce((t, l) => t + num(l.acumulado?.compras.valor), 0);
  const creditoPorRealComprado = compraValor > 0 ? lojas.reduce((t, l) => t + num(l.acumulado?.compras.icms), 0) / compraValor : null;
  for (const l of lojas) {
    const v = vendaDe(l), own = v >= 1000;
    const rate = {}; for (const k of TAXES) rate[k] = own ? num(l.acumulado.debito[k]) / v : grupoRate[k];
    const e = l.estoque, deb = {}, aqui = {}, comOutro = {};
    for (const k of TAXES) {
      deb[k] = rate[k] == null ? null : r2(e.vendaEstoque * rate[k]);
      aqui[k] = deb[k] == null ? null : r2(e.creditoEmEstoque[k] - deb[k]);
      comOutro[k] = deb[k] == null ? null : r2(e.creditoEmEstoque[k] + e.creditoEmOutroCnpj[k] - deb[k]);
    }
    e.seVender = { venda: e.vendaEstoque, aliquota: rate, aliquotaDe: own ? 'loja' : 'grupo', debito: deb, saldoComCreditoDaLoja: aqui, saldoSeOCreditoViesse: comOutro };
    if (l.trimestre) {
      const falta = Math.max(0, -num(l.trimestre.saldo.icms));
      l.trimestre.paraZerarIcms = { falta: r2(falta), compraEstimada: creditoPorRealComprado ? r2(falta / creditoPorRealComprado) : null, creditoPorRealComprado };
    }
  }

  const sum = (get) => r2(lojas.reduce((t, l) => t + num(get(l)), 0));
  // O que é apurado por CNPJ entra uma vez só, mesmo com duas lojas no mesmo CNPJ.
  const seen = new Set(); const primeiras = lojas.filter((l) => !l.cnpj || (!seen.has(l.cnpj) && seen.add(l.cnpj)));
  const sumC = (get) => r2(primeiras.reduce((t, l) => t + num(get(l)), 0));
  const geral = {
    trimestre: {
      credito: { icms: sumC((l) => l.trimestre?.credito.icms), pis: sumC((l) => l.trimestre?.credito.pis), cofins: sumC((l) => l.trimestre?.credito.cofins) },
      debito: { icms: sumC((l) => l.trimestre?.debito.icms), pis: sumC((l) => l.trimestre?.debito.pis), cofins: sumC((l) => l.trimestre?.debito.cofins) },
      compras: { notas: sumC((l) => l.trimestre?.compras.notas), valor: sumC((l) => l.trimestre?.compras.valor) },
      cupons: { notas: sumC((l) => l.trimestre?.emitidas.cupons.notas), valor: sumC((l) => l.trimestre?.emitidas.cupons.valor) },
    },
    acumulado: {
      compras: { notas: sumC((l) => l.acumulado?.compras.notas), valor: sumC((l) => l.acumulado?.compras.valor) },
      transferRecebidas: sumC((l) => l.acumulado?.transferRecebidas.notas),
      transferEmitidas: sumC((l) => l.acumulado?.transferEmitidas.notas),
    },
    estoque: {
      pecasEstoque: sum((l) => l.estoque.pecasEstoque), comNota: sum((l) => l.estoque.comNota),
      semNotaNestaLoja: sum((l) => l.estoque.semNotaNestaLoja), semNotaDeCompra: sum((l) => l.estoque.semNotaDeCompra), vendaEstoque: sum((l) => l.estoque.vendaEstoque),
      icmsQueNaoVeio: sumC((l) => l.estoque.transferencias.icmsQueNaoVeio),
      contagem: { bipadas: sum((l) => l.estoque.contagem.bipadas), naLoja: sum((l) => l.estoque.contagem.naLoja), jaSaiu: sum((l) => l.estoque.contagem.jaSaiu), naoBipado: sum((l) => l.estoque.contagem.naoBipado) },
      ligacao: cv.via, transferenciasProprias: cov.ownTransferItems,
      creditoEmEstoque: { icms: sum((l) => l.estoque.creditoEmEstoque.icms), pis: sum((l) => l.estoque.creditoEmEstoque.pis), cofins: sum((l) => l.estoque.creditoEmEstoque.cofins) },
      creditoEmOutroCnpj: { icms: sum((l) => l.estoque.creditoEmOutroCnpj.icms), pis: sum((l) => l.estoque.creditoEmOutroCnpj.pis), cofins: sum((l) => l.estoque.creditoEmOutroCnpj.cofins) },
    },
  };
  for (const k of ['icms', 'pis', 'cofins']) geral.trimestre[`saldo_${k}`] = r2(geral.trimestre.credito[k] - geral.trimestre.debito[k]);
  return { quarter: q, base: base === 'tudo' ? 'tudo' : 'bipado', generatedAt: new Date().toISOString(), geral, lojas, semXml };
}

// Notas que estão no sistema sem o XML guardado: os impostos delas não entram na conta.
async function missingXml(prisma) {
  const notas = await prisma.$queryRawUnsafe(`
    SELECT d."accessKey" AS chave, d.number AS numero, d."issuerName" AS emitente, d."issueDate" AS data, coalesce(d."totalValue", 0)::float AS valor,
      coalesce(d."docType", 'entrada') AS tipo, ${DIG('d."recipientCnpj"')} AS destinatario,
      (SELECT count(*)::int FROM "XmlFiscalItem" i WHERE i."fiscalDocumentId" = d.id AND i."icmsValue" IS NULL AND i."pisValue" IS NULL AND i."cofinsValue" IS NULL) AS "itensSemImposto"
    FROM "XmlFiscalDocument" d
    WHERE NOT EXISTS (SELECT 1 FROM "NfeXmlArchive" a WHERE a."accessKey" = d."accessKey")
    ORDER BY d."issueDate" DESC NULLS LAST`);
  return { notas: notas.length, valor: r2(notas.reduce((t, n) => t + num(n.valor), 0)), itensSemImposto: notas.reduce((t, n) => t + num(n.itensSemImposto), 0), lista: notas };
}

// Lista, de uma loja, os produtos que estão no estoque acima do saldo de notas do CNPJ dela.
async function storeItems(prisma, storeId, { limit = 300, base } = {}) {
  const [stores, issuers, data] = await Promise.all([
    prisma.store.findMany({ where: { active: true }, select: { id: true, code: true, fiscalIssuerId: true }, orderBy: { code: 'asc' } }),
    prisma.fiscalIssuer.findMany({ select: { id: true, cnpj: true } }),
    coverageData(prisma, base),
  ]);
  const cnpjOf = new Map(issuers.map((i) => [i.id, String(i.cnpj || '').replace(/\D/g, '')]));
  const cnpjByStore = new Map();
  for (const s of stores) { const c = cnpjOf.get(s.fiscalIssuerId); if (c) cnpjByStore.set(s.id, c); }
  const items = [];
  for (const row of coverageRows(data, stores, cnpjByStore).rows.filter((r) => r.store === storeId)) {
    const p = splitCoverage(row);
    const falta = p.semNotaNestaLoja + p.semNotaDeCompra;
    if (falta <= 0) continue;
    items.push({ pid: row.pid, estoque: p.qty, comNota: p.comNota, semNota: falta,
      motivo: p.semNotaDeCompra > 0 ? 'sem nota de compra' : 'nota em outro CNPJ', compradoPor: row.comprador || null,
      compra: num(row.compra), recebida: num(row.recebida), enviada: num(row.enviada), vendida: num(row.vendida),
      credito: r2(falta * (p.unit.icms + p.unit.pis + p.unit.cofins)) });
  }
  items.sort((a, b) => b.semNota - a.semNota || b.credito - a.credito);
  const top = items.slice(0, limit);
  const prods = top.length ? await prisma.product.findMany({ where: { id: { in: top.map((i) => i.pid) } }, select: { id: true, name: true, brand: true, sku: true } }) : [];
  const byId = new Map(prods.map((p) => [p.id, p]));
  for (const it of top) { const p = byId.get(it.pid); it.produto = p ? p.name : null; it.marca = p ? p.brand : null; it.ref = p ? p.sku : null; }
  return { total: items.length, items: top };
}

// Diagnóstico: itens de transferência que não ligaram a produto, e por onde daria para ligar.
// Consultas simples e o cruzamento em memória (a versão toda em SQL estourava o tempo).
async function unlinkedTransfers(prisma) {
  const N = (v) => String(v || '').trim().toUpperCase();
  const [grupos, compras, cards] = await Promise.all([
    prisma.$queryRawUnsafe(`WITH ${BC}
      SELECT i."supplierCode" AS codigo, i.ean, i.description AS descricao, sum(i.quantity)::float AS pecas, count(*)::int AS itens, min(d."issueDate") AS de, max(d."issueDate") AS ate
      FROM "XmlFiscalItem" i JOIN "XmlFiscalDocument" d ON d.id = i."fiscalDocumentId" ${PID_JOINS}
      WHERE d."docType" = 'transferencia' AND i.quantity > 0 AND ${PID} IS NULL
      GROUP BY 1, 2, 3`),
    prisma.$queryRawUnsafe(`WITH ${BC}
      SELECT upper(trim(e."supplierCode")) AS codigo, upper(trim(e.description)) AS descricao, coalesce(eb.pid, e."productId") AS pid
      FROM "XmlFiscalItem" e JOIN "XmlFiscalDocument" ed ON ed.id = e."fiscalDocumentId" LEFT JOIN bc eb ON eb.barcode = e.ean
      WHERE coalesce(ed."docType", 'entrada') = 'entrada' AND coalesce(eb.pid, e."productId") IS NOT NULL
      GROUP BY 1, 2, 3`),
    prisma.$queryRawUnsafe(`SELECT upper(trim(sku)) AS sku, count(*)::int AS n FROM "Product" WHERE coalesce(trim(sku), '') <> '' GROUP BY 1`),
  ]);
  const byCode = new Map(), byDesc = new Map();
  const add = (m, k, pid) => { if (!k) return; if (!m.has(k)) m.set(k, new Set()); m.get(k).add(pid); };
  for (const c of compras) { add(byCode, c.codigo, c.pid); add(byDesc, c.descricao, c.pid); }
  const skus = new Map(cards.map((c) => [c.sku, c.n]));
  const total = { grupos: grupos.length, itens: 0, pecas: 0, comEanValido: 0, porCodigoDaCompra: 0, porCodigoDaCompraUnico: 0, porDescricaoIgual: 0, porDescricaoIgualUnica: 0, porReferenciaDoCard: 0, porAlgumCaminhoUnico: 0, semCaminho: 0 };
  for (const g of grupos) {
    const q = num(g.pecas); total.itens += g.itens; total.pecas += q;
    if (/^[0-9]{8,14}$/.test(String(g.ean || ''))) total.comEanValido += q;
    const c = byCode.get(N(g.codigo)), d = byDesc.get(N(g.descricao)), k = skus.get(N(g.codigo));
    if (c) total.porCodigoDaCompra += q; if (c && c.size === 1) total.porCodigoDaCompraUnico += q;
    if (d) total.porDescricaoIgual += q; if (d && d.size === 1) total.porDescricaoIgualUnica += q;
    if (k) total.porReferenciaDoCard += q;
    g.caminho = c && c.size === 1 ? 'codigo da compra' : d && d.size === 1 ? 'descricao igual' : k === 1 ? 'referencia do card' : null;
    if (g.caminho) total.porAlgumCaminhoUnico += q; else total.semCaminho += q;
  }
  grupos.sort((x, y) => num(y.pecas) - num(x.pecas));
  return { total, amostra: grupos.slice(0, 40), amostraSemCaminho: grupos.filter((g) => !g.caminho).slice(0, 40) };
}

// Peças bipadas que estão na loja com a nota de compra só no CNPJ da matriz: o que falta transferir por nota.
// Só leitura. Valor da peça = custo médio das notas de compra; ICMS = o destacado nessas notas, por peça.
async function pendingTransfers(prisma) {
  const [stores, issuers, data] = await Promise.all([
    prisma.store.findMany({ where: { active: true }, select: { id: true, code: true, name: true, fiscalIssuerId: true }, orderBy: { code: 'asc' } }),
    prisma.fiscalIssuer.findMany({ select: { id: true, cnpj: true } }),
    coverageData(prisma, 'bipado'),
  ]);
  const cnpjOf = new Map(issuers.map((i) => [i.id, String(i.cnpj || '').replace(/D/g, '')]));
  const cnpjByStore = new Map(); const codeByCnpj = new Map();
  for (const st of stores) { const c = cnpjOf.get(st.fiscalIssuerId); if (c) { cnpjByStore.set(st.id, c); if (!codeByCnpj.has(c)) codeByCnpj.set(c, st.code); } }
  const need = [];
  for (const row of coverageRows(data, stores, cnpjByStore).rows) {
    const p = splitCoverage(row);
    if (p.semNotaNestaLoja <= 0 || !row.comprador || row.comprador === row.cnpj) continue;
    need.push({ store: row.store, cnpj: row.cnpj, pid: row.pid, falta: p.semNotaNestaLoja, de: row.comprador,
      ncm: row.grupoNcm || null, custo: num(row.grupoQ) > 0 ? num(row.grupoValor) / num(row.grupoQ) : 0, icms: p.unit.icms });
  }
  const sizes = need.length ? await prisma.$queryRawUnsafe(`
    SELECT x."storeId" AS store, ps."productId" AS pid, ps.id AS "sizeId", ps.size, ps.barcode, least(x.cnt, ss.stock)::float AS qty
    FROM ${BIPADO} x JOIN "StoreStock" ss ON ss."storeId" = x."storeId" AND ss."productSizeId" = x."productSizeId"
    JOIN "ProductSize" ps ON ps.id = x."productSizeId" WHERE ss.stock > 0 ORDER BY ps.size`) : [];
  const bySP = new Map();
  for (const z of sizes) { const k = z.store + '|' + z.pid; if (!bySP.has(k)) bySP.set(k, []); bySP.get(k).push(z); }
  const prods = need.length ? await prisma.product.findMany({ where: { id: { in: [...new Set(need.map((n) => n.pid))] } }, select: { id: true, name: true, brand: true, sku: true, ncm: true, origem: true } }) : [];
  const prod = new Map(prods.map((p) => [p.id, p]));
  const out = new Map();
  for (const n of need) {
    const st = stores.find((x) => x.id === n.store);
    const key = n.de + '>' + n.store;
    if (!out.has(key)) out.set(key, { de: codeByCnpj.get(n.de) || n.de, deCnpj: n.de, para: st.code, paraNome: st.name, pecas: 0, valor: 0, icms: 0, semCusto: 0, itens: [] });
    const g = out.get(key); const p = prod.get(n.pid) || {};
    let left = n.falta;
    for (const z of bySP.get(n.store + '|' + n.pid) || []) {
      if (left <= 0) break;
      // Tamanho que já foi em nota de regularização não entra de novo.
      const jaFoi = num(data.procSent[n.cnpj + '|' + z.barcode]); const usado = Math.min(jaFoi, num(z.qty));
      if (usado > 0) data.procSent[n.cnpj + '|' + z.barcode] = jaFoi - usado;
      const q = Math.min(left, num(z.qty) - usado); if (q <= 0) continue; left -= q;
      g.itens.push({ pid: n.pid, ncm: p.ncm || n.ncm || null, origem: p.origem != null ? p.origem : 0, produto: p.name || null, marca: p.brand || null, ref: p.sku || null, tamanho: z.size, codigo: z.barcode, qtd: q, custoUnit: r2(n.custo), icmsUnit: r2(n.icms), valor: r2(q * n.custo), icms: r2(q * n.icms) });
      g.pecas += q; g.valor += q * n.custo; g.icms += q * n.icms; if (!(n.custo > 0)) g.semCusto += q;
    }
  }
  const grupos = [...out.values()].map((g) => ({ ...g, valor: r2(g.valor), icms: r2(g.icms) })).sort((a, b) => (a.de + a.para).localeCompare(b.de + b.para));
  return { generatedAt: new Date().toISOString(), pecas: grupos.reduce((t, g) => t + g.pecas, 0), valor: r2(grupos.reduce((t, g) => t + g.valor, 0)), icms: r2(grupos.reduce((t, g) => t + g.icms, 0)), grupos };
}

// Corpo pronto para a emissão (POST /api/fiscal/emit-nfe55) de uma nota de transferência com o crédito de ICMS.
// Formato do Ajuste SINIEF 33/24: CST 90, base e alíquota zeradas, vICMS = crédito da compra das peças.
// Só entra peça com código de barras, NCM e custo; o resto volta em "fora" com o motivo. Não emite nada.
// Código de barras válido para a SEFAZ: 8, 12, 13 ou 14 dígitos com o dígito verificador certo.
function gtinOk(code) {
  const c = String(code || '');
  if (![8, 12, 13, 14].includes(c.length) || !/^[0-9]+$/.test(c)) return false;
  let sum = 0;
  for (let i = c.length - 2, w = 3; i >= 0; i--, w = 4 - w) sum += Number(c[i]) * w;
  return (10 - (sum % 10)) % 10 === Number(c[c.length - 1]);
}
async function transferPayload(prisma, { de, para, max } = {}) {
  const d = await pendingTransfers(prisma);
  const g = d.grupos.find((x) => x.de === de && x.para === para);
  if (!g) return { error: 'Não há transferência pendente de ' + de + ' para ' + para + '.' };
  const stores = await prisma.store.findMany({ where: { code: { in: [de, para] } }, select: { code: true, fiscalIssuerId: true } });
  const iss = async (code) => { const st = stores.find((x) => x.code === code); return st && st.fiscalIssuerId ? prisma.fiscalIssuer.findUnique({ where: { id: st.fiscalIssuerId } }) : null; };
  const [from, to] = [await iss(de), await iss(para)];
  if (!from || !to) return { error: 'Loja sem CNPJ emissor vinculado.' };
  if (!to.ie) return { error: 'Destinatário sem inscrição estadual no cadastro.' };
  const fora = [], items = [];
  const lim = Math.min(Number(max) > 0 ? Number(max) : 900, 900);
  for (const it of g.itens) {
    const motivo = !/^[0-9]{8,14}$/.test(String(it.codigo || '')) ? 'sem código de barras' : !gtinOk(it.codigo) ? 'código de barras inválido' : !/^[0-9]{8}$/.test(String(it.ncm || '').replace(/D/g, '')) ? 'sem NCM' : !(it.custoUnit > 0) ? 'sem custo' : !it.produto ? 'sem nome' : null;
    if (motivo) { fora.push({ produto: it.produto, tamanho: it.tamanho, codigo: it.codigo, qtd: it.qtd, motivo }); continue; }
    if (items.length >= lim) continue;
    items.push({ sku: String(it.pid), ean: String(it.codigo), name: String(it.produto + ' ' + (it.tamanho || '')).trim(), ncm: String(it.ncm).replace(/D/g, ''), origem: it.origem || 0,
      cfop: '5152', qty: it.qtd, unitPrice: it.custoUnit, cstIcms: '90', vIcmsCredito: r2(it.qtd * it.icmsUnit), cstPisCofins: '49' });
  }
  const body = { issuerId: from.id, natOp: 'Transferencia de Mercadoria - Estabelecimentos mesmo titular', items,
    customer: { cpfCnpj: to.cnpj, name: to.companyName, ie: to.ie, indIEDest: '1', indFinal: 0, indPres: 0,
      addr: { xLgr: to.street, nro: to.number || 'S/N', xCpl: to.complement, xBairro: to.neighborhood, cMun: to.cityCode, xMun: to.city, UF: to.state || 'PB', CEP: to.zip, fone: to.phone } },
    payment: { tPag: '90', valor: 0, modFrete: 9, infAdFisco: 'Transferencia de mercadoria entre estabelecimentos do mesmo titular com transferencia de credito de ICMS das operacoes anteriores, nos termos do Convenio ICMS 109/24. Mercadoria ja se encontra no estabelecimento destinatario.' } };
  return { de, para, linhas: items.length, pecas: items.reduce((t, i) => t + i.qty, 0), valor: r2(items.reduce((t, i) => t + i.qty * i.unitPrice, 0)), icms: r2(items.reduce((t, i) => t + i.vIcmsCredito, 0)),
    restam: g.itens.length - fora.length - items.length, fora, body };
}

let cache = { at: 0, key: '', value: null };
async function report(prisma, opts = {}) {
  const key = String(opts.quarter || '') + '|' + (opts.base === 'tudo' ? 'tudo' : 'bipado');
  if (!opts.fresh && cache.value && cache.key === key && Date.now() - cache.at < 10 * 60000) return cache.value;
  const value = await build(prisma, opts);
  cache = { at: Date.now(), key, value };
  return value;
}

module.exports = { report, storeItems, pendingTransfers, transferPayload, gtinOk, unlinkedTransfers, splitCoverage, coverageRows, periodBounds, currentQuarter };
