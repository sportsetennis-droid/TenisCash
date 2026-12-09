'use strict';
// =====================================================================
// Pedido de compra pelo catálogo do fornecedor (dono 08/12/2026):
// "só clicar e escolher o que eu quero, ver os preços e quanto está dando em tempo real".
// O conteúdo do catálogo e os custos ficam SÓ no banco (o repositório é público).
// Nada aqui mexe em produto, preço, estoque ou comprado: é um rascunho de pedido.
// =====================================================================
const crypto = require('crypto');
const calc = require('../../public/pedido-calc');
const { expandColorName } = require('./colorName');

const erro = (status, msg) => Object.assign(new Error(msg), { status });
const txt = (v, max = 200) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const dinheiro = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 && n < 100000 ? calc.r2(n) : null; };
const novoId = () => crypto.randomBytes(12).toString('hex');

// Siglas da Penalty conferidas na foto do próprio catálogo. A sigla original sempre aparece junto.
const SIGLAS = { PENALTY: { MR: 'Marinho', RY: 'Royal', DR: 'Dourado', PR: 'Prata', TQ: 'Turquesa', PK: 'Pink', 'AM FL': 'Amarelo Fluorescente', 'LJ FL': 'Laranja Fluorescente', 'VD FL': 'Verde Fluorescente', 'RS FL': 'Rosa Fluorescente' } };
function corPorExtenso(sigla, marca) {
  const mapa = SIGLAS[String(marca || '').toUpperCase()] || {};
  const partes = String(sigla || '').split('-').map((s) => s.trim()).filter(Boolean).map((p) => {
    if (mapa[p.toUpperCase()]) return mapa[p.toUpperCase()];
    const r = expandColorName(p, { brand: marca });
    return r.certain && p.length <= 3 ? r.value : (p.length > 3 ? p : null);
  });
  return partes.length && partes.every(Boolean) ? partes.filter((p, i) => !i || p !== partes[i - 1]).join('/') : null; // sigla sem prova não vira nome
}

// "26-44" em calçado = cada número; "39-44" em meia = um tamanho só; "P-M-G" = lista.
function tamanhos(grade, categoria) {
  const g = txt(grade, 80).toUpperCase();
  if (!g) return ['Único'];
  if (/^[ÚU]NICO$/.test(g)) return ['Único'];
  const faixa = g.match(/^(\d{2})\s*-\s*(\d{2})$/);
  if (faixa) {
    const [a, b] = [Number(faixa[1]), Number(faixa[2])];
    if (/cal[çc]ado/i.test(categoria) && b > a && b - a <= 30) return Array.from({ length: b - a + 1 }, (_, i) => String(a + i));
    return [g.replace(/\s/g, '')];
  }
  const lista = g.split('-').map((s) => s.trim()).filter(Boolean).map((s) => (/^0\d$/.test(s) ? String(Number(s)) : s));
  return [...new Set(lista)];
}

