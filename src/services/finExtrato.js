'use strict';
// =====================================================================
// Extrato da conta Stone de cada loja × vendas do TenisCash (dono 29/12/2026:
// "Esse extrato tem que ir para a loja certa... comparar com as vendas da loja e ver o que
// está sendo descontado de maquineta").
//
// - Importa o CSV que o app/portal Stone exporta (colunas Movimentação, Tipo, Valor, Saldo antes,
//   Saldo depois, Tarifa, Data, ..., Destino Documento, Destino Conta, Origem ...).
// - A loja sai do CNPJ do titular da conta (crédito = Destino, débito = Origem) → FiscalIssuer → Store.
//   CNPJ que não casa com loja nenhuma: o arquivo é recusado (não se chuta loja).
// - Reimportar o mesmo extrato não duplica (hash de cada linha + nº da ocorrência no arquivo).
// - Conciliação: vendas do sistema por forma de pagamento × o que entrou na conta.
//   Pix: a Stone mostra o valor cheio e a tarifa em cada linha → taxa exata.
//   Cartão: a Stone deposita o LÍQUIDO (já sem a taxa), em D+1 ou depois → taxa = vendas no cartão
//   − cartão recebido, só como estimativa do período (o começo e o fim do período ficam desalinhados).
// =====================================================================
const crypto = require('crypto');

let schemaOk = false;
async function ensureSchema(prisma) {
  if (schemaOk) return;
  await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "FinExtratoLinha" (
    "id" SERIAL PRIMARY KEY,
    "hash" TEXT NOT NULL UNIQUE,
    "storeId" TEXT NOT NULL,
    "cnpj" TEXT NOT NULL,
    "conta" TEXT,
    "movimento" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "valorCents" INTEGER NOT NULL,
    "tarifaCents" INTEGER NOT NULL DEFAULT 0,
    "dataHora" TIMESTAMPTZ NOT NULL,
    "situacao" TEXT,
    "contraparte" TEXT,
    "contraparteDoc" TEXT,
    "contraparteBanco" TEXT,
    "importadoEm" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "importadoPor" TEXT
  )`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "FinExtratoLinha_store_data" ON "FinExtratoLinha" ("storeId","dataHora")`);
  schemaOk = true;
}

