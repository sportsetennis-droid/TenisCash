'use strict';

// Premissa da empresa bilionária (seção 13): mede, por loja e para a rede, se cada loja
// cabe na premissa de 1 bilhão. Só LÊ vendas; guarda agregados mensais por loja (disco
// do Postgres perto do limite: nada de duplicar venda). Recalcula uma vez por noite.

const c = require('./premissaCalc');

const MONTHS_BACK = 36; // janela dos agregados (coorte madura precisa de 12 meses após a 1ª compra)
const FIXO_CATS = ['aluguel', 'condominio', 'fundo_promocao', 'folha', 'energia', 'internet_sistema', 'outros'];
const ALUGUEL_CATS = ['aluguel', 'condominio', 'fundo_promocao'];
const AQUIS_CATS = ['anuncio', 'parceiro', 'brinde', 'evento', 'panfleto', 'outros'];
const REDE_CATS = ['central', 'juros', 'ir', 'depreciacao'];
const FORMA_NOME = { '01': 'Dinheiro', '02': 'Cheque', '03': 'Cartão de crédito', '04': 'Cartão de débito', '05': 'Crédito loja', '10': 'Vale alimentação', '15': 'Boleto', '16': 'Depósito', '17': 'PIX', '99': 'Outros' };

// ---------- datas (Fortaleza, UTC-3 fixo) ----------
const compOf = (d) => { const l = new Date(new Date(d).getTime() - 3 * 3600e3); return l.getUTCFullYear() + '-' + String(l.getUTCMonth() + 1).padStart(2, '0'); };
const dayOf = (d) => new Date(new Date(d).getTime() - 3 * 3600e3).toISOString().slice(0, 10);
function addMonths(comp, n) { const [y, m] = comp.split('-').map(Number); const i = y * 12 + m - 1 + n; return Math.floor(i / 12) + '-' + String(i % 12 + 1).padStart(2, '0'); }
function monthsBetween(a, b) { const [ya, ma] = a.split('-').map(Number); const [yb, mb] = b.split('-').map(Number); return (yb * 12 + mb) - (ya * 12 + ma); }
const startOfComp = (comp) => new Date(comp + '-01T03:00:00.000Z');
const num = (x) => (x == null ? null : Number(x));
const r2 = (x) => Math.round(x * 100) / 100;