async function importar(prisma, body, userId) {
  const marca = txt(body.marca, 60).toUpperCase();
  const categoria = txt(body.categoria, 60);
  const itens = Array.isArray(body.itens) ? body.itens : [];
  const raiz = String(body.cnpjRaiz || '').replace(/\D/g, '');
  if (!marca || !categoria || !itens.length) throw erro(400, 'Catálogo sem marca, categoria ou produtos.');
  if (itens.length > 400) throw erro(400, 'Envie no máximo 400 produtos por vez.');
  if (raiz && raiz.length !== 8) throw erro(400, 'Raiz do CNPJ do fornecedor precisa de 8 números.');
  const id = marca.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!id) throw erro(400, 'Marca inválida.');
  const vistos = new Set(); const linhas = []; const fotos = [];
  for (const [ordem, i] of itens.entries()) {
    const codigo = txt(i.codigo, 30);
    if (!/^[A-Za-z0-9.]{3,30}$/.test(codigo) || vistos.has(codigo)) throw erro(400, `Código inválido ou repetido: ${codigo || '(vazio)'}`);
    vistos.add(codigo);
    const pdv = dinheiro(i.pdv); const pvl = dinheiro(i.pvl);
    if (!txt(i.nome) || (!pdv && !pvl)) throw erro(400, `Produto ${codigo} sem nome ou preço.`);
    const cores = [];
    for (const c of Array.isArray(i.cores) ? i.cores.slice(0, 60) : []) {
      const cod = txt(c.codigo, 20);
      if (!/^[A-Za-z0-9]{1,20}$/.test(cod) || cores.some((x) => x.codigo === cod)) throw erro(400, `Cor inválida ou repetida no produto ${codigo}.`);
      let foto = null;
      if (c.img) {
        const data = Buffer.from(String(c.img), 'base64');
        if (data.length > 400000 || data[0] !== 0xff || data[1] !== 0xd8) throw erro(400, `Foto inválida no produto ${codigo}.`);
        foto = novoId(); fotos.push({ id: foto, catalogId: id, category: categoria, data });
      }
      cores.push({ codigo: cod, sigla: txt(c.sigla, 60), foto });
    }
    if (!cores.length) throw erro(400, `Produto ${codigo} sem cor.`);
    const ficha = {};
    for (const [k, v] of Object.entries(i.ficha || {}).slice(0, 25)) if (txt(k, 60) && txt(v)) ficha[txt(k, 60)] = txt(v);
    linhas.push({
      id: novoId(), catalogId: id, code: codigo, name: txt(i.nome), category: categoria, section: txt(i.secao, 80) || null,
      pdv, pvl, sizes: tamanhos(i.grade, categoria), colors: cores, specs: ficha, launch: !!i.lancamento, sort: ordem,
    });
  }
  await prisma.$transaction(async (tx) => {
    const base = { brand: marca, cnpjRoot: raiz || null, refLength: Number(body.refTamanho) || 6, colorLength: Number(body.corTamanho) || 4 };
    await tx.supplierCatalog.upsert({ where: { id }, update: base, create: { id, ...base, createdByUserId: userId || null } });
    const outra = await tx.supplierCatalogItem.findFirst({ where: { catalogId: id, code: { in: [...vistos] }, NOT: { category: categoria } } });
    if (outra) throw erro(409, `O código ${outra.code} já está na categoria ${outra.category}.`);
    // troca só a categoria enviada: catálogo novo do fornecedor substitui o antigo dela
    await tx.supplierCatalogImage.deleteMany({ where: { catalogId: id, category: categoria } });
    await tx.supplierCatalogItem.deleteMany({ where: { catalogId: id, category: categoria } });
    await tx.supplierCatalogItem.createMany({ data: linhas });
    for (let k = 0; k < fotos.length; k += 60) await tx.supplierCatalogImage.createMany({ data: fotos.slice(k, k + 60) });
  }, { timeout: 60000, maxWait: 10000 });
  return { catalogo: id, categoria, produtos: linhas.length, fotos: fotos.length };
}

