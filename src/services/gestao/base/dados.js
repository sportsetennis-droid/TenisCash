// Gestão (seção 16) — dados que o TenisCash já tem (regra 7: puxar sozinho).
// Datas sempre no fuso de Fortaleza. Venda = Sale com status 'completed'.
'use strict';

const TZ = 'America/Fortaleza';
const DIA = (col) => `((${col} AT TIME ZONE 'UTC') AT TIME ZONE '${TZ}')::date`;
const iso = (v) => (v == null ? null : (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10)));
const num = (v) => (v == null ? null : Number(v));

// hoje em Fortaleza (UTC−3 fixo)
function hojeFortaleza(now = new Date()) { return new Date(now.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10); }
function somaDias(d, n) { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
function diasEntre(a, b) { return Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 86400000); }
function somaAnos(d, n) { const x = new Date(d + 'T12:00:00Z'); x.setUTCFullYear(x.getUTCFullYear() + n); return x.toISOString().slice(0, 10); }
function mesesEntre(a, b) { // meses completos entre a e b
  const A = new Date(a + 'T12:00:00Z'); const B = new Date(b + 'T12:00:00Z');
  let m = (B.getUTCFullYear() - A.getUTCFullYear()) * 12 + (B.getUTCMonth() - A.getUTCMonth());
  if (B.getUTCDate() < A.getUTCDate()) m -= 1;
  return m;
}

async function loja(db, lojaId) {
  const l = await db.store.findUnique({ where: { id: String(lojaId) }, select: { id: true, code: true, name: true } });
  if (!l) { const e = new Error('loja não encontrada'); e.status = 404; throw e; }
  return l;
}

// data de abertura: Store.dataAbertura (seção 16); se vazia, a da conferência da seção 15
async function dataAbertura(db, lojaId) {
  const r = await db.$queryRawUnsafe(
    `SELECT s."dataAbertura" a, c."dataAbertura" b FROM "Store" s LEFT JOIN "PontoConferencia" c ON c."lojaId" = s.id WHERE s.id = $1`, lojaId).catch(() => []);
  return r[0] ? iso(r[0].a || r[0].b) : null;
}

// resumo de vendas num intervalo [de, ate] (datas inclusivas)
async function vendas(db, lojaId, de, ate) {
  const r = await db.$queryRawUnsafe(
    `SELECT COUNT(*)::int n, SUM(s."totalAmount") valor, SUM(s."discount") desconto,
       (SELECT SUM(i.quantity) FROM "SaleItem" i JOIN "Sale" s2 ON s2.id = i."saleId"
         WHERE s2."status" = 'completed' AND s2."storeId" = $1 AND ${DIA('s2."createdAt"')} BETWEEN $2::date AND $3::date)::int itens
     FROM "Sale" s WHERE s."status" = 'completed' AND s."storeId" = $1 AND ${DIA('s."createdAt"')} BETWEEN $2::date AND $3::date`,
    lojaId, de, ate);
  const x = r[0] || {};
  const n = Number(x.n) || 0;
  // sem venda registrada no intervalo: falta dado (null), nunca zero
  if (!n) return { vendas: null, valor: null, desconto: null, itens: null };
  return { vendas: n, valor: Math.round(Number(x.valor) * 100) / 100, desconto: Number(x.desconto) || 0, itens: Number(x.itens) || 0 };
}

// vendas por dia (para semanas, datas comerciais, trimestre)
async function vendasPorDia(db, lojaId, de, ate) {
  const rows = await db.$queryRawUnsafe(
    `SELECT ${DIA('"createdAt"')} dia, COUNT(*)::int n, SUM("totalAmount") valor FROM "Sale"
     WHERE "status" = 'completed' AND "storeId" = $1 AND ${DIA('"createdAt"')} BETWEEN $2::date AND $3::date GROUP BY 1 ORDER BY 1`,
    lojaId, de, ate);
  return rows.map((r) => ({ dia: iso(r.dia), vendas: Number(r.n), valor: Number(r.valor) }));
}

// cada venda com cliente identificado: chave do cliente = conta TenisCash ou cliente do vendedor
async function comprasClientes(db, lojaId, ate) {
  const rows = await db.$queryRawUnsafe(
    `SELECT COALESCE(s."customerUserId", 'c:' || s."clientId") cliente, ${DIA('s."createdAt"')} dia, s."totalAmount" valor
     FROM "Sale" s WHERE s."status" = 'completed' AND s."storeId" = $1 AND ${DIA('s."createdAt"')} <= $2::date
       AND (s."customerUserId" IS NOT NULL OR s."clientId" IS NOT NULL) ORDER BY 2`,
    lojaId, ate);
  return rows.map((r) => ({ cliente: r.cliente, dia: iso(r.dia), valor: Number(r.valor) }));
}

