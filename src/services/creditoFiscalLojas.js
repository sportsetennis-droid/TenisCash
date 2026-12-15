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

// Estoque que está hoje em cada loja contra o saldo de notas do CNPJ da loja, código a código.
async function coverage(prisma) {
  return prisma.$queryRawUnsafe(`
    WITH st AS (
      SELECT ss."storeId" AS store, ps.barcode AS ean, sum(ss.stock)::float AS qty
      FROM "StoreStock" ss JOIN "ProductSize" ps ON ps.id = ss."productSizeId"
      WHERE ss.stock > 0 AND ${EAN_OK('ps.barcode')}
      GROUP BY 1, 2),
    lojas AS (
      SELECT s.id AS store, ${DIG('fi.cnpj')} AS cnpj
      FROM "Store" s JOIN "FiscalIssuer" fi ON fi.id = s."fiscalIssuerId"),
    ent AS (
      SELECT ${DIG('d."recipientCnpj"')} AS cnpj, i.ean,
        sum(i.quantity) FILTER (WHERE coalesce(d."docType", 'entrada') = 'entrada')::float AS compra,
        sum(i.quantity) FILTER (WHERE d."docType" = 'transferencia')::float AS recebida
      FROM "XmlFiscalItem" i JOIN "XmlFiscalDocument" d ON d.id = i."fiscalDocumentId"
      WHERE ${DIG('d."recipientCnpj"')} LIKE $1 AND ${EAN_OK('i.ean')} AND coalesce(d."docType", 'entrada') IN ('entrada', 'transferencia')
      GROUP BY 1, 2),
    sai AS (
      SELECT ${DIG('d."issuerCnpj"')} AS cnpj, i.ean, sum(i.quantity)::float AS enviada
      FROM "XmlFiscalItem" i JOIN "XmlFiscalDocument" d ON d.id = i."fiscalDocumentId"
      WHERE ${DIG('d."issuerCnpj"')} LIKE $1 AND d."docType" = 'transferencia' AND ${EAN_OK('i.ean')}
      GROUP BY 1, 2),
    vend AS (
      SELECT sa."storeId" AS store, ps.barcode AS ean, sum(si.quantity)::float AS vendida
      FROM "SaleItem" si JOIN "Sale" sa ON sa.id = si."saleId" JOIN "ProductSize" ps ON ps.id = si."productSizeId"
      WHERE sa.status = 'completed' AND ${EAN_OK('ps.barcode')}
      GROUP BY 1, 2),
    grupo AS (
      SELECT i.ean,
        sum(i.quantity)::float AS q,
        sum(coalesce(i."icmsValue", 0))::float AS icms,
        sum(coalesce(i."pisValue", 0))::float AS pis,
        sum(coalesce(i."cofinsValue", 0))::float AS cofins,
        sum(i."totalValue")::float AS valor,
        (array_agg(${DIG('d."recipientCnpj"')} ORDER BY i.quantity DESC))[1] AS comprador
      FROM "XmlFiscalItem" i JOIN "XmlFiscalDocument" d ON d.id = i."fiscalDocumentId"
      WHERE coalesce(d."docType", 'entrada') = 'entrada' AND ${EAN_OK('i.ean')} AND i.quantity > 0
      GROUP BY 1)
    SELECT st.store, lojas.cnpj, st.ean, st.qty,
      coalesce(ent.compra, 0) AS compra, coalesce(ent.recebida, 0) AS recebida,
      coalesce(sai.enviada, 0) AS enviada, coalesce(vend.vendida, 0) AS vendida,
      grupo.q AS "grupoQ", grupo.icms AS "grupoIcms", grupo.pis AS "grupoPis", grupo.cofins AS "grupoCofins",
      grupo.valor AS "grupoValor", grupo.comprador
    FROM st
    LEFT JOIN lojas ON lojas.store = st.store
    LEFT JOIN ent ON ent.cnpj = lojas.cnpj AND ent.ean = st.ean
    LEFT JOIN sai ON sai.cnpj = lojas.cnpj AND sai.ean = st.ean
    LEFT JOIN vend ON vend.store = st.store AND vend.ean = st.ean
    LEFT JOIN grupo ON grupo.ean = st.ean`, GROUP_ROOT + '%');
}

async function stockWithoutCode(prisma) {
  return prisma.$queryRawUnsafe(`
    SELECT ss."storeId" AS store, sum(ss.stock)::float AS qty
    FROM "StoreStock" ss JOIN "ProductSize" ps ON ps.id = ss."productSizeId"
    WHERE ss.stock > 0 AND NOT (${EAN_OK(`coalesce(ps.barcode, '')`)})
    GROUP BY 1`);
}