// Última compra, estoque localizado e venda de 12 meses, tudo pelo código da NF-e (cProd = ref + cor + tamanho).
async function historico(prisma, cat) {
  if (!cat.cnpjRoot) return { notas: {}, cores: {} };
  const ref = cat.refLength; const cor = cat.colorLength;
  const notas = await prisma.$queryRaw`
    SELECT DISTINCT ON (1) LEFT(i."supplierCode", ${ref}::int) AS cod, d."issueDate" AS data,
           (i."unitValue" + (COALESCE(i."ipiValue",0) + COALESCE(i."icmsStValue",0)) / NULLIF(i."quantity",0))::float8 AS custo
      FROM "XmlFiscalItem" i JOIN "XmlFiscalDocument" d ON d."id" = i."fiscalDocumentId"
     WHERE d."docType" = 'entrada' AND LEFT(regexp_replace(COALESCE(d."issuerCnpj",''), '[^0-9]', '', 'g'), 8) = ${cat.cnpjRoot}
       AND i."unitValue" > 0 AND i."quantity" > 0 AND LENGTH(i."supplierCode") >= ${ref + cor}::int
     ORDER BY 1, d."issueDate" DESC NULLS LAST, i."unitValue" DESC`;
  const pecas = await prisma.$queryRaw`
    WITH eans AS (
      SELECT DISTINCT ON (i."ean") i."ean", LEFT(i."supplierCode", ${ref + cor}::int) AS chave
        FROM "XmlFiscalItem" i JOIN "XmlFiscalDocument" d ON d."id" = i."fiscalDocumentId"
       WHERE d."docType" = 'entrada' AND LEFT(regexp_replace(COALESCE(d."issuerCnpj",''), '[^0-9]', '', 'g'), 8) = ${cat.cnpjRoot}
         AND i."ean" ~ '^[0-9]{8,14}$' AND LENGTH(i."supplierCode") >= ${ref + cor}::int
       ORDER BY i."ean", d."issueDate" DESC NULLS LAST
    ), tam AS (SELECT DISTINCT ps."id", e.chave FROM eans e JOIN "ProductSize" ps ON ps."barcode" = e."ean"),
    est AS (SELECT t.chave, SUM(GREATEST(s."stock",0))::int AS n FROM tam t JOIN "StoreStock" s ON s."productSizeId" = t."id" GROUP BY 1),
    ven AS (SELECT t.chave, SUM(si."quantity")::int AS n FROM tam t JOIN "SaleItem" si ON si."productSizeId" = t."id" JOIN "Sale" v ON v."id" = si."saleId"
             WHERE v."status" = 'completed' AND v."createdAt" >= NOW() - INTERVAL '12 months' GROUP BY 1)
    SELECT k.chave, COALESCE(est.n,0)::int AS estoque, COALESCE(ven.n,0)::int AS vendidos
      FROM (SELECT DISTINCT chave FROM tam) k LEFT JOIN est USING (chave) LEFT JOIN ven USING (chave)`;
  return {
    notas: Object.fromEntries(notas.map((n) => [n.cod, { custo: calc.r2(n.custo), data: n.data }])),
    cores: Object.fromEntries(pecas.map((p) => [p.chave, { estoque: p.estoque, vendidos: p.vendidos }])),
  };
}