// vendas com os campos da seção 16 (origem, canal, motivo do desconto)
async function vendasDetalhe(db, lojaId, de, ate) {
  const rows = await db.$queryRawUnsafe(
    `SELECT s.id, ${DIA('s."createdAt"')} dia, s."totalAmount" valor, s."discount" desconto, s."sellerId" vendedor,
       s."origem", s."canal", s."motivoDesconto", s."referralCode"
     FROM "Sale" s WHERE s."status" = 'completed' AND s."storeId" = $1 AND ${DIA('s."createdAt"')} BETWEEN $2::date AND $3::date`,
    lojaId, de, ate);
  return rows.map((r) => ({ id: r.id, dia: iso(r.dia), valor: Number(r.valor), desconto: Number(r.desconto) || 0, vendedor: r.vendedor, origem: r.origem || null, canal: r.canal || null, motivoDesconto: r.motivoDesconto || null, referralCode: r.referralCode || null }));
}

// itens vendidos, com o produto (categoria, gênero, marca, número, custo)
async function itensVendidos(db, lojaId, de, ate) {
  const rows = await db.$queryRawUnsafe(
    `SELECT i."saleId", ${DIA('s."createdAt"')} dia, i."productId", COALESCE(p.brand, i.brand) marca, COALESCE(p.category, i.category) categoria,
       p.subcategory genero, COALESCE(ps.size, i.size) numero, i.quantity qtd, i."totalPrice" valor, i."unitCost" custo, s."discount" desconto,
       p.name produto, p.price preco
     FROM "SaleItem" i JOIN "Sale" s ON s.id = i."saleId" LEFT JOIN "Product" p ON p.id = i."productId" LEFT JOIN "ProductSize" ps ON ps.id = i."productSizeId"
     WHERE s."status" = 'completed' AND s."storeId" = $1 AND ${DIA('s."createdAt"')} BETWEEN $2::date AND $3::date`,
    lojaId, de, ate);
  return rows.map((r) => ({
    saleId: r.saleId, dia: iso(r.dia), productId: r.productId, produto: r.produto, marca: r.marca, categoria: r.categoria, genero: r.genero,
    numero: r.numero, qtd: Number(r.qtd) || 0, valor: Number(r.valor), custo: num(r.custo), desconto: Number(r.desconto) || 0, preco: num(r.preco),
  }));
}

// estoque da loja (StoreStock > 0) com o produto
async function estoque(db, lojaId) {
  const rows = await db.$queryRawUnsafe(
    `SELECT p.id "productId", p.name produto, p.brand marca, p.category categoria, p.subcategory genero, p.active ativo,
       p."costPrice" custo, p.price preco, ps.size numero, ss.stock qtd
     FROM "StoreStock" ss JOIN "ProductSize" ps ON ps.id = ss."productSizeId" JOIN "Product" p ON p.id = ps."productId"
     WHERE ss."storeId" = $1 AND ss.stock > 0`, lojaId);
  return rows.map((r) => ({ productId: r.productId, produto: r.produto, marca: r.marca, categoria: r.categoria, genero: r.genero, ativo: r.ativo !== false, custo: num(r.custo), preco: num(r.preco), numero: r.numero, qtd: Number(r.qtd) }));
}

// contagem de pessoas: sempre a da seção 15 (regra 8)
async function contagens(db, lojaId) {
  const rows = await db.$queryRawUnsafe(`SELECT "data", "horaInicio", "horaFim", "passantes", "entradas" FROM "PontoContagem" WHERE "lojaId" = $1`, lojaId).catch(() => []);
  return rows.map((r) => ({ data: iso(r.data), horaInicio: r.horaInicio, horaFim: r.horaFim, passantes: num(r.passantes), entradas: num(r.entradas) }));
}

// vendedores que atuam na loja
async function vendedores(db, lojaId) {
  const rows = await db.$queryRawUnsafe(
    `SELECT id, name FROM "User" WHERE role = 'seller' AND active = true AND ("storeId" = $1 OR $1 = ANY("storeIds")) ORDER BY name`, lojaId).catch(() => []);
  return rows.map((r) => ({ id: r.id, nome: r.name }));
}

module.exports = {
  TZ, DIA, iso, hojeFortaleza, somaDias, somaAnos, diasEntre, mesesEntre,
  loja, dataAbertura, vendas, vendasPorDia, comprasClientes, vendasDetalhe, itensVendidos, estoque, contagens, vendedores,
};