function parseLinha(l) {
  const out = []; let c = ''; let q = false;
  for (let i = 0; i < l.length; i++) {
    const ch = l[i];
    if (ch === '"') { if (q && l[i + 1] === '"') { c += '"'; i++; } else q = !q; continue; }
    if (ch === ',' && !q) { out.push(c); c = ''; continue; }
    c += ch;
  }
  out.push(c);
  return out;
}
function cents(s) {
  const t = String(s || '').trim();
  if (!t || /gr[aá]t/i.test(t)) return 0;
  const n = Number(t.replace(/R\$\s?/, '').replace(/\s/g, '').replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}
const digits = (s) => String(s || '').replace(/\D/g, '');
// "29/12/2026 08:14" + "08:14:45.250" → Date (horário de João Pessoa, UTC-3)
function dataHora(d, h) {
  const m = String(d || '').match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return null;
  const hm = String(h || '').match(/(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?/) || String(d).match(/(\d{2}):(\d{2})/) || [];
  const iso = `${m[3]}-${m[2]}-${m[1]}T${hm[1] || '00'}:${hm[2] || '00'}:${hm[3] || '00'}.${(hm[4] || '0').padEnd(3, '0')}-03:00`;
  const dt = new Date(iso);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function lerCsv(texto) {
  const linhas = String(texto || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (linhas.length < 2) throw new Error('Arquivo vazio');
  const H = parseLinha(linhas[0]).map((h) => h.trim());
  const need = ['Movimentação', 'Tipo', 'Valor', 'Data'];
  if (!need.every((k) => H.includes(k))) throw new Error('Não parece extrato da Stone (faltam colunas Movimentação/Tipo/Valor/Data)');
  const vistas = {};
  return linhas.slice(1).map((l) => {
    const v = parseLinha(l); const r = {};
    H.forEach((h, i) => { r[h] = (v[i] || '').trim(); });
    const credito = /cr[eé]dito/i.test(r['Movimentação']);
    // titular = quem recebe no crédito, quem paga no débito
    const tit = credito ? { doc: r['Destino Documento'], conta: r['Destino Conta'] } : { doc: r['Origem Documento'], conta: r['Origem Conta'] };
    const contra = credito
      ? { nome: r['Origem'], doc: r['Origem Documento'], banco: r['Origem Instituição'] }
      : { nome: r['Destino'], doc: r['Destino Documento'], banco: r['Destino Instituição'] };
    vistas[l] = (vistas[l] || 0) + 1;
    return {
      hash: crypto.createHash('sha256').update(l + '#' + vistas[l]).digest('hex'),
      cnpj: digits(tit.doc),
      conta: tit.conta && !/desconhecido/i.test(tit.conta) ? tit.conta : null,
      movimento: credito ? 'credito' : 'debito',
      tipo: r['Tipo'],
      valorCents: cents(r['Valor']),
      tarifaCents: cents(r['Tarifa']),
      dataHora: dataHora(r['Data'], r['Horário']),
      situacao: r['Situação'] || null,
      contraparte: contra.nome && !/desconhecido/i.test(contra.nome) ? contra.nome : null,
      contraparteDoc: contra.doc && !/desconhecido/i.test(contra.doc) ? contra.doc : null,
      contraparteBanco: contra.banco && !/desconhecido/i.test(contra.banco) ? contra.banco : null,
    };
  }).filter((x) => x.dataHora);
}

async function lojaPorCnpj(prisma, cnpj) {
  if (cnpj.length !== 14) return null;
  const issuers = await prisma.fiscalIssuer.findMany({ select: { id: true, cnpj: true } });
  const iss = issuers.find((i) => digits(i.cnpj) === cnpj);
  if (!iss) return null;
  return prisma.store.findFirst({ where: { fiscalIssuerId: iss.id }, select: { id: true, code: true, name: true } });
}

async function importar(prisma, texto, actorId) {
  await ensureSchema(prisma);
  const linhas = lerCsv(texto);
  if (!linhas.length) throw new Error('Nenhuma linha com data no arquivo');
  // titular mais frequente (todas as linhas de um extrato são da mesma conta)
  const cont = {};
  linhas.forEach((l) => { if (l.cnpj.length === 14) cont[l.cnpj] = (cont[l.cnpj] || 0) + 1; });
  const cnpj = Object.entries(cont).sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!cnpj) throw new Error('Não achei o CNPJ do titular da conta no extrato');
  const loja = await lojaPorCnpj(prisma, cnpj);
  if (!loja) throw new Error(`O CNPJ ${cnpj} do extrato não é de nenhuma loja cadastrada`);
  const conta = linhas.find((l) => l.cnpj === cnpj && l.conta)?.conta || null;
  let novas = 0;
  const COLS = 14;
  for (let i = 0; i < linhas.length; i += 400) {
    const lote = linhas.slice(i, i + 400);
    const params = []; const vals = [];
    lote.forEach((l, j) => {
      vals.push('(' + Array.from({ length: COLS }, (_, k) => '$' + (j * COLS + k + 1)).join(',') + ')');
      params.push(l.hash, loja.id, cnpj, conta, l.movimento, l.tipo, l.valorCents, l.tarifaCents, l.dataHora, l.situacao, l.contraparte, l.contraparteDoc, l.contraparteBanco, actorId || null);
    });
    const r = await prisma.$queryRawUnsafe(`INSERT INTO "FinExtratoLinha" ("hash","storeId","cnpj","conta","movimento","tipo","valorCents","tarifaCents","dataHora","situacao","contraparte","contraparteDoc","contraparteBanco","importadoPor")
      VALUES ${vals.join(',')} ON CONFLICT ("hash") DO NOTHING RETURNING "id"`, ...params);
    novas += r.length;
  }
  const ds = linhas.map((l) => l.dataHora.getTime());
  return { loja, cnpj, conta, linhas: linhas.length, novas, repetidas: linhas.length - novas, de: new Date(Math.min(...ds)), ate: new Date(Math.max(...ds)) };
}

async function contas(prisma) {
  await ensureSchema(prisma);
  const rows = await prisma.$queryRawUnsafe(`SELECT e."storeId", s."code", s."name", MAX(e."cnpj") cnpj, MAX(e."conta") conta, COUNT(*)::int linhas,
      MIN(e."dataHora") de, MAX(e."dataHora") ate FROM "FinExtratoLinha" e LEFT JOIN "Store" s ON s."id" = e."storeId" GROUP BY 1,2,3 ORDER BY s."code"`);
  return rows;
}

// Classificação das linhas do extrato
function classe(l) {
  const t = String(l.tipo || '').toLowerCase();
  if (/bloquead|desbloquead/.test(t)) return 'bloqueio';
  if (l.movimento === 'credito') {
    if (t.includes('recebível de cartão') || t.includes('recebivel de cartao')) return 'cartao';
    if (t.includes('transferência entre contas stone') || t.includes('transferencia entre contas stone')) {
      return /stone principal/i.test(l.contraparte || '') ? 'cartao' : 'entrada_outra';
    }
    if (t === 'transação' || t === 'transacao' || t === 'pix') return 'pix';
    return 'entrada_outra';
  }
  return 'saida';
}

const DIA = (d) => new Date(new Date(d).getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);

async function conciliacao(prisma, { storeId, de, ate }) {
  await ensureSchema(prisma);
  if (!storeId) throw new Error('Escolha a loja');
  const ini = new Date((de || '2000-01-01') + 'T00:00:00-03:00');
  const fim = new Date(new Date((ate || '2100-01-01') + 'T00:00:00-03:00').getTime() + 86400000);
  const linhas = await prisma.$queryRawUnsafe(`SELECT "movimento","tipo","valorCents","tarifaCents","dataHora","contraparte" FROM "FinExtratoLinha"
    WHERE "storeId" = $1 AND "dataHora" >= $2 AND "dataHora" < $3 ORDER BY "dataHora"`, storeId, ini, fim);
  const vendas = await prisma.sale.findMany({
    where: { storeId, status: 'completed', createdAt: { gte: ini, lt: fim } },
    select: { totalAmount: true, paymentMethod: true, createdAt: true },
  });
  const dias = {};
  const D = (k) => (dias[k] = dias[k] || { dia: k, vendas: { pix: 0, credito: 0, debito: 0, dinheiro: 0, outros: 0, total: 0, qtd: 0 }, conta: { pixBruto: 0, pixTarifa: 0, cartaoLiquido: 0, outrasEntradas: 0, saidas: 0 } });
  for (const v of vendas) {
    const c = Math.round((v.totalAmount || 0) * 100); const d = D(DIA(v.createdAt)).vendas;
    const pm = String(v.paymentMethod || '').toLowerCase();
    const k = pm === 'pix' ? 'pix' : pm === 'credit_card' ? 'credito' : pm === 'debit_card' ? 'debito' : pm === 'cash' ? 'dinheiro' : 'outros';
    d[k] += c; d.total += c; d.qtd++;
  }
  for (const l of linhas) {
    const d = D(DIA(l.dataHora)).conta; const cl = classe(l);
    if (cl === 'pix') { d.pixBruto += l.valorCents; d.pixTarifa += l.tarifaCents; }
    else if (cl === 'cartao') d.cartaoLiquido += l.valorCents;
    else if (cl === 'entrada_outra') d.outrasEntradas += l.valorCents;
    else if (cl === 'saida') d.saidas += l.valorCents;
  }
  const lista = Object.values(dias).sort((a, b) => a.dia.localeCompare(b.dia));
  const tot = lista.reduce((t, x) => {
    for (const k of Object.keys(x.vendas)) t.vendas[k] = (t.vendas[k] || 0) + x.vendas[k];
    for (const k of Object.keys(x.conta)) t.conta[k] = (t.conta[k] || 0) + x.conta[k];
    return t;
  }, { vendas: {}, conta: {} });
  const cartaoVendido = (tot.vendas.credito || 0) + (tot.vendas.debito || 0);
  const pct = (a, b) => (b ? Math.round((a / b) * 10000) / 100 : null);
  const resumo = {
    pix: { vendidoNoSistema: tot.vendas.pix || 0, recebidoNaConta: tot.conta.pixBruto || 0, tarifa: tot.conta.pixTarifa || 0, taxaPct: pct(tot.conta.pixTarifa || 0, tot.conta.pixBruto || 0) },
    cartao: {
      vendidoNoSistema: cartaoVendido, credito: tot.vendas.credito || 0, debito: tot.vendas.debito || 0,
      recebidoLiquido: tot.conta.cartaoLiquido || 0,
      descontadoEstimado: cartaoVendido ? cartaoVendido - (tot.conta.cartaoLiquido || 0) : null,
      taxaEstimadaPct: cartaoVendido ? pct(cartaoVendido - (tot.conta.cartaoLiquido || 0), cartaoVendido) : null,
    },
    dinheiro: tot.vendas.dinheiro || 0, outros: tot.vendas.outros || 0, vendasTotal: tot.vendas.total || 0, vendasQtd: tot.vendas.qtd || 0,
    saidas: tot.conta.saidas || 0, outrasEntradas: tot.conta.outrasEntradas || 0,
    extratoDe: linhas.length ? DIA(linhas[0].dataHora) : null, extratoAte: linhas.length ? DIA(linhas[linhas.length - 1].dataHora) : null,
  };
  return { resumo, dias: lista };
}

module.exports = { ensureSchema, lerCsv, importar, contas, conciliacao, _classe: classe };
