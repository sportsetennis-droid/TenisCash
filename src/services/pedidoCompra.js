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
const { LOJAS } = require('../config/lojasContato');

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
    return r.certain ? r.value : (p.length > 3 ? p : null);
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
  const marca = txt(body.marca, 60);
  const categoria = txt(body.categoria, 60);
  const itens = Array.isArray(body.itens) ? body.itens : [];
  const raiz = String(body.cnpjRaiz || '').replace(/\D/g, '');
  if (!marca || !categoria || !itens.length) throw erro(400, 'Catálogo sem marca, categoria ou produtos.');
  if (itens.length > 400) throw erro(400, 'Envie no máximo 400 produtos por vez.');
  if (raiz && raiz.length !== 8) throw erro(400, 'Raiz do CNPJ do fornecedor precisa de 8 números.');
  const id = txt(body.id || marca, 60).toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!id) throw erro(400, 'Marca inválida.');
  const vistos = new Set(); const linhas = []; const fotos = [];
  for (const [ordem, i] of itens.entries()) {
    const codigo = txt(i.codigo, 30);
    if (!/^[A-Za-z0-9.]{3,30}$/.test(codigo) || vistos.has(codigo)) throw erro(400, `Código inválido ou repetido: ${codigo || '(vazio)'}`);
    vistos.add(codigo);
    const pdv = dinheiro(i.pdv); const pvl = dinheiro(i.pvl);
    if (!txt(i.nome) || (!pdv && !pvl && !i.semPreco)) throw erro(400, `Produto ${codigo} sem nome ou preço.`);
    const lista = Array.isArray(i.tamanhos) ? [...new Set(i.tamanhos.map((t) => txt(t, 20)).filter((t) => t && !t.includes('|')))] : tamanhos(i.grade, categoria);
    if (!lista.length || lista.length > 60) throw erro(400, `Produto ${codigo} sem tamanho.`);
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
      // fornecedor com um código por tamanho: refs = { tamanho: código }. A cor só oferece os tamanhos que têm código.
      const refs = {};
      for (const [t, r] of Object.entries(c.refs || {})) if (lista.includes(t) && txt(r, 30)) refs[t] = txt(r, 30);
      cores.push({ codigo: cod, sigla: txt(c.sigla, 60), foto, ...(Object.keys(refs).length ? { refs } : {}) });
    }
    if (!cores.length) throw erro(400, `Produto ${codigo} sem cor.`);
    const ficha = {};
    for (const [k, v] of Object.entries(i.ficha || {}).slice(0, 25)) if (txt(k, 60) && txt(v)) ficha[txt(k, 60)] = txt(v);
    linhas.push({
      id: novoId(), catalogId: id, code: codigo, name: txt(i.nome), category: categoria, section: txt(i.secao, 80) || null,
      pdv, pvl, sizes: lista, colors: cores, specs: ficha, eans: (Array.isArray(i.eans) ? i.eans : []).map((e) => String(e).replace(/\D/g, '')).filter((e) => /^\d{8,14}$/.test(e)).slice(0, 80), launch: !!i.lancamento, sort: ordem,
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

// Última compra, estoque localizado e venda de 12 meses (total e por loja).
// Liga o catálogo à NF-e de duas formas: pelo código de barras/código por tamanho que o catálogo traz,
// ou pelo formato do cProd da marca (ref + cor + tamanho).
const semZero = (e) => String(e || '').replace(/\D/g, '').replace(/^0+/, '');
const vazio = () => ({ estoque: 0, vendidos: 0, lojas: {} });
async function historico(prisma, cat, itens) {
  const notas = {}; const cores = {}; const donoEan = new Map(); const refs = [];
  for (const i of itens) {
    const unica = i.colors.length === 1 ? i.colors[0].codigo : '';
    for (const e of i.eans || []) donoEan.set(semZero(e), { cod: i.code, cor: unica });
    for (const c of i.colors) for (const r of Object.values(c.refs || {})) refs.push({ r: r.toUpperCase(), cod: i.code, cor: c.codigo });
  }
  const porCodigo = refs.length > 0;
  const nfe = cat.cnpjRoot ? await prisma.$queryRaw`
    SELECT i."supplierCode" AS cprod, i."ean" AS ean, d."issueDate" AS data,
           (i."unitValue" + (COALESCE(i."ipiValue",0) + COALESCE(i."icmsStValue",0)) / NULLIF(i."quantity",0))::float8 AS custo
      FROM "XmlFiscalItem" i JOIN "XmlFiscalDocument" d ON d."id" = i."fiscalDocumentId"
     WHERE d."docType" = 'entrada' AND LEFT(regexp_replace(COALESCE(d."issuerCnpj",''), '[^0-9]', '', 'g'), 8) = ${cat.cnpjRoot}
       AND i."unitValue" > 0 AND i."quantity" > 0
     ORDER BY d."issueDate" DESC NULLS LAST, i."unitValue" DESC` : [];
  const visto = new Set();
  for (const n of nfe) {
    const cprod = String(n.cprod || '').toUpperCase(); const ean = semZero(n.ean); let alvo;
    if (porCodigo) {
      const r = refs.find((x) => cprod.startsWith(x.r));
      alvo = r || donoEan.get(ean);
    } else if (cprod.length >= cat.refLength + cat.colorLength) {
      alvo = { cod: cprod.slice(0, cat.refLength), cor: cprod.slice(cat.refLength, cat.refLength + cat.colorLength) };
    }
    if (!alvo) continue;
    if (!notas[alvo.cod]) notas[alvo.cod] = { custo: calc.r2(n.custo), data: n.data };
    if (ean.length >= 7 && !visto.has(ean)) { visto.add(ean); donoEan.set(ean, { cod: alvo.cod, cor: alvo.cor }); }
  }
  const eans = [...donoEan.keys()].filter((e) => e.length >= 7);
  if (!eans.length) return { notas, cores };
  const pecas = await prisma.$queryRaw`
    WITH tam AS (SELECT ps."id", LTRIM(ps."barcode", '0') AS ean FROM "ProductSize" ps WHERE ps."barcode" ~ '^[0-9]{8,14}$' AND LTRIM(ps."barcode", '0') = ANY(${eans}::text[])),
    mov AS (
      SELECT t.ean, s."storeId" AS loja, GREATEST(s."stock",0) AS e, 0 AS v FROM tam t JOIN "StoreStock" s ON s."productSizeId" = t."id"
      UNION ALL
      SELECT t.ean, v."storeId", 0, si."quantity" FROM tam t JOIN "SaleItem" si ON si."productSizeId" = t."id" JOIN "Sale" v ON v."id" = si."saleId"
       WHERE v."status" = 'completed' AND v."createdAt" >= NOW() - INTERVAL '12 months')
    SELECT m.ean, st."code" AS loja, SUM(m.e)::int AS estoque, SUM(m.v)::int AS vendidos
      FROM mov m LEFT JOIN "Store" st ON st."id" = m.loja GROUP BY 1, 2`;
  const soma = (k, p) => {
    const o = cores[k] || (cores[k] = vazio());
    o.estoque += p.estoque; o.vendidos += p.vendidos;
    if (p.loja) { const l = o.lojas[p.loja] || (o.lojas[p.loja] = { estoque: 0, vendidos: 0 }); l.estoque += p.estoque; l.vendidos += p.vendidos; }
  };
  for (const p of pecas) { const d = donoEan.get(p.ean); soma(d.cod, p); if (d.cor) soma(`${d.cod}|${d.cor}`, p); }
  return { notas, cores };
}

// Lojas para onde a mercadoria pode ir, com o CNPJ que o representante usa para faturar.
async function lojas(prisma) {
  const l = await prisma.store.findMany({ where: { active: true, code: { startsWith: 'LOJA' } }, orderBy: { code: 'asc' }, select: { code: true, name: true, fiscalIssuer: { select: { cnpj: true } } } });
  return l.map((x) => {
    const c = LOJAS.find((y) => y.code === x.code);
    const cnpj = String((x.fiscalIssuer && x.fiscalIssuer.cnpj) || '').replace(/\D/g, '');
    return { codigo: x.code, nome: c ? c.nome : x.name, titulo: c ? c.titulo : x.name, cnpj: cnpj.length === 14 ? cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : null };
  });
}

async function catalogo(prisma, id, esc = null) {
  const cat = await prisma.supplierCatalog.findUnique({ where: { id } });
  if (!cat) throw erro(404, 'Catálogo não encontrado.');
  const linhas = await prisma.supplierCatalogItem.findMany({ where: { catalogId: id }, orderBy: [{ category: 'asc' }, { sort: 'asc' }] });
  const [h, todas] = await Promise.all([historico(prisma, cat, linhas), lojas(prisma)]);
  const ls = esc ? todas.filter((l) => esc.lojas.includes(l.codigo)) : todas;
  // vendedor: estoque e venda só da(s) loja(s) dele
  const daLoja = (o) => {
    if (!esc || !o) return o;
    const lj = {}; let estoque = 0; let vendidos = 0;
    for (const c of esc.lojas) if (o.lojas[c]) { lj[c] = o.lojas[c]; estoque += o.lojas[c].estoque; vendidos += o.lojas[c].vendidos; }
    return { estoque, vendidos, lojas: lj };
  };
  const itens = linhas.map((l) => {
    const cores = l.colors.map((c) => ({ ...c, nome: corPorExtenso(c.sigla, cat.brand), ...(daLoja(h.cores[`${l.code}|${c.codigo}`]) || vazio()) }));
    return {
      // dono 10/12/2026: "Proibido colocar custo" — a tela nunca recebe custo (nem lojista do catálogo, nem custo da nota)
      codigo: l.code, nome: l.name, categoria: l.category, secao: l.section, pdv: l.pdv, tamanhos: l.sizes, cores, ficha: l.specs,
      lancamento: l.launch, nota: h.notas[l.code] ? { data: h.notas[l.code].data } : null,
      ...(daLoja(h.cores[l.code]) || vazio()),
    };
  });
  return { id: cat.id, marca: cat.brand, atualizadoEm: cat.updatedAt, lojas: ls, admin: !esc, itens };
}

// Linha = "LOJA02|código|cor". Linha antiga, sem loja ("código|cor"), continua valendo até o dono dizer a loja.
function limparPedido(body, itens, codigosLoja, exigeLoja = false) {
  const porCod = new Map(itens.map((i) => [i.code, i]));
  const linhas = {};
  for (const [k, tams] of Object.entries(body.linhas || {})) {
    const partes = k.split('|');
    if (partes.length < 2 || partes.length > 3 || (exigeLoja && partes.length !== 3)) continue;
    if (partes.length === 3 && !codigosLoja.includes(partes[0])) throw erro(400, `Loja inválida: ${txt(partes[0], 20)}`);
    const [cod, cor] = partes.slice(-2);
    const it = porCod.get(cod); const c0 = it && it.colors.find((c) => c.codigo === cor);
    if (!c0) continue; // saiu do catálogo
    const pode = c0.refs ? Object.keys(c0.refs) : it.sizes;
    const ok = {};
    for (const [t, q] of Object.entries(tams || {})) {
      const n = Number(q);
      if (!Number.isInteger(n) || n < 0 || n > 9999) throw erro(400, `Quantidade inválida no produto ${cod}.`);
      if (n && pode.includes(t)) ok[t] = n;
    }
    if (Object.keys(ok).length) linhas[k] = ok;
  }
  const precos = {};
  for (const [c, v] of Object.entries(body.precos || {})) if (porCod.has(c) && dinheiro(v)) precos[c] = dinheiro(v);
  const d = Number(body.desconto) || 0;
  if (d < 0 || d > 90) throw erro(400, 'Desconto precisa ficar entre 0 e 90%.');
  return { linhas, precos, desconto: Math.round(d * 100) / 100 };
}
const ver = (p) => ({ id: p.id, catalogo: p.catalogId, nome: p.name, observacao: p.note || '', versao: p.version, atualizadoEm: p.updatedAt, ...p.data });

async function pedidos(prisma, catalogId, esc = null) {
  const l = await prisma.supplierOrderDraft.findMany({ where: { catalogId, archivedAt: null, ...(esc ? { createdByUserId: esc.userId } : {}) }, orderBy: { updatedAt: 'desc' }, take: 100 });
  return l.map(ver);
}
async function criar(prisma, catalogId, body, userId, esc = null) {
  if (!await prisma.supplierCatalog.findUnique({ where: { id: catalogId }, select: { id: true } })) throw erro(404, 'Catálogo não encontrado.');
  const hoje = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza' });
  return ver(await prisma.supplierOrderDraft.create({ data: {
    id: novoId(), catalogId, name: txt(body.nome, 80) || (esc ? await nomeVendedor(prisma, userId, esc, hoje) : `Pedido ${hoje}`), data: { linhas: {}, precos: {}, desconto: 0 }, createdByUserId: userId || null } }));
}
// pedido do vendedor já nasce com o nome da loja e dele, para o dono saber de quem é
async function nomeVendedor(prisma, userId, esc, hoje) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  const nomes = esc.lojas.map((c) => { const x = LOJAS.find((y) => y.code === c); return x ? x.nome : c; }).join(' e ');
  return txt(`${nomes} · ${String((u && u.name) || '').trim().split(/\s+/)[0] || 'Vendedor'} · ${hoje}`, 80);
}
async function salvar(prisma, id, body, esc = null) {
  const p = await prisma.supplierOrderDraft.findFirst({ where: { id, archivedAt: null, ...(esc ? { createdByUserId: esc.userId } : {}) } });
  if (!p) throw erro(404, 'Pedido não encontrado.');
  const itens = await prisma.supplierCatalogItem.findMany({ where: { catalogId: p.catalogId }, select: { code: true, category: true, sizes: true, colors: true } });
  const data = limparPedido(body, itens, esc ? esc.lojas : (await lojas(prisma)).map((l) => l.codigo), !!esc);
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

module.exports = { importar, catalogo, lista, pedidos, criar, salvar, arquivar, tamanhos, corPorExtenso, limparPedido };