// ---------- schema (aditivo, idempotente; deploy não roda db push) ----------
let schemaReady = null;
function ensureSchema(prisma) {
  if (!schemaReady) schemaReady = (async () => {
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PremissaConfig" ("id" TEXT PRIMARY KEY, "params" JSONB NOT NULL DEFAULT '{}'::jsonb,
      "updatedBy" TEXT, "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PremissaLancamento" ("storeId" TEXT NOT NULL, "month" TEXT NOT NULL, "kind" TEXT NOT NULL,
      "category" TEXT NOT NULL, "amount" DOUBLE PRECISION NOT NULL, "updatedBy" TEXT, "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY ("storeId", "month", "kind", "category"))`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PremissaAbertura" ("storeId" TEXT PRIMARY KEY, "reforma" DOUBLE PRECISION, "moveis" DOUBLE PRECISION,
      "luvas" DOUBLE PRECISION, "estoque" DOUBLE PRECISION, "inauguracao" TEXT, "updatedBy" TEXT, "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PremissaVisita" ("storeId" TEXT NOT NULL, "day" TEXT NOT NULL, "by" TEXT,
      "at" TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY ("storeId", "day"))`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PremissaMensal" ("storeId" TEXT NOT NULL, "month" TEXT NOT NULL, "data" JSONB NOT NULL,
      "computedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY ("storeId", "month"))`);
    // Quem alterou e quando (entradas manuais e parâmetros).
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PremissaLog" ("id" BIGSERIAL PRIMARY KEY, "at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "by" TEXT, "what" TEXT NOT NULL, "data" JSONB)`);
    await prisma.$executeRawUnsafe(`INSERT INTO "PremissaConfig" ("id") VALUES ('main') ON CONFLICT DO NOTHING`);
  })().catch((e) => { schemaReady = null; throw e; });
  return schemaReady;
}

async function log(prisma, by, what, data) {
  await prisma.$executeRaw`INSERT INTO "PremissaLog" ("by","what","data") VALUES (${by}, ${what}, ${JSON.stringify(data || {})}::jsonb)`;
}

async function getParams(prisma) {
  await ensureSchema(prisma);
  const row = (await prisma.$queryRaw`SELECT "params","updatedBy","updatedAt" FROM "PremissaConfig" WHERE "id"='main'`)[0];
  return { params: c.mergeParams(row && row.params), updatedBy: row && row.updatedBy, updatedAt: row && row.updatedAt };
}

const NUM_KEYS = ['metaValor', 'multiplo', 'icmsVenda', 'pisCofins', 'taxaCartaoPadrao', 'coberturaMinima'];
function cleanParams(input) {
  const out = {};
  const pct = (v) => { const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error('percentual inválido: ' + v); return n; };
  for (const k of NUM_KEYS) if (input[k] !== undefined && input[k] !== '') {
    const n = Number(input[k]);
    if (!Number.isFinite(n) || n <= 0) throw new Error(k + ' inválido');
    out[k] = n;
  }
  if (input.pisCofinsExcluiIcms !== undefined) out.pisCofinsExcluiIcms = !!input.pisCofinsExcluiIcms;
  if (input.prazoPagamentoFornecedor !== undefined) out.prazoPagamentoFornecedor = input.prazoPagamentoFornecedor === '' || input.prazoPagamentoFornecedor == null ? null : Math.max(0, Number(input.prazoPagamentoFornecedor));
  for (const k of ['taxaCartao', 'prazoRecebimento', 'creditoPorFornecedor']) if (input[k] && typeof input[k] === 'object') {
    out[k] = {};
    for (const [kk, v] of Object.entries(input[k])) {
      if (v === '' || v == null) continue;
      const key = k === 'creditoPorFornecedor' ? String(kk).replace(/\D/g, '') : String(kk).slice(0, 40);
      if (!key) continue;
      out[k][key] = k === 'prazoRecebimento' ? Math.max(0, Number(v)) : pct(v);
    }
  }
  if (Array.isArray(input.lojasForaDaRede)) out.lojasForaDaRede = input.lojasForaDaRede.map(String).slice(0, 20);
  if (input.farol && typeof input.farol === 'object') {
    out.farol = {};
    for (const [k, v] of Object.entries(input.farol)) if (k in c.DEFAULT_PARAMS.farol && v !== '' && Number.isFinite(Number(v))) out.farol[k] = Number(v);
  }
  return out;
}

async function saveParams(prisma, by, input) {
  const cur = (await getParams(prisma)).params;
  const next = { ...cur, ...cleanParams(input || {}) };
  if (input && input.farol) next.farol = { ...cur.farol, ...cleanParams({ farol: input.farol }).farol };
  await prisma.$executeRaw`UPDATE "PremissaConfig" SET "params"=${JSON.stringify(next)}::jsonb, "updatedBy"=${by}, "updatedAt"=NOW() WHERE "id"='main'`;
  await log(prisma, by, 'parametros', next);
  return next;
}

async function saveLancamento(prisma, by, { storeId, month, kind, category, amount }) {
  await ensureSchema(prisma);
  if (!/^\d{4}-\d{2}$/.test(String(month || ''))) throw new Error('mês no formato AAAA-MM');
  const cats = kind === 'fixo' ? FIXO_CATS : kind === 'aquisicao' ? AQUIS_CATS : kind === 'rede' ? REDE_CATS : null;
  if (!cats) throw new Error('tipo inválido');
  if (!cats.includes(category)) throw new Error('categoria inválida');
  const sid = kind === 'rede' ? 'REDE' : String(storeId || '');
  if (!sid || sid === 'REDE' && kind !== 'rede') throw new Error('loja obrigatória');
  if (amount === '' || amount == null) {
    await prisma.$executeRaw`DELETE FROM "PremissaLancamento" WHERE "storeId"=${sid} AND "month"=${month} AND "kind"=${kind} AND "category"=${category}`;
    await log(prisma, by, 'lancamento-apagado', { storeId: sid, month, kind, category });
    return { removed: true };
  }
  const v = Number(amount);
  if (!Number.isFinite(v) || v < 0) throw new Error('valor inválido');
  await prisma.$executeRaw`INSERT INTO "PremissaLancamento" ("storeId","month","kind","category","amount","updatedBy","updatedAt")
    VALUES (${sid}, ${month}, ${kind}, ${category}, ${v}, ${by}, NOW())
    ON CONFLICT ("storeId","month","kind","category") DO UPDATE SET "amount"=EXCLUDED."amount", "updatedBy"=EXCLUDED."updatedBy", "updatedAt"=NOW()`;
  await log(prisma, by, 'lancamento', { storeId: sid, month, kind, category, amount: v });
  return { ok: true };
}

async function saveAbertura(prisma, by, storeId, body) {
  await ensureSchema(prisma);
  const n = (v) => (v === '' || v == null ? null : Math.max(0, Number(v)));
  const d = { reforma: n(body.reforma), moveis: n(body.moveis), luvas: n(body.luvas), estoque: n(body.estoque), inauguracao: body.inauguracao ? String(body.inauguracao).slice(0, 10) : null };
  for (const k of ['reforma', 'moveis', 'luvas', 'estoque']) if (d[k] != null && !Number.isFinite(d[k])) throw new Error(k + ' inválido');
  await prisma.$executeRaw`INSERT INTO "PremissaAbertura" ("storeId","reforma","moveis","luvas","estoque","inauguracao","updatedBy","updatedAt")
    VALUES (${storeId}, ${d.reforma}, ${d.moveis}, ${d.luvas}, ${d.estoque}, ${d.inauguracao}, ${by}, NOW())
    ON CONFLICT ("storeId") DO UPDATE SET "reforma"=EXCLUDED."reforma", "moveis"=EXCLUDED."moveis", "luvas"=EXCLUDED."luvas",
      "estoque"=EXCLUDED."estoque", "inauguracao"=EXCLUDED."inauguracao", "updatedBy"=EXCLUDED."updatedBy", "updatedAt"=NOW()`;
  await log(prisma, by, 'abertura', { storeId, ...d });
  return d;
}

async function toggleVisita(prisma, by, storeId, day) {
  await ensureSchema(prisma);
  const dd = /^\d{4}-\d{2}-\d{2}$/.test(String(day || '')) ? day : dayOf(Date.now());
  const exists = (await prisma.$queryRaw`SELECT 1 FROM "PremissaVisita" WHERE "storeId"=${storeId} AND "day"=${dd}`).length;
  if (exists) await prisma.$executeRaw`DELETE FROM "PremissaVisita" WHERE "storeId"=${storeId} AND "day"=${dd}`;
  else await prisma.$executeRaw`INSERT INTO "PremissaVisita" ("storeId","day","by") VALUES (${storeId}, ${dd}, ${by})`;
  await log(prisma, by, exists ? 'visita-removida' : 'visita', { storeId, day: dd });
  return { day: dd, visita: !exists };
}

// ---------- cálculo noturno ----------
let running = null;
function recompute(prisma) {
  if (!running) running = doRecompute(prisma).finally(() => { running = null; });
  return running;
}

async function doRecompute(prisma) {
  await ensureSchema(prisma);
  const t0 = Date.now();
  const { params } = await getParams(prisma);
  const nowComp = compOf(Date.now());
  const fromComp = addMonths(nowComp, -(MONTHS_BACK - 1));
  const from = startOfComp(fromComp);

  // Crédito de ICMS por produto, lido das NF-e de entrada (o parâmetro do fornecedor vence).
  const cred = await prisma.$queryRawUnsafe(`SELECT xi."productId" pid, SUM(xi."icmsValue") icms, SUM(CASE WHEN xi."icmsValue" IS NOT NULL THEN xi."totalValue" END) total,
      COUNT(xi."icmsValue") n, (array_agg(d."issuerCnpj" ORDER BY d."issueDate" DESC NULLS LAST))[1] cnpj
    FROM "XmlFiscalItem" xi JOIN "XmlFiscalDocument" d ON d."id" = xi."fiscalDocumentId"
    WHERE d."docType" = 'entrada' AND xi."productId" IS NOT NULL GROUP BY xi."productId"`);
  const creditRate = new Map();
  const fornecedores = new Map(); // cnpj → { icms, total, produtos }
  for (const r of cred) {
    const cnpj = r.cnpj ? String(r.cnpj).replace(/\D/g, '') : null;
    const override = cnpj && params.creditoPorFornecedor[cnpj] != null ? Number(params.creditoPorFornecedor[cnpj]) : null;
    const auto = Number(r.n) > 0 && num(r.total) > 0 ? num(r.icms) / num(r.total) * 100 : null;
    const rate = override != null ? override : auto;
    if (rate != null) creditRate.set(r.pid, rate);
    if (cnpj) {
      const f = fornecedores.get(cnpj) || { icms: 0, total: 0, produtos: 0 };
      f.icms += num(r.icms) || 0; f.total += num(r.total) || 0; f.produtos++;
      fornecedores.set(cnpj, f);
    }
  }

  const keySql = `COALESCE(s."customerUserId", sc."tcUserId", CASE WHEN s."clientId" IS NOT NULL THEN 'c:' || s."clientId" END)`;
  const sales = await prisma.$queryRawUnsafe(`SELECT s."id", s."storeId", s."createdAt", s."totalAmount", s."tcUsed", s."paymentMethod", s."referralCode", ${keySql} ck
    FROM "Sale" s LEFT JOIN "SellerClient" sc ON sc."id" = s."clientId"
    WHERE s."status" = 'completed' AND s."createdAt" >= $1 AND s."storeId" IS NOT NULL`, from);
  const items = await prisma.$queryRawUnsafe(`SELECT si."saleId", si."productId", si."quantity", si."totalPrice",
      COALESCE(NULLIF(si."unitCost", 0), NULLIF(p."costPrice", 0)) cost
    FROM "SaleItem" si JOIN "Sale" s ON s."id" = si."saleId" LEFT JOIN "Product" p ON p."id" = si."productId"
    WHERE s."status" = 'completed' AND s."createdAt" >= $1 AND s."storeId" IS NOT NULL`, from);
  const comm = await prisma.$queryRawUnsafe(`SELECT x."saleId", SUM(x.v) v FROM (
      SELECT sc2."saleId", sc2."amount" v FROM "SaleCommission" sc2 JOIN "Sale" s ON s."id" = sc2."saleId"
        WHERE s."createdAt" >= $1 AND LOWER(sc2."status") NOT IN ('canceled','cancelled','reversed','estornada')
      UNION ALL
      SELECT j."saleId", j."earnedAmount" - j."reversedAmount" FROM "SellerCommissionJourney" j JOIN "Sale" s ON s."id" = j."saleId"
        WHERE s."createdAt" >= $1 AND j."status" <> 'CANCELED') x GROUP BY x."saleId"`, from);
  const firsts = await prisma.$queryRawUnsafe(`SELECT DISTINCT ON (ck) ck, "storeId", "createdAt", "referralCode" FROM (
      SELECT ${keySql} ck, s."storeId", s."createdAt", s."referralCode" FROM "Sale" s LEFT JOIN "SellerClient" sc ON sc."id" = s."clientId"
      WHERE s."status" = 'completed' AND s."storeId" IS NOT NULL) t WHERE ck IS NOT NULL ORDER BY ck, "createdAt"`);
  const stock = await prisma.$queryRawUnsafe(`SELECT ss."storeId", SUM(ss."stock" * p."costPrice") FILTER (WHERE p."costPrice" > 0) val,
      SUM(ss."stock") FILTER (WHERE p."costPrice" IS NULL OR p."costPrice" <= 0) sem, SUM(ss."stock") tot
    FROM "StoreStock" ss JOIN "ProductSize" ps ON ps."id" = ss."productSizeId" JOIN "Product" p ON p."id" = ps."productId"
    WHERE ss."stock" > 0 GROUP BY ss."storeId"`);

  const itemsBySale = new Map();
  for (const it of items) { const a = itemsBySale.get(it.saleId) || []; a.push(it); itemsBySale.set(it.saleId, a); }
  const commBySale = new Map(comm.map((r) => [r.saleId, num(r.v) || 0]));
  const first = new Map(firsts.map((r) => [r.ck, { store: r.storeId, comp: compOf(r.createdAt), indicado: !!r.referralCode }]));

  // agregado por loja e mês
  const agg = new Map(); // storeId|comp
  const A = (sid, comp) => {
    const k = sid + '|' + comp;
    let a = agg.get(k);
    if (!a) {
      a = { fat: 0, vendas: 0, vendasSemCliente: 0, fatSemCliente: 0, fatPorForma: {}, receitaComCusto: 0, receitaCompleta: 0, lucroCompleto: 0,
        cmvConhecido: 0, comissao: 0, itensSemCusto: 0, itensSemCredito: 0, novos: 0, novosIndicados: 0, coorte: { novos: 0, receita: Array(12).fill(0) } };
      agg.set(k, a);
    }
    return a;
  };
  const sum12 = new Map(); // storeId → janela de 12 meses fechados
  const w12From = addMonths(nowComp, -12), w12To = addMonths(nowComp, -1);
  const S = (sid) => { let s = sum12.get(sid); if (!s) { s = { clientes: new Set(), comprasIdent: 0 }; sum12.set(sid, s); } return s; };
  const semCustoProdutos = new Map(), semCreditoProdutos = new Map();

  for (const s of sales) {
    const comp = compOf(s.createdAt);
    const a = A(s.storeId, comp);
    const total = num(s.totalAmount) || 0;
    const tc = num(s.tcUsed) || 0;
    const forma = s.paymentMethod ? String(s.paymentMethod) : 'sem forma';
    a.fat += total; a.vendas++;
    a.fatPorForma[forma] = (a.fatPorForma[forma] || 0) + total;
    if (!s.ck) { a.vendasSemCliente++; a.fatSemCliente += total; }
    if (comp >= w12From && comp <= w12To && s.ck) { const z = S(s.storeId); z.clientes.add(s.ck); z.comprasIdent++; }

    // coorte do cliente (loja e mês da 1ª compra na rede)
    if (s.ck) {
      const f = first.get(s.ck);
      if (f && f.comp >= fromComp) {
        const off = monthsBetween(f.comp, comp);
        if (off >= 0 && off < 12) A(f.store, f.comp).coorte.receita[off] += total;
      }
    }

    const its = itemsBySale.get(s.id) || [];
    const gross = its.reduce((x, i) => x + (num(i.totalPrice) || 0), 0);
    if (!gross || !total) continue;
    const pagoRatio = Math.max(0, total - tc) / total;
    const cartao = params.taxaCartao[forma] != null ? Number(params.taxaCartao[forma]) : params.taxaCartaoPadrao;
    const comissao = commBySale.get(s.id) || 0;
    a.comissao += comissao;
    for (const i of its) {
      const share = (num(i.totalPrice) || 0) / gross;
      const price = total * share;
      const cost = i.cost != null ? num(i.cost) * (num(i.quantity) || 1) : null;
      if (cost == null) { a.itensSemCusto++; if (i.productId) semCustoProdutos.set(i.productId, (semCustoProdutos.get(i.productId) || 0) + price); continue; }
      a.receitaComCusto += price; a.cmvConhecido += cost;
      const rate = i.productId ? creditRate.get(i.productId) : undefined;
      if (rate == null) { a.itensSemCredito++; if (i.productId) semCreditoProdutos.set(i.productId, (semCreditoProdutos.get(i.productId) || 0) + price); continue; }
      const r = c.itemContribution({ price, cost, creditoIcms: rate, cartao: cartao * pagoRatio, comissao: comissao * share }, params);
      a.receitaCompleta += price; a.lucroCompleto += r.lucro;
    }
  }
  for (const [ck, f] of first) {
    if (f.comp < fromComp) continue;
    const a = A(f.store, f.comp);
    a.coorte.novos++; a.novos++; if (f.indicado) a.novosIndicados++;
    void ck;
  }

  // estoque a custo: foto de hoje vai no mês corrente; meses passados mantêm a foto já guardada
  const old = await prisma.$queryRawUnsafe(`SELECT "storeId","month","data"->'estoque' est FROM "PremissaMensal" WHERE "month" <> '12m'`);
  const oldEst = new Map(old.map((r) => [r.storeId + '|' + r.month, r.est]));
  for (const st of stock) {
    A(st.storeId, nowComp).estoque = { custo: r2(num(st.val) || 0), pecasSemCusto: Number(st.sem || 0), pecas: Number(st.tot || 0), foto: new Date().toISOString() };
  }

  const rows = [];
  for (const [k, a] of agg) {
    const [sid, comp] = k.split('|');
    if (!a.estoque && oldEst.get(k)) a.estoque = oldEst.get(k);
    for (const f of ['fat', 'fatSemCliente', 'receitaComCusto', 'receitaCompleta', 'lucroCompleto', 'cmvConhecido', 'comissao']) a[f] = r2(a[f]);
    for (const f of Object.keys(a.fatPorForma)) a.fatPorForma[f] = r2(a.fatPorForma[f]);
    a.coorte.receita = a.coorte.receita.map(r2);
    rows.push([sid, comp, a]);
  }
  for (const [sid, z] of sum12) rows.push([sid, '12m', { de: w12From, ate: w12To, clientesAtivos: z.clientes.size, comprasIdentificadas: z.comprasIdent }]);
  const top = (m) => [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 40).map(([id, v]) => ({ productId: id, receita: r2(v) }));
  rows.push(['REDE', 'meta', {
    computedMs: Date.now() - t0, vendas: sales.length, itens: items.length,
    fornecedores: [...fornecedores.entries()].map(([cnpj, f]) => ({ cnpj, creditoNfe: f.total > 0 ? r2(f.icms / f.total * 100) : null, produtos: f.produtos }))
      .sort((x, y) => y.produtos - x.produtos).slice(0, 60),
    produtosSemCusto: top(semCustoProdutos), produtosSemCredito: top(semCreditoProdutos),
  }]);

  await prisma.$transaction([
    prisma.$executeRawUnsafe(`DELETE FROM "PremissaMensal"`),
    ...rows.map(([sid, comp, data]) => prisma.$executeRaw`INSERT INTO "PremissaMensal" ("storeId","month","data","computedAt") VALUES (${sid}, ${comp}, ${JSON.stringify(data)}::jsonb, NOW())`),
  ]);
  return { ok: true, linhas: rows.length, vendas: sales.length, ms: Date.now() - t0 };
}

// ---------- painel ----------
function annualize(entries, months) {
  // entries: Map comp → valor (só meses lançados). Anualiza pela média dos meses lançados.
  const ks = months.filter((m) => entries.has(m));
  if (!ks.length) return null;
  const tot = ks.reduce((s, m) => s + entries.get(m), 0);
  return { total12: tot / ks.length * 12, meses: ks.length, est: ks.length < 12 };
}

async function panel(prisma) {
  await ensureSchema(prisma);
  const { params, updatedBy, updatedAt } = await getParams(prisma);
  const p = params;
  const nowComp = compOf(Date.now());
  const months12 = Array.from({ length: 12 }, (_, i) => addMonths(nowComp, -12 + i));
  const stores = await prisma.store.findMany({ where: { active: true }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } });
  const mensal = await prisma.$queryRaw`SELECT "storeId","month","data","computedAt" FROM "PremissaMensal"`;
  const lanc = await prisma.$queryRaw`SELECT "storeId","month","kind","category","amount","updatedBy","updatedAt" FROM "PremissaLancamento"`;
  const abert = await prisma.$queryRaw`SELECT * FROM "PremissaAbertura"`;
  const visitas = await prisma.$queryRaw`SELECT "storeId","day" FROM "PremissaVisita" WHERE "day" >= ${dayOf(Date.now() - 90 * 864e5)}`;

  const byStore = new Map();
  let computedAt = null, meta = null;
  for (const r of mensal) {
    if (r.storeId === 'REDE' && r.month === 'meta') { meta = r.data; computedAt = r.computedAt; continue; }
    const m = byStore.get(r.storeId) || new Map(); m.set(r.month, r.data); byStore.set(r.storeId, m);
  }
  const L = (sid, kind, cats) => { // Map comp → soma das categorias
    const out = new Map();
    for (const x of lanc) if (x.storeId === sid && x.kind === kind && (!cats || cats.includes(x.category))) out.set(x.month, (out.get(x.month) || 0) + Number(x.amount));
    return out;
  };

  const lojas = [];
  for (const st of stores) {
    const m = byStore.get(st.id) || new Map();
    const s12 = m.get('12m') || {};
    const meses = months12.map((cmp) => m.get(cmp)).filter(Boolean);
    const sumF = (f) => meses.reduce((s, a) => s + (a[f] || 0), 0);
    const fat12 = sumF('fat'), vendas12 = sumF('vendas');
    if (!vendas12 && !m.size) continue;
    const faltas = [];
    const F = (...x) => { faltas.push(...x); return c.falta(...x); };

    // 1 clientes ativos
    const clientesAtivos = s12.clientesAtivos ? c.ok(s12.clientesAtivos) : F('clientes identificados');
    const semCliente = vendas12 ? c.ok(sumF('vendasSemCliente') / vendas12 * 100) : F('vendas');
    // 2 valor médio
    const ticket = vendas12 ? c.ok(fat12 / vendas12) : F('vendas');
    // 3 frequência
    const frequencia = s12.clientesAtivos ? c.ok(s12.comprasIdentificadas / s12.clientesAtivos) : F('clientes identificados');
    // 4 margem real
    const recCompleta = sumF('receitaCompleta'), recCusto = sumF('receitaComCusto');
    const cobertura = fat12 ? recCompleta / fat12 * 100 : 0;
    let margem;
    if (!fat12) margem = F('vendas');
    else if (cobertura < p.coberturaMinima || !recCompleta) {
      const mot = [];
      if (fat12 && recCusto / fat12 * 100 < p.coberturaMinima) mot.push('custo do produto (' + Math.round(recCusto / fat12 * 100) + '% do faturamento com custo)');
      if (recCusto && recCompleta / recCusto * 100 < p.coberturaMinima) mot.push('crédito do fornecedor (' + Math.round(recCompleta / recCusto * 100) + '% com crédito)');
      if (!mot.length) mot.push('custo do produto');
      margem = F(...mot);
    } else margem = { ...c.ok(sumF('lucroCompleto') / recCompleta), est: cobertura < 99.5, nota: 'cobertura ' + Math.round(cobertura) + '%' };
    const lucroPorCompra = c.combine([ticket, margem], (t, mg) => t * mg);
    // 5 custo fixo
    const fixoA = annualize(L(st.id, 'fixo'), months12);
    const custoFixo12 = fixoA ? { ...c.ok(fixoA.total12), est: fixoA.est, nota: fixoA.meses + '/12 meses lançados' } : F('custo fixo');
    const custoFixoMes = c.combine([custoFixo12], (x) => x / 12);
    // 6 CAC
    const aq = L(st.id, 'aquisicao');
    const aqMeses = months12.filter((cmp) => aq.has(cmp));
    const novos12 = months12.reduce((s, cmp) => s + ((m.get(cmp) || {}).novos || 0), 0);
    let cac;
    if (!aqMeses.length) cac = F('gasto de aquisição');
    else {
      const novosNos = aqMeses.reduce((s, cmp) => s + ((m.get(cmp) || {}).novos || 0), 0);
      const gasto = aqMeses.reduce((s, cmp) => s + aq.get(cmp), 0);
      cac = novosNos ? { ...c.ok(gasto / novosNos), est: aqMeses.length < 12, nota: aqMeses.length + '/12 meses lançados' } : F('clientes novos identificados');
    }
    const cacCanal = {};
    for (const cat of AQUIS_CATS) {
      const g = L(st.id, 'aquisicao', [cat]); const tot = months12.reduce((s, cmp) => s + (g.get(cmp) || 0), 0);
      if (tot) cacCanal[cat] = r2(tot);
    }
    const novosIndicados = months12.reduce((s, cmp) => s + ((m.get(cmp) || {}).novosIndicados || 0), 0);

    // 7 quatro paredes (lucro de contribuição 12m − custo fixo 12m)
    const contrib12 = c.combine([margem], (mg) => mg * fat12);
    const quatroParedes = c.combine([contrib12, custoFixo12], (l, f) => l - f);

    // coortes e LTV
    const coortes = [];
    for (const [cmp, a] of m) {
      if (!/^\d{4}-\d{2}$/.test(cmp) || !a.coorte || !a.coorte.novos) continue;
      const obs = Math.min(12, monthsBetween(cmp, nowComp) + 1);
      const rec = a.coorte.receita.reduce((s, x) => s + x, 0);
      coortes.push({ mes: cmp, novos: a.coorte.novos, receita: r2(rec), meses: obs, status: c.coorteStatus(obs), lucro: has(margem) ? r2(rec * margem.v) : null });
    }
    coortes.sort((x, y) => (x.mes < y.mes ? 1 : -1));
    const ltv = (has(margem) && c.ltvCoortes(coortes)) || c.ltvEstimado({ lucroPorCompra, frequencia });
    const ltvCac = c.ltvSobreCac(ltv, cac);
    const paybackCac = c.paybackCac(ltv, cac);
    const be = c.breakEven({ custoFixoMes, margem, lucroPorCompra, frequencia });

    // 8 investimento e payback da loja
    const ab = abert.find((x) => x.storeId === st.id);
    const investimento = ab && ['reforma', 'moveis', 'luvas', 'estoque'].some((k) => ab[k] != null)
      ? c.ok(['reforma', 'moveis', 'luvas', 'estoque'].reduce((s, k) => s + (Number(ab[k]) || 0), 0)) : F('investimento de abertura');
    const paybackLoja = c.paybackLoja(investimento, quatroParedes);

    // 9 giro
    const cmv12 = sumF('cmvConhecido');
    const fotos = [...m.entries()].filter(([cmp, a]) => /^\d{4}-\d{2}$/.test(cmp) && a.estoque && a.estoque.custo > 0).map(([cmp, a]) => ({ cmp, v: a.estoque.custo }));
    const fotos12 = fotos.filter((x) => x.cmp >= months12[0]);
    const estMedio = fotos12.length ? fotos12.reduce((s, x) => s + x.v, 0) / fotos12.length : null;
    const custoCob = fat12 ? recCusto / fat12 : 0;
    let giro;
    if (!estMedio) giro = F('estoque a custo');
    else if (!cmv12 || custoCob * 100 < p.coberturaMinima) giro = F('custo do produto');
    else giro = { ...c.ok((cmv12 / custoCob) / estMedio), est: fotos12.length < 12 || custoCob < 0.995, nota: fotos12.length + ' foto(s) de estoque' };
    const diasEstoque = c.combine([giro], (g) => (g > 0 ? 365 / g : null));
    const giroSerie = months12.map((cmp) => {
      const a = m.get(cmp); if (!a || !a.estoque || !a.estoque.custo || !a.receitaComCusto || !a.fat) return null;
      return (a.cmvConhecido / (a.receitaComCusto / a.fat)) * 12 / a.estoque.custo;
    });

    // 10 peso do aluguel
    const alu = L(st.id, 'fixo', ALUGUEL_CATS);
    const aluMeses = months12.filter((cmp) => alu.has(cmp));
    const fatAlu = aluMeses.reduce((s, cmp) => s + ((m.get(cmp) || {}).fat || 0), 0);
    const pesoAluguel = aluMeses.length && fatAlu ? { ...c.ok(aluMeses.reduce((s, cmp) => s + alu.get(cmp), 0) / fatAlu * 100), est: aluMeses.length < 12 }
      : F('aluguel/condomínio/fundo');

    // 11 ciclo de caixa
    const formas = {};
    for (const a of meses) for (const [f, v] of Object.entries(a.fatPorForma || {})) formas[f] = (formas[f] || 0) + v;
    const semPrazo = Object.keys(formas).filter((f) => formas[f] > 0 && p.prazoRecebimento[f] == null);
    const prazoReceb = !fat12 ? F('vendas') : semPrazo.length
      ? F(...semPrazo.map((f) => 'prazo de recebimento (' + (FORMA_NOME[f] || f) + ')'))
      : c.ok(Object.entries(formas).reduce((s, [f, v]) => s + v * Number(p.prazoRecebimento[f]), 0) / fat12);
    const prazoForn = p.prazoPagamentoFornecedor != null ? c.ok(Number(p.prazoPagamentoFornecedor)) : F('prazo de pagamento ao fornecedor');
    const ciclo = c.combine([diasEstoque, prazoReceb, prazoForn], (d, r, f) => d + r - f);

    const faltaPerguntas1a6 = [clientesAtivos, ticket, frequencia, margem, custoFixo12, cac].some((x) => !c.has(x));
    lojas.push({
      storeId: st.id, code: st.code, name: st.name, foraDaRede: p.lojasForaDaRede.includes(st.code),
      faturamento12: r2(fat12), vendas12, cobertura: Math.round(cobertura),
      respostas: {
        clientesAtivos, semCliente, ticket, frequencia, margem, lucroPorCompra, custoFixoMes, custoFixo12, cac, novos12, novosIndicados, cacCanal,
        quatroParedes, contribuicao12: contrib12, investimento, giro, diasEstoque, pesoAluguel, prazoReceb, prazoForn, ciclo,
        ltv, ltvCac, paybackCac, paybackLoja, equilibrio: be, cacMaximo: c.cacMaximo(ltv),
      },
      quatroParedes, ltvCac, faltaPerguntas1a6,
      farois: {
        ltvCac: c.farol('ltvCac', ltvCac, p), paybackCac: c.farol('paybackCac', paybackCac, p), quatroParedes: c.farol('quatroParedes', quatroParedes, p),
        paybackLoja: c.farol('paybackLoja', paybackLoja, p), aluguel: c.farol('aluguel', pesoAluguel, p), giro: c.farolGiro(giroSerie, p), ciclo: c.farol('ciclo', ciclo, p),
      },
      faltaDado: c.ordenarFaltas(faltas),
      historico: [...m.entries()].filter(([cmp]) => /^\d{4}-\d{2}$/.test(cmp)).sort().map(([cmp, a]) => ({
        mes: cmp, faturamento: a.fat, vendas: a.vendas, semCliente: a.vendasSemCliente, novos: a.novos,
        margem: a.receitaCompleta ? r2(a.lucroCompleto / a.receitaCompleta * 100) : null, cobertura: a.fat ? Math.round(a.receitaCompleta / a.fat * 100) : null,
        estoque: a.estoque ? a.estoque.custo : null,
        fixo: L(st.id, 'fixo').get(cmp) ?? null, aquisicao: aq.get(cmp) ?? null,
      })),
      coortes,
      abertura: ab || null,
      visitas: visitas.filter((v) => v.storeId === st.id).map((v) => v.day),
    });
  }

  // rede
  const naRede = lojas.filter((l) => !l.foraDaRede);
  const redeCat = (cat) => {
    const a = annualize(L('REDE', 'rede', [cat]), months12);
    return a ? { ...c.ok(a.total12), est: a.est, nota: a.meses + '/12 meses lançados' } : c.falta(({ central: 'custo central', juros: 'juros', ir: 'imposto de renda', depreciacao: 'depreciação e amortização' })[cat]);
  };
  const redeIn = { custoCentral: redeCat('central'), juros: redeCat('juros'), ir: redeCat('ir'), depreciacao: redeCat('depreciacao') };
  const R = c.rede({ quatroParedes: naRede.map((l) => l.quatroParedes), ...redeIn, params: p });
  const etapa = c.etapa(naRede);

  return {
    premissa: [
      'Objetivo: ' + fmtMi(c.metaLucro(p)) + ' de lucro líquido por ano (varejo vale ~' + p.multiplo + 'x o lucro = ' + fmtMi(p.metaValor) + ').',
      'Lucro líquido = nº de clientes × lucro por cliente − custo fixo.',
      'Cada cliente devolve, em 12 meses, pelo menos 3x o que custou para trazê-lo.',
      'Cada loja se paga nas quatro paredes e recupera o investimento em menos de 4 anos.',
      'Tudo roda sem o dono.',
    ],
    janela: { de: months12[0], ate: months12[11] },
    rede: { ...R, ...redeIn, etapa, faturamento12: r2(naRede.reduce((s, l) => s + l.faturamento12, 0)) },
    lojas, params: p, paramsUpdatedBy: updatedBy, paramsUpdatedAt: updatedAt, computedAt, meta,
    categorias: { fixo: FIXO_CATS, aquisicao: AQUIS_CATS, rede: REDE_CATS }, formaNome: FORMA_NOME,
    lancamentos: lanc.map((x) => ({ ...x, amount: Number(x.amount) })),
    formas: [...new Set(mensal.flatMap((r) => Object.keys((r.data && r.data.fatPorForma) || {})))].sort(),
  };
}
const has = c.has;
function fmtMi(v) { return v >= 1e9 ? (v / 1e9).toLocaleString('pt-BR') + ' bilhão' : (v / 1e6).toLocaleString('pt-BR') + ' milhões'; }

// "Roda sem o dono": faturamento e conversão dos dias com e sem visita (90 dias).
async function semDono(prisma) {
  await ensureSchema(prisma);
  const from = new Date(Date.now() - 90 * 864e5);
  const stores = await prisma.store.findMany({ where: { active: true }, select: { id: true, code: true, name: true } });
  const daily = await prisma.$queryRaw`SELECT "storeId", to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Fortaleza', 'YYYY-MM-DD') d,
      SUM("totalAmount") fat, COUNT(*) n FROM "Sale" WHERE "status"='completed' AND "createdAt" >= ${from} AND "storeId" IS NOT NULL GROUP BY 1, 2`;
  let entradas = [];
  try {
    entradas = await prisma.$queryRaw`SELECT "store", to_char("hourStart" AT TIME ZONE 'America/Fortaleza', 'YYYY-MM-DD') d, SUM("entries") e
      FROM "PeopleCountHourly" WHERE "hourStart" >= ${from} GROUP BY 1, 2`;
  } catch (_) { entradas = []; }
  const visitas = await prisma.$queryRaw`SELECT "storeId","day" FROM "PremissaVisita" WHERE "day" >= ${dayOf(from)}`;
  return stores.map((st) => {
    const vis = new Set(visitas.filter((v) => v.storeId === st.id).map((v) => v.day));
    const ds = daily.filter((r) => r.storeId === st.id);
    const ent = new Map(entradas.filter((r) => r.store === st.code).map((r) => [r.d, Number(r.e)]));
    const grp = (comVisita) => {
      const xs = ds.filter((r) => vis.has(r.d) === comVisita);
      const fat = xs.reduce((s, r) => s + Number(r.fat), 0), n = xs.reduce((s, r) => s + Number(r.n), 0);
      const comEnt = xs.filter((r) => ent.get(r.d) > 0);
      const conv = comEnt.length ? comEnt.reduce((s, r) => s + Number(r.n), 0) / comEnt.reduce((s, r) => s + ent.get(r.d), 0) * 100 : null;
      return { dias: xs.length, faturamentoMedio: xs.length ? r2(fat / xs.length) : null, vendasMedias: xs.length ? r2(n / xs.length) : null, conversao: conv == null ? null : r2(conv) };
    };
    return { storeId: st.id, code: st.code, name: st.name, visitas: vis.size, comVisita: grp(true), semVisita: grp(false) };
  }).filter((x) => x.comVisita.dias + x.semVisita.dias > 0);
}

// Relatório pro Claude: sem nome, CPF ou telefone de cliente (o painel não carrega nenhum).
async function relatorio(prisma) {
  const pnl = await panel(prisma);
  const strip = (o) => JSON.parse(JSON.stringify(o, (k, v) => (['lancamentos', 'abertura', 'visitas'].includes(k) ? undefined : v)));
  return { geradoEm: new Date().toISOString(), aviso: 'Sem dado pessoal de cliente.', ...strip(pnl), semDono: await semDono(prisma) };
}

module.exports = { ensureSchema, getParams, saveParams, saveLancamento, saveAbertura, toggleVisita, recompute, panel, semDono, relatorio, FIXO_CATS, AQUIS_CATS, REDE_CATS };