function emptyCoverage() {
  return {
    pecasEstoque: 0, comNota: 0, semNotaNestaLoja: 0, semNotaDeCompra: 0, semCodigo: 0,
    creditoEmEstoque: { icms: 0, pis: 0, cofins: 0 },
    creditoEmOutroCnpj: { icms: 0, pis: 0, cofins: 0 },
    notaEmOutroCnpj: {},
  };
}

// Regra do saldo: o que entrou por nota no CNPJ, menos o que saiu por transferência e por venda.
// O que a loja tem acima desse saldo está lá sem nota de entrada naquele CNPJ.
function splitCoverage(row) {
  const qty = num(row.qty);
  const saldo = Math.max(0, num(row.compra) + num(row.recebida) - num(row.enviada) - num(row.vendida));
  const comNota = row.cnpj ? Math.min(qty, saldo) : 0;
  const semNota = qty - comNota;
  const temCompra = num(row.grupoQ) > 0;
  const unit = (v) => (temCompra ? num(v) / num(row.grupoQ) : 0);
  return {
    qty, comNota,
    semNotaNestaLoja: temCompra ? semNota : 0,
    semNotaDeCompra: temCompra ? 0 : semNota,
    unit: { icms: unit(row.grupoIcms), pis: unit(row.grupoPis), cofins: unit(row.grupoCofins) },
  };
}

async function build(prisma, { quarter } = {}) {
  const q = periodBounds(quarter) ? quarter : currentQuarter();
  const bounds = periodBounds(q);
  const [stores, issuers, inAll, outAll, inQ, outQ, ownAll, ownQ, cov, noCode] = await Promise.all([
    prisma.store.findMany({ where: { active: true }, select: { id: true, code: true, name: true, fiscalIssuerId: true }, orderBy: { code: 'asc' } }),
    prisma.fiscalIssuer.findMany({ select: { id: true, cnpj: true, fantasyName: true, companyName: true } }),
    xmlMoves(prisma, 'recipient', null), xmlMoves(prisma, 'issuer', null),
    xmlMoves(prisma, 'recipient', bounds), xmlMoves(prisma, 'issuer', bounds),
    ownEmissions(prisma, null), ownEmissions(prisma, bounds),
    coverage(prisma), stockWithoutCode(prisma),
  ]);
  const digits = (s) => String(s || '').replace(/\D/g, '');
  const issuerById = new Map(issuers.map((i) => [i.id, { ...i, cnpj: digits(i.cnpj) }]));
  const storeCodeByCnpj = new Map();
  for (const s of stores) { const i = issuerById.get(s.fiscalIssuerId); if (i && !storeCodeByCnpj.has(i.cnpj)) storeCodeByCnpj.set(i.cnpj, s.code); }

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
    for (const row of cov.filter((r) => r.store === s.id)) {
      const p = splitCoverage(row);
      c.pecasEstoque += p.qty; c.comNota += p.comNota; c.semNotaNestaLoja += p.semNotaNestaLoja; c.semNotaDeCompra += p.semNotaDeCompra;
      for (const k of ['icms', 'pis', 'cofins']) {
        c.creditoEmEstoque[k] += p.comNota * p.unit[k];
        c.creditoEmOutroCnpj[k] += p.semNotaNestaLoja * p.unit[k];
      }
      if (p.semNotaNestaLoja > 0) {
        const from = storeCodeByCnpj.get(row.comprador) || row.comprador || 'outro';
        c.notaEmOutroCnpj[from] = (c.notaEmOutroCnpj[from] || 0) + p.semNotaNestaLoja;
      }
    }
    c.semCodigo = num((noCode.find((r) => r.store === s.id) || {}).qty);
    c.pecasEstoque += c.semCodigo;
    for (const k of ['icms', 'pis', 'cofins']) { c.creditoEmEstoque[k] = r2(c.creditoEmEstoque[k]); c.creditoEmOutroCnpj[k] = r2(c.creditoEmOutroCnpj[k]); }
    return {
      storeId: s.id, code: s.code, name: s.name, cnpj,
      semCnpj: !cnpj,
      acumulado: cnpj ? periodo(inAll, outAll, ownAll, cnpj, issuer.id) : null,
      trimestre: cnpj ? periodo(inQ, outQ, ownQ, cnpj, issuer.id) : null,
      estoque: c,
    };
  });

  const sum = (get) => r2(lojas.reduce((t, l) => t + num(get(l)), 0));
  const geral = {
    trimestre: {
      credito: { icms: sum((l) => l.trimestre?.credito.icms), pis: sum((l) => l.trimestre?.credito.pis), cofins: sum((l) => l.trimestre?.credito.cofins) },
      debito: { icms: sum((l) => l.trimestre?.debito.icms), pis: sum((l) => l.trimestre?.debito.pis), cofins: sum((l) => l.trimestre?.debito.cofins) },
      compras: { notas: sum((l) => l.trimestre?.compras.notas), valor: sum((l) => l.trimestre?.compras.valor) },
      cupons: { notas: sum((l) => l.trimestre?.emitidas.cupons.notas), valor: sum((l) => l.trimestre?.emitidas.cupons.valor) },
    },
    acumulado: {
      compras: { notas: sum((l) => l.acumulado?.compras.notas), valor: sum((l) => l.acumulado?.compras.valor) },
      transferRecebidas: sum((l) => l.acumulado?.transferRecebidas.notas),
      transferEmitidas: sum((l) => l.acumulado?.transferEmitidas.notas),
    },
    estoque: {
      pecasEstoque: sum((l) => l.estoque.pecasEstoque), comNota: sum((l) => l.estoque.comNota),
      semNotaNestaLoja: sum((l) => l.estoque.semNotaNestaLoja), semNotaDeCompra: sum((l) => l.estoque.semNotaDeCompra), semCodigo: sum((l) => l.estoque.semCodigo),
      creditoEmEstoque: { icms: sum((l) => l.estoque.creditoEmEstoque.icms), pis: sum((l) => l.estoque.creditoEmEstoque.pis), cofins: sum((l) => l.estoque.creditoEmEstoque.cofins) },
      creditoEmOutroCnpj: { icms: sum((l) => l.estoque.creditoEmOutroCnpj.icms), pis: sum((l) => l.estoque.creditoEmOutroCnpj.pis), cofins: sum((l) => l.estoque.creditoEmOutroCnpj.cofins) },
    },
  };
  for (const k of ['icms', 'pis', 'cofins']) geral.trimestre[`saldo_${k}`] = r2(geral.trimestre.credito[k] - geral.trimestre.debito[k]);
  return { quarter: q, generatedAt: new Date().toISOString(), geral, lojas };
}

