'use strict';
// =====================================================================
// Financeiro alimentado pelos extratos (dono 29/12/2026: "quero que todo o sistema financeiro
// seja alimentado por essas informações... o lucro de cada venda... quanto cada vendedor tá
// dando de lucro para a empresa... tudo que entrou e que saiu").
//
// 1) Classifica cada linha do extrato Stone (FinExtratoLinha) numa conta do plano (FinNature).
//    Só classifica sozinho o que tem prova:
//      - entrada de cartão / Pix de cliente → 01.01 (recebimento de venda; a tarifa do Pix vai
//        para 04.02 pelo valor que a própria Stone mostra na linha);
//      - outra loja do grupo (CNPJ 44.052.617) → 10.01 transferência;
//      - CNPJ que emitiu NF-e de ENTRADA para nós → 03.01 compra de mercadoria;
//      - nome inequívoco: Energisa, Cagepa, telefonia, condomínio, imobiliária, SEFAZ/ICMS,
//        Nuvemshop (Linked Store);
//      - regra que o dono salvou ("sempre que for este favorecido").
//    O resto fica 99.99 A classificar. Pessoa com o mesmo nome de um funcionário ganha só uma
//    DICA (salário, vale, comissão ou adiantamento é o dono quem diz).
// 2) Lucro de cada venda: valor da venda − custo (snapshot do item, senão custo do card)
//    − taxa da forma de pagamento − comissão. Pix: taxa exata do extrato da loja. Cartão:
//    taxa estimada pelo extrato (dinheiro que caiu no dia seguinte ÷ cartão vendido no dia).
// 3) Fluxo (tudo que entrou e saiu, por conta do plano) e resultado do período.
// =====================================================================
const extrato = require('./finExtrato');