const mediana = (l) => { const a = [...l].sort((x, y) => x - y); const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
// Percentual custo/PDV que as notas mostram em cada categoria (mediana). Categoria com menos de 5 notas usa a mediana geral.
function percentuais(itens) {
  const porCat = {}; const geral = [];
  for (const i of itens) {
    porCat[i.categoria] = porCat[i.categoria] || [];
    if (i.nota && i.pdv && i.nota.custo < i.pdv) { const p = i.nota.custo / i.pdv * 100; porCat[i.categoria].push(p); geral.push(p); }
  }
  const pct = {}; const base = {};
  for (const [c, l] of Object.entries(porCat)) {
    const usa = l.length >= 5 ? l : geral;
    pct[c] = usa.length ? Math.round(mediana(usa) * 10) / 10 : 50; // sem nota nenhuma: 50% = markup mínimo de 100%
    base[c] = l.length >= 5 ? l.length : 0;
  }
  return { pct, base, notas: geral.length };
}

async function catalogo(prisma, id) {
  const cat = await prisma.supplierCatalog.findUnique({ where: { id } });
  if (!cat) throw erro(404, 'Catálogo não encontrado.');
  const [linhas, h] = await Promise.all([
    prisma.supplierCatalogItem.findMany({ where: { catalogId: id }, orderBy: [{ category: 'asc' }, { sort: 'asc' }] }),
    historico(prisma, cat),
  ]);
  const itens = linhas.map((l) => {
    const cores = l.colors.map((c) => ({ ...c, nome: corPorExtenso(c.sigla, cat.brand), ...(h.cores[l.code + c.codigo] || { estoque: 0, vendidos: 0 }) }));
    const todas = Object.entries(h.cores).filter(([k]) => k.startsWith(l.code)).map(([, v]) => v);
    return {
      codigo: l.code, nome: l.name, categoria: l.category, secao: l.section, pdv: l.pdv, pvl: l.pvl, tamanhos: l.sizes, cores, ficha: l.specs,
      lancamento: l.launch, nota: h.notas[l.code] || null,
      estoque: todas.reduce((s, v) => s + v.estoque, 0), vendidos: todas.reduce((s, v) => s + v.vendidos, 0),
    };
  });
  return { id: cat.id, marca: cat.brand, atualizadoEm: cat.updatedAt, itens, ...percentuais(itens) };
}

function limparPedido(body, itens) {
  const porCod = new Map(itens.map((i) => [i.code, i]));
  const linhas = {};
  for (const [k, tams] of Object.entries(body.linhas || {})) {
    const [cod, cor, extra] = k.split('|');
    const it = porCod.get(cod);
    if (extra !== undefined || !it || !it.colors.some((c) => c.codigo === cor)) continue; // saiu do catálogo
    const ok = {};
    for (const [t, q] of Object.entries(tams || {})) {
      const n = Number(q);
      if (!Number.isInteger(n) || n < 0 || n > 9999) throw erro(400, `Quantidade inválida no produto ${cod}.`);
      if (n && it.sizes.includes(t)) ok[t] = n;
    }
    if (Object.keys(ok).length) linhas[k] = ok;
  }
  const precos = {};
  for (const [c, v] of Object.entries(body.precos || {})) if (porCod.has(c) && dinheiro(v)) precos[c] = dinheiro(v);
  const cats = new Set(itens.map((i) => i.category)); const pct = {};
  for (const [c, v] of Object.entries(body.pct || {})) if (cats.has(c) && Number(v) >= 1 && Number(v) <= 100) pct[c] = Math.round(Number(v) * 10) / 10;
  const d = Number(body.desconto) || 0;
  if (d < 0 || d > 90) throw erro(400, 'Desconto precisa ficar entre 0 e 90%.');
  return { linhas, precos, pct, desconto: Math.round(d * 100) / 100 };
}
const ver = (p) => ({ id: p.id, catalogo: p.catalogId, nome: p.name, observacao: p.note || '', versao: p.version, atualizadoEm: p.updatedAt, ...p.data });

async function pedidos(prisma, catalogId) {
  const l = await prisma.supplierOrderDraft.findMany({ where: { catalogId, archivedAt: null }, orderBy: { updatedAt: 'desc' }, take: 100 });
  return l.map(ver);
}
async function criar(prisma, catalogId, body, userId) {
  if (!await prisma.supplierCatalog.findUnique({ where: { id: catalogId }, select: { id: true } })) throw erro(404, 'Catálogo não encontrado.');
  const hoje = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza' });
  return ver(await prisma.supplierOrderDraft.create({ data: {
    id: novoId(), catalogId, name: txt(body.nome, 80) || `Pedido ${hoje}`, data: { linhas: {}, precos: {}, pct: {}, desconto: 0 }, createdByUserId: userId || null } }));
}
async function salvar(prisma, id, body) {
  const p = await prisma.supplierOrderDraft.findFirst({ where: { id, archivedAt: null } });
  if (!p) throw erro(404, 'Pedido não encontrado.');
  const itens = await prisma.supplierCatalogItem.findMany({ where: { catalogId: p.catalogId }, select: { code: true, category: true, sizes: true, colors: true } });
  const data = limparPedido(body, itens);
  const r = await prisma.supplierOrderDraft.updateMany({
    where: { id, version: Number(body.versao), archivedAt: null },
    data: { data, name: txt(body.nome, 80) || p.name, note: txt(body.observacao, 500) || null, version: { increment: 1 }, updatedAt: new Date() } });
  if (!r.count) throw erro(409, 'Este pedido foi alterado em outro aparelho. Recarregue a tela para continuar.');
  return ver(await prisma.supplierOrderDraft.findUnique({ where: { id } }));
}
async function arquivar(prisma, id) {
  const r = await prisma.supplierOrderDraft.updateMany({ where: { id, archivedAt: null }, data: { archivedAt: new Date() } });
  if (!r.count) throw erro(404, 'Pedido não encontrado.');
  return { ok: true };
}
async function lista(prisma) {
  const c = await prisma.supplierCatalog.findMany({ orderBy: { brand: 'asc' } });
  return c.map((x) => ({ id: x.id, marca: x.brand, atualizadoEm: x.updatedAt }));
}

module.exports = { importar, catalogo, lista, pedidos, criar, salvar, arquivar, tamanhos, corPorExtenso, percentuais, limparPedido };