// Lista, de uma loja, os códigos que estão no estoque acima do saldo de notas do CNPJ dela.
async function storeItems(prisma, storeId, { limit = 300 } = {}) {
  const rows = (await coverage(prisma)).filter((r) => r.store === storeId);
  const eans = [];
  const items = [];
  for (const row of rows) {
    const p = splitCoverage(row);
    const falta = p.semNotaNestaLoja + p.semNotaDeCompra;
    if (falta <= 0) continue;
    eans.push(row.ean);
    items.push({ ean: row.ean, estoque: p.qty, comNota: p.comNota, semNota: falta,
      motivo: p.semNotaDeCompra > 0 ? 'sem nota de compra' : 'nota em outro CNPJ', compradoPor: row.comprador || null,
      compra: num(row.compra), recebida: num(row.recebida), enviada: num(row.enviada), vendida: num(row.vendida),
      credito: r2(falta * (p.unit.icms + p.unit.pis + p.unit.cofins)) });
  }
  const sizes = eans.length ? await prisma.productSize.findMany({ where: { barcode: { in: eans } }, select: { barcode: true, size: true, product: { select: { name: true, brand: true, sku: true } } } }) : [];
  const byEan = new Map(sizes.map((s) => [s.barcode, s]));
  for (const it of items) { const s = byEan.get(it.ean); it.produto = s ? s.product.name : null; it.marca = s ? s.product.brand : null; it.ref = s ? s.product.sku : null; it.tamanho = s ? s.size : null; }
  items.sort((a, b) => b.semNota - a.semNota || b.credito - a.credito);
  return { total: items.length, items: items.slice(0, limit) };
}

let cache = { at: 0, key: '', value: null };
async function report(prisma, opts = {}) {
  const key = String(opts.quarter || '');
  if (!opts.fresh && cache.value && cache.key === key && Date.now() - cache.at < 10 * 60000) return cache.value;
  const value = await build(prisma, opts);
  cache = { at: Date.now(), key, value };
  return value;
}

module.exports = { report, storeItems, splitCoverage, periodBounds, currentQuarter };