const GRUPO_RAIZ_CNPJ = '44052617';
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const digits = (s) => String(s || '').replace(/\D/g, '');
const DIA = (d) => new Date(new Date(d).getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const MES = (d) => DIA(d).slice(0, 7);

const POR_NOME = [
  [/\bENERGISA\b/, '06.03'],
  [/\bCAGEPA\b/, '06.04'],
  [/\b(TELEFONICA|CLARO S|TIM S A|OI S A|VIVO)\b/, '07.01'],
  [/\bCONDOMINIO\b/, '06.02'],
  [/\bIMOBILIARIA\b/, '06.01'],
  [/\b(SEFAZ|SEFIN|ICMS)\b/, '02.03'],
  [/\bLINKED STORE\b/, '07.02'],
];

let schemaOk = false;
async function ensureSchema(prisma) {
  if (schemaOk) return;
  await extrato.ensureSchema(prisma);
  for (const sql of [
    `ALTER TABLE "FinExtratoLinha" ADD COLUMN IF NOT EXISTS "natureId" TEXT`,
    `ALTER TABLE "FinExtratoLinha" ADD COLUMN IF NOT EXISTS "regra" TEXT`,
    `ALTER TABLE "FinExtratoLinha" ADD COLUMN IF NOT EXISTS "dica" TEXT`,
    `ALTER TABLE "FinExtratoLinha" ADD COLUMN IF NOT EXISTS "classificadoPor" TEXT`,
    `ALTER TABLE "FinExtratoLinha" ADD COLUMN IF NOT EXISTS "classificadoEm" TIMESTAMPTZ`,
    `CREATE TABLE IF NOT EXISTS "FinExtratoRegra" ("id" SERIAL PRIMARY KEY, "chave" TEXT NOT NULL UNIQUE, "natureId" TEXT NOT NULL,
      "exemplo" TEXT, "criadoPor" TEXT, "criadoEm" TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
  ]) await prisma.$executeRawUnsafe(sql);
  schemaOk = true;
}

// Chave do favorecido: CNPJ inteiro; senão o nome (CPF vem mascarado no extrato).
function chaveFavorecido(l) {
  const d = digits(l.contraparteDoc);
  if (d.length === 14) return 'cnpj:' + d;
  const n = norm(l.contraparte);
  return n ? 'nome:' + n : null;
}

async function naturezas(prisma) {
  const rows = await prisma.finNature.findMany({ select: { id: true, code: true, name: true, kind: true, dreGroup: true, analytic: true, active: true } });
  const byCode = Object.fromEntries(rows.map((n) => [n.code, n]));
  const byId = Object.fromEntries(rows.map((n) => [n.id, n]));
  return { rows, byCode, byId };
}

async function fornecedoresNfe(prisma) {
  const rows = await prisma.$queryRawUnsafe(`SELECT DISTINCT regexp_replace(COALESCE("issuerCnpj",''), '\\D', '', 'g') AS cnpj FROM "XmlFiscalDocument" WHERE "docType" = 'entrada'`);
  // Raiz do CNPJ (8 dígitos) = a mesma empresa: paga-se a matriz, a NF-e vem da filial (ex.: Alpar/Adidas).
  return new Set(rows.map((r) => r.cnpj).filter((c) => c && c.length === 14 && !c.startsWith(GRUPO_RAIZ_CNPJ)).map((c) => c.slice(0, 8)));
}

async function funcionarios(prisma) {
  const users = await prisma.user.findMany({ where: { role: { in: ['seller', 'admin', 'superadmin', 'store', 'manager'] } }, select: { name: true } });
  const set = new Map();
  for (const u of users) { const n = norm(u.name); if (n && n.split(' ').length >= 2) set.set(n, u.name); }
  return set;
}

// Regra pura (testável): devolve { code, regra, dica } para uma linha.
function regraDaLinha(l, ctx) {
  const cl = extrato._classe(l);
  if (cl === 'bloqueio') return { code: null, regra: 'bloqueio' };
  const doc = digits(l.contraparteDoc);
  if (doc.startsWith(GRUPO_RAIZ_CNPJ)) return { code: '10.01', regra: 'entre-lojas' };
  if (l.movimento === 'credito' && (cl === 'cartao' || cl === 'pix')) return { code: '01.01', regra: cl === 'cartao' ? 'recebimento-cartao' : 'recebimento-pix' };
  const chave = chaveFavorecido(l);
  if (chave && ctx.regras[chave]) return { natureId: ctx.regras[chave], regra: 'regra-salva' };
  if (l.movimento === 'debito' && doc.length === 14 && ctx.fornecedores.has(doc.slice(0, 8))) return { code: '03.01', regra: 'fornecedor-nfe' };
  if (l.movimento === 'debito') {
    const n = norm(l.contraparte);
    for (const [re, code] of POR_NOME) if (re.test(n)) return { code, regra: 'nome' };
    const func = ctx.funcionarios.get(n);
    if (func) return { code: '99.99', regra: null, dica: 'Funcionário: ' + func + ' (salário, vale, comissão ou adiantamento?)' };
  }
  return { code: '99.99', regra: null };
}

// Reclassifica tudo que não foi classificado à mão pelo dono.
async function classificar(prisma, { storeId } = {}) {
  await ensureSchema(prisma);
  const [nat, fornecedores, funcs, regrasRows] = await Promise.all([
    naturezas(prisma), fornecedoresNfe(prisma), funcionarios(prisma),
    prisma.$queryRawUnsafe(`SELECT "chave","natureId" FROM "FinExtratoRegra"`),
  ]);
  const ctx = { fornecedores, funcionarios: funcs, regras: Object.fromEntries(regrasRows.map((r) => [r.chave, r.natureId])) };
  const linhas = await prisma.$queryRawUnsafe(`SELECT "id","movimento","tipo","contraparte","contraparteDoc","natureId","regra","dica" FROM "FinExtratoLinha"
    WHERE COALESCE("regra",'') <> 'manual'` + (storeId ? ` AND "storeId" = $1` : ''), ...(storeId ? [storeId] : []));
  const grupos = new Map();
  for (const l of linhas) {
    const r = regraDaLinha(l, ctx);
    const natureId = r.natureId || (r.code ? nat.byCode[r.code]?.id : null) || null;
    if (natureId === (l.natureId || null) && (r.regra || null) === (l.regra || null) && (r.dica || null) === (l.dica || null)) continue;
    const k = JSON.stringify([natureId, r.regra || null, r.dica || null]);
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(l.id);
  }
  let alteradas = 0;
  for (const [k, ids] of grupos) {
    const [natureId, regra, dica] = JSON.parse(k);
    for (let i = 0; i < ids.length; i += 1000) {
      const lote = ids.slice(i, i + 1000);
      await prisma.$executeRawUnsafe(`UPDATE "FinExtratoLinha" SET "natureId" = $1, "regra" = $2, "dica" = $3, "classificadoEm" = NOW(), "classificadoPor" = 'automatico'
        WHERE "id" = ANY($4::int[])`, natureId, regra, dica, lote);
      alteradas += lote.length;
    }
  }
  return { analisadas: linhas.length, alteradas };
}

async function classificarManual(prisma, { id, natureId, sempre, actorId }) {
  await ensureSchema(prisma);
  const nat = await prisma.finNature.findUnique({ where: { id: String(natureId || '') } });
  if (!nat || !nat.analytic || !nat.active) throw new Error('Escolha uma conta analítica ativa do plano de contas');
  const [l] = await prisma.$queryRawUnsafe(`SELECT * FROM "FinExtratoLinha" WHERE "id" = $1`, Number(id));
  if (!l) throw new Error('Lançamento não encontrado');
  let aplicadas = 1;
  if (sempre) {
    const chave = chaveFavorecido(l);
    if (!chave) throw new Error('Esse lançamento não tem favorecido para guardar a regra');
    await prisma.$executeRawUnsafe(`INSERT INTO "FinExtratoRegra" ("chave","natureId","exemplo","criadoPor") VALUES ($1,$2,$3,$4)
      ON CONFLICT ("chave") DO UPDATE SET "natureId" = EXCLUDED."natureId", "criadoPor" = EXCLUDED."criadoPor", "criadoEm" = NOW()`,
    chave, nat.id, l.contraparte || l.contraparteDoc || null, actorId || null);
    // A regra vale para as linhas automáticas desse favorecido; o que o dono classificou à mão fica.
    const r = await classificar(prisma, {});
    aplicadas += r.alteradas;
  }
  await prisma.$executeRawUnsafe(`UPDATE "FinExtratoLinha" SET "natureId" = $1, "regra" = 'manual', "dica" = NULL, "classificadoPor" = $2, "classificadoEm" = NOW() WHERE "id" = $3`,
    nat.id, actorId || null, Number(id));
  return { ok: true, natureza: nat.code + ' ' + nat.name, aplicadas };
}

function periodo({ de, ate }) {
  const ini = new Date((de || '2000-01-01') + 'T00:00:00-03:00');
  const fim = new Date(new Date((ate || '2100-01-01') + 'T00:00:00-03:00').getTime() + 86400000);
  if (Number.isNaN(ini.getTime()) || Number.isNaN(fim.getTime())) throw new Error('Período inválido');
  return { ini, fim };
}

async function lancamentos(prisma, { storeId, de, ate, status, q, limit }) {
  await ensureSchema(prisma);
  const { ini, fim } = periodo({ de, ate });
  const where = [`e."dataHora" >= $1`, `e."dataHora" < $2`]; const params = [ini, fim];
  if (storeId) { params.push(storeId); where.push(`e."storeId" = $${params.length}`); }
  if (status === 'aclassificar') where.push(`(n."code" = '99.99' OR e."natureId" IS NULL) AND COALESCE(e."regra",'') <> 'bloqueio'`);
  if (q) { params.push('%' + String(q).toLowerCase() + '%'); where.push(`(lower(COALESCE(e."contraparte",'')) LIKE $${params.length} OR lower(e."tipo") LIKE $${params.length})`); }
  const lim = Math.min(Math.max(Number(limit) || 300, 1), 2000);
  const rows = await prisma.$queryRawUnsafe(`SELECT e."id", e."storeId", s."code" AS "loja", e."movimento", e."tipo", e."valorCents", e."tarifaCents", e."dataHora",
      e."contraparte", e."contraparteDoc", e."regra", e."dica", e."natureId", n."code" AS "natCode", n."name" AS "natName"
    FROM "FinExtratoLinha" e LEFT JOIN "Store" s ON s."id" = e."storeId" LEFT JOIN "FinNature" n ON n."id" = e."natureId"
    WHERE ${where.join(' AND ')} ORDER BY e."dataHora" DESC LIMIT ${lim}`, ...params);
  const [cont] = await prisma.$queryRawUnsafe(`SELECT COUNT(*)::int total, SUM(CASE WHEN n."code" = '99.99' OR e."natureId" IS NULL THEN 1 ELSE 0 END)::int aclassificar,
      SUM(CASE WHEN (n."code" = '99.99' OR e."natureId" IS NULL) AND e."movimento" = 'debito' THEN e."valorCents" ELSE 0 END)::bigint "aclassificarCents"
    FROM "FinExtratoLinha" e LEFT JOIN "FinNature" n ON n."id" = e."natureId"
    WHERE e."dataHora" >= $1 AND e."dataHora" < $2 AND COALESCE(e."regra",'') <> 'bloqueio'` + (storeId ? ` AND e."storeId" = $3` : ''), ...params.slice(0, storeId ? 3 : 2));
  return { linhas: rows, total: cont.total, aClassificar: cont.aclassificar, aClassificarCents: Number(cont.aclassificarCents || 0) };
}

// Taxas por loja tiradas do próprio extrato.
//   Pix: soma das tarifas ÷ soma do Pix recebido (a Stone mostra as duas na linha) → exata.
//   Cartão: para cada dia D com venda no cartão, o que caiu de cartão no dia D+1 ÷ o vendido em D;
//   mediana dos dias com razão entre 85% e 100% (dias fora disso têm venda lançada errada ou
//   recebimento atrasado). É estimativa e a tela diz isso.
async function taxasPorLoja(prisma, { ini, fim, storeIds }) {
  const out = {};
  if (!storeIds.length) return out;
  const linhas = await prisma.$queryRawUnsafe(`SELECT "storeId","movimento","tipo","valorCents","tarifaCents","dataHora","contraparte" FROM "FinExtratoLinha"
    WHERE "storeId" = ANY($1::text[]) AND "dataHora" >= $2 AND "dataHora" < $3`, storeIds, new Date(ini.getTime() - 40 * 86400000), new Date(fim.getTime() + 5 * 86400000));
  const vendas = await prisma.sale.findMany({
    where: { storeId: { in: storeIds }, status: 'completed', createdAt: { gte: new Date(ini.getTime() - 40 * 86400000), lt: fim }, paymentMethod: { in: ['credit_card', 'debit_card'] } },
    select: { storeId: true, totalAmount: true, createdAt: true },
  });
  for (const sid of storeIds) out[sid] = { pixPct: null, cartaoPct: null, cartaoDias: 0, pixBase: 0 };
  const pix = {}; const recebido = {}; const vendido = {};
  for (const l of linhas) {
    const cl = extrato._classe(l);
    if (cl === 'pix' && l.movimento === 'credito') { const p = (pix[l.storeId] ||= { bruto: 0, tarifa: 0 }); p.bruto += l.valorCents; p.tarifa += l.tarifaCents; }
    if (cl === 'cartao') { const k = l.storeId + '|' + DIA(l.dataHora); recebido[k] = (recebido[k] || 0) + l.valorCents; }
  }
  for (const v of vendas) { const k = v.storeId + '|' + DIA(v.createdAt); vendido[k] = (vendido[k] || 0) + Math.round((v.totalAmount || 0) * 100); }
  for (const sid of storeIds) {
    const p = pix[sid];
    if (p && p.bruto > 0) { out[sid].pixPct = p.tarifa / p.bruto; out[sid].pixBase = p.bruto; }
    const razoes = [];
    for (const [k, vend] of Object.entries(vendido)) {
      if (!k.startsWith(sid + '|') || vend <= 0) continue;
      const d = new Date(k.split('|')[1] + 'T12:00:00-03:00');
      const prox = DIA(new Date(d.getTime() + 86400000));
      const rec = recebido[sid + '|' + prox] || 0;
      const r = rec / vend;
      if (r >= 0.85 && r <= 1) razoes.push(r);
    }
    razoes.sort((a, b) => a - b);
    if (razoes.length >= 5) { out[sid].cartaoPct = 1 - razoes[Math.floor(razoes.length / 2)]; out[sid].cartaoDias = razoes.length; }
  }
  return out;
}

// Comissão de cada venda pela regra da folha (src/services/payroll): a alíquota depende do total do
// vendedor no MÊS inteiro (1% até R$ 20 mil, 2% acima; camisas S&T 4% acima de R$ 5 mil), então
// soma o mês todo de cada vendedor e reparte a comissão do mês pelas vendas, pelo valor de cada uma.
async function comissoesPelaRegra(prisma, { vendas, ini, fim }) {
  const out = new Map();
  const sellers = [...new Set(vendas.map((v) => v.sellerId).filter(Boolean))];
  if (!sellers.length) return out;
  const { computeOn } = require('./payroll/commission');
  const { SEED_COMMISSION_RULE, resolveCommissionRule } = require('./payroll/params');
  let rules = await prisma.payrollCommissionRule.findMany().catch(() => []);
  if (!rules.length) rules = [SEED_COMMISSION_RULE];
  const m0 = DIA(ini).slice(0, 7); const m1 = DIA(new Date(fim.getTime() - 1)).slice(0, 7);
  const desde = new Date(m0 + '-01T00:00:00-03:00');
  const [y, m] = m1.split('-').map(Number);
  const ate = new Date(new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10) + 'T00:00:00-03:00');
  const todas = await prisma.sale.findMany({
    where: { sellerId: { in: sellers }, status: 'completed', createdAt: { gte: desde, lt: ate } },
    select: { id: true, sellerId: true, storeId: true, status: true, totalAmount: true, createdAt: true, items: { select: { brand: true, category: true, productName: true, totalPrice: true } } },
  });
  const grupos = new Map();
  for (const v of todas) { const k = v.sellerId + '|' + MES(v.createdAt); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(v); }
  for (const [k, lista] of grupos) {
    const [sellerId, mes] = k.split('|');
    const rule = resolveCommissionRule(rules, { onDay: mes + '-15', userId: sellerId, storeId: lista[0].storeId, issuerId: null }) || SEED_COMMISSION_RULE;
    const r = computeOn(lista, rule.config || {});
    if (!r.totalCents || !r.commissionCents) continue;
    for (const v of lista) out.set(v.id, Math.round(r.commissionCents * Math.round((v.totalAmount || 0) * 100) / r.totalCents));
  }
  return out;
}

// Lucro de cada venda, por vendedor, por loja e o resultado do período.
async function lucro(prisma, { storeId, de, ate, limiteVendas }) {
  await ensureSchema(prisma);
  const { ini, fim } = periodo({ de, ate });
  if ((fim - ini) / 86400000 > 400) throw new Error('Período máximo de 400 dias');
  const stores = await prisma.store.findMany({ select: { id: true, code: true, name: true } });
  const storeById = Object.fromEntries(stores.map((s) => [s.id, s]));
  const vendas = await prisma.sale.findMany({
    where: { status: 'completed', createdAt: { gte: ini, lt: fim }, ...(storeId ? { storeId } : {}) },
    select: {
      id: true, storeId: true, sellerId: true, totalAmount: true, discount: true, tcUsed: true, paymentMethod: true, createdAt: true,
      seller: { select: { name: true } },
      commissions: { select: { amount: true } },
      items: { select: { productName: true, quantity: true, totalPrice: true, unitCost: true, product: { select: { costPrice: true } } } },
    },
    orderBy: { createdAt: 'desc' },
  });
  const storeIds = [...new Set(vendas.map((v) => v.storeId).filter(Boolean))];
  const taxas = await taxasPorLoja(prisma, { ini, fim, storeIds });
  // Loja sem base de cartão no extrato: média (mediana) das outras lojas Sports & Tennis (o contrato
  // Stone é do grupo). Baratão é outra empresa e não entra na média. A tela mostra de onde veio.
  const baseST = Object.entries(taxas).filter(([sid, t]) => t.cartaoPct != null && storeById[sid]?.code !== 'LOJA01').map(([, t]) => t.cartaoPct).sort((a, b) => a - b);
  const medST = baseST.length ? baseST[Math.floor(baseST.length / 2)] : null;
  for (const [sid, t] of Object.entries(taxas)) if (t.cartaoPct == null && medST != null) { t.cartaoPct = medST; t.cartaoOrigem = 'média das outras lojas'; }
  const comissaoPorVenda = await comissoesPelaRegra(prisma, { vendas, ini, fim });
  const c = (n) => Math.round((Number(n) || 0) * 100);
  const linhaVenda = (v) => {
    let custo = 0; let semCusto = 0;
    for (const i of v.items) {
      const uc = i.unitCost != null && i.unitCost > 0 ? i.unitCost : (i.product?.costPrice > 0 ? i.product.costPrice : null);
      if (uc == null) { semCusto += i.quantity || 1; continue; }
      custo += c(uc * (i.quantity || 1));
    }
    const receita = c(v.totalAmount);
    const t = taxas[v.storeId] || {};
    const pm = String(v.paymentMethod || '').toLowerCase();
    const pct = pm === 'pix' ? t.pixPct : (pm === 'credit_card' || pm === 'debit_card') ? t.cartaoPct : 0;
    const taxa = Math.round(receita * (pct || 0));
    const gravada = v.commissions.reduce((s, x) => s + c(x.amount), 0);
    const comissao = gravada > 0 ? gravada : (comissaoPorVenda.get(v.id) || 0);
    const lucroV = receita - custo - taxa - comissao;
    return { id: v.id, data: v.createdAt, loja: storeById[v.storeId]?.code || null, storeId: v.storeId, vendedor: v.seller?.name || '—', sellerId: v.sellerId,
      pagamento: v.paymentMethod, itens: v.items.map((i) => (i.quantity || 1) + 'x ' + i.productName).join(' · '),
      receita, custo, taxa, taxaSemBase: pct == null && (pm === 'pix' || pm === 'credit_card' || pm === 'debit_card'), comissao, lucro: lucroV, semCusto };
  };
  const linhas = vendas.map(linhaVenda);
  const somar = (chave, nome) => {
    const m = new Map();
    for (const l of linhas) {
      const k = l[chave] || '—';
      const a = m.get(k) || { chave: k, nome: nome(l), vendas: 0, receita: 0, custo: 0, taxa: 0, comissao: 0, lucro: 0, itensSemCusto: 0, vendasSemCusto: 0 };
      a.vendas++; a.receita += l.receita; a.custo += l.custo; a.taxa += l.taxa; a.comissao += l.comissao; a.lucro += l.lucro;
      a.itensSemCusto += l.semCusto; if (l.semCusto) a.vendasSemCusto++;
      m.set(k, a);
    }
    return [...m.values()].map((a) => ({ ...a, margemPct: a.receita ? Math.round((a.lucro / a.receita) * 1000) / 10 : null })).sort((x, y) => y.lucro - x.lucro);
  };
  const porVendedor = somar('sellerId', (l) => l.vendedor);
  const porLoja = somar('storeId', (l) => (l.loja || '') + ' ' + (storeById[l.storeId]?.name || ''));
  const tot = porLoja.reduce((t, a) => { for (const k of ['vendas', 'receita', 'custo', 'taxa', 'comissao', 'lucro', 'itensSemCusto', 'vendasSemCusto']) t[k] += a[k]; return t; },
    { vendas: 0, receita: 0, custo: 0, taxa: 0, comissao: 0, lucro: 0, itensSemCusto: 0, vendasSemCusto: 0 });

  // Despesas pagas no período (extrato classificado), por grupo da DRE.
  const desp = await prisma.$queryRawUnsafe(`SELECT n."dreGroup", n."code", n."name", SUM(e."valorCents")::bigint v, COUNT(*)::int q
    FROM "FinExtratoLinha" e JOIN "FinNature" n ON n."id" = e."natureId"
    WHERE e."movimento" = 'debito' AND e."dataHora" >= $1 AND e."dataHora" < $2` + (storeId ? ` AND e."storeId" = $3` : '') + `
    GROUP BY 1,2,3 ORDER BY 1,2`, ini, fim, ...(storeId ? [storeId] : []));
  const despesas = desp.map((d) => ({ grupo: d.dreGroup, code: d.code, nome: d.name, valor: -Number(d.v), qtd: d.q }));
  const NO_RESULTADO = (g) => !['FORA_DRE', 'A_CLASSIFICAR', 'CMV', 'TAXAS_MEIOS_PAGTO'].includes(g);
  const despesasNoResultado = despesas.filter((d) => NO_RESULTADO(d.grupo)).reduce((s, d) => s + d.valor, 0);
  const aClassificar = despesas.filter((d) => d.grupo === 'A_CLASSIFICAR').reduce((s, d) => s + d.valor, 0);
  const resultado = {
    receita: tot.receita, custoMercadoria: tot.custo, taxas: tot.taxa, comissoes: tot.comissao, lucroDasVendas: tot.lucro,
    despesasPagas: despesasNoResultado, saidasAClassificar: aClassificar,
    resultado: tot.lucro - despesasNoResultado,
  };
  return {
    periodo: { de: DIA(ini), ate: DIA(new Date(fim.getTime() - 1)) },
    taxas: Object.fromEntries(Object.entries(taxas).map(([sid, t]) => [storeById[sid]?.code || sid, {
      pixPct: t.pixPct == null ? null : Math.round(t.pixPct * 10000) / 100,
      cartaoPct: t.cartaoPct == null ? null : Math.round(t.cartaoPct * 10000) / 100, cartaoDias: t.cartaoDias, cartaoOrigem: t.cartaoOrigem || null,
    }])),
    total: { ...tot, margemPct: tot.receita ? Math.round((tot.lucro / tot.receita) * 1000) / 10 : null },
    porVendedor, porLoja, despesas, resultado,
    vendas: linhas.slice(0, Math.min(Number(limiteVendas) || 500, 3000)), totalVendas: linhas.length,
  };
}

// Tudo que entrou e saiu, por mês e por conta do plano.
async function fluxo(prisma, { storeId, de, ate }) {
  await ensureSchema(prisma);
  const { ini, fim } = periodo({ de, ate });
  const rows = await prisma.$queryRawUnsafe(`SELECT to_char(e."dataHora" AT TIME ZONE 'America/Fortaleza','YYYY-MM') mes, e."movimento",
      COALESCE(n."code",'—') code, COALESCE(n."name", CASE WHEN e."regra"='bloqueio' THEN 'Valor bloqueado/desbloqueado' ELSE 'Sem conta' END) nome,
      COALESCE(n."dreGroup",'') grupo, SUM(e."valorCents")::bigint v, SUM(e."tarifaCents")::bigint t, COUNT(*)::int q
    FROM "FinExtratoLinha" e LEFT JOIN "FinNature" n ON n."id" = e."natureId"
    WHERE e."dataHora" >= $1 AND e."dataHora" < $2` + (storeId ? ` AND e."storeId" = $3` : '') + `
    GROUP BY 1,2,3,4,5 ORDER BY 1,2,3`, ini, fim, ...(storeId ? [storeId] : []));
  const dinheiro = await prisma.$queryRawUnsafe(`SELECT to_char("createdAt" AT TIME ZONE 'America/Fortaleza','YYYY-MM') mes, SUM(ROUND("totalAmount"*100))::bigint v, COUNT(*)::int q
    FROM "Sale" WHERE status = 'completed' AND "paymentMethod" = 'cash' AND "createdAt" >= $1 AND "createdAt" < $2` + (storeId ? ` AND "storeId" = $3` : '') + ` GROUP BY 1 ORDER BY 1`,
  ini, fim, ...(storeId ? [storeId] : []));
  const meses = {};
  const M = (m) => (meses[m] ||= { mes: m, entradas: [], saidas: [], tarifaPix: 0, dinheiroLoja: 0, totalEntradas: 0, totalSaidas: 0 });
  for (const r of rows) {
    const m = M(r.mes); const item = { code: r.code, nome: r.nome, grupo: r.grupo, valor: Number(r.v), qtd: r.q };
    if (r.movimento === 'credito') { m.entradas.push(item); m.totalEntradas += item.valor; m.tarifaPix += Number(r.t || 0); }
    else { m.saidas.push(item); m.totalSaidas += item.valor; }
  }
  for (const d of dinheiro) { M(d.mes).dinheiroLoja = Number(d.v); }
  return { meses: Object.values(meses).sort((a, b) => a.mes.localeCompare(b.mes)) };
}

async function regras(prisma) {
  await ensureSchema(prisma);
  return prisma.$queryRawUnsafe(`SELECT r."id", r."chave", r."exemplo", r."criadoEm", n."code", n."name" FROM "FinExtratoRegra" r LEFT JOIN "FinNature" n ON n."id" = r."natureId" ORDER BY r."criadoEm" DESC`);
}

module.exports = { ensureSchema, classificar, classificarManual, lancamentos, lucro, fluxo, regras, regraDaLinha, chaveFavorecido, _norm: norm };
