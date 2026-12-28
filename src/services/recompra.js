'use strict';

// Recompra (dono 14/12/2026).
// Toda compra vinculada a um cadastro abre um prazo de 60 dias, contado a partir do
// dia seguinte. Se o mesmo vendedor vender de novo para o mesmo cliente dentro do
// prazo, essa venda é a RECOMPRA: paga 3% e fecha o ciclo. A compra seguinte abre
// um ciclo novo. Prazo vencido sem compra: a próxima venda volta a ser compra.
//
// Nada é gravado: o ciclo é recalculado a partir das vendas (venda cancelada não conta).
// Carteira = vendedor + cliente (o cliente é o principal ativo do vendedor).

const TZ_OFFSET_MS = 3 * 3600000; // America/Fortaleza, UTC-3 fixo

function config() {
  const pct = Number(process.env.RECOMPRA_PCT);
  const days = Number(process.env.RECOMPRA_DIAS);
  return {
    pct: pct > 0 ? pct : 3,
    days: days > 0 ? Math.round(days) : 60,
    // Dia em que a regra passou a valer: só venda desse dia em diante paga recompra.
    startDay: /^\d{4}-\d{2}-\d{2}$/.test(process.env.RECOMPRA_INICIO || '') ? process.env.RECOMPRA_INICIO : '2026-12-14',
    // Dono 14/12/2026: "As vendas para trás não valem." Só compra do dia de início em diante abre
    // prazo. RECOMPRA_CONTA_ANTES=1 faria a última compra anterior também abrir (não usar sem ordem).
    countBefore: process.env.RECOMPRA_CONTA_ANTES === '1',
  };
}

const dayKey = (date) => new Date(new Date(date).getTime() - TZ_OFFSET_MS).toISOString().slice(0, 10);
function addDays(day, n) {
  const d = new Date(day + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const diffDays = (from, to) => Math.round((new Date(to + 'T12:00:00Z') - new Date(from + 'T12:00:00Z')) / 86400000);
const keyOf = (sale) => sale.sellerId + '|' + sale.customerUserId;

// sales: [{ id, sellerId, customerUserId, createdAt, status, totalAmount }]
// Devolve o tipo de cada venda e o ciclo aberto de cada carteira (vendedor + cliente).
function classify(sales, cfg = config()) {
  const groups = new Map();
  for (const sale of sales || []) {
    if (!sale || !sale.customerUserId || !sale.sellerId) continue;
    // Só venda paga entra no ciclo (o mesmo status que o contracheque confirma): PIX gerado e
    // não pago não abre prazo nem fecha ciclo.
    if (String(sale.status || 'completed').toLowerCase() !== 'completed') continue;
    if (!groups.has(keyOf(sale))) groups.set(keyOf(sale), []);
    groups.get(keyOf(sale)).push(sale);
  }
  const bySale = new Map();
  const cycles = new Map();
  const windows = []; // cada prazo aberto (seção 22: taxa de recompra da carteira)
  for (const [key, list] of groups) {
    list.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt) || String(a.id).localeCompare(String(b.id)));
    let anchor = null;
    let recompras = 0;
    let lastRecompraDay = null;
    for (const sale of list) {
      const day = dayKey(sale.createdAt);
      const anchored = { saleId: sale.id, day, deadline: addDays(day, cfg.days), amount: Number(sale.totalAmount) || 0 };
      if (day < cfg.startDay) {
        // Antes do início da regra não existe recompra: a última compra só abre o prazo.
        bySale.set(sale.id, 'COMPRA');
        anchor = cfg.countBefore ? anchored : null;
        if (anchor) windows.push(Object.assign(anchored, { sellerId: sale.sellerId, customerUserId: sale.customerUserId, recompraDay: null }));
        continue;
      }
      if (anchor && day === anchor.day) { bySale.set(sale.id, 'COMPRA'); continue; } // mesmo dia: o prazo começa amanhã
      if (anchor && day > anchor.day && day <= anchor.deadline) {
        bySale.set(sale.id, 'RECOMPRA');
        recompras += 1; lastRecompraDay = day;
        anchor.recompraDay = day;
        anchor = null; // ciclo fechado; a próxima venda é compra de novo
        continue;
      }
      bySale.set(sale.id, 'COMPRA');
      anchor = anchored;
      windows.push(Object.assign(anchored, { sellerId: sale.sellerId, customerUserId: sale.customerUserId, recompraDay: null }));
    }
    const last = list[list.length - 1];
    cycles.set(key, { sellerId: last.sellerId, customerUserId: last.customerUserId, open: anchor,
      recompras, lastRecompraDay, purchases: list.length, lastPurchaseDay: dayKey(last.createdAt) });
  }
  return { bySale, cycles, windows };
}

// Busca só o que o cálculo precisa. Antes do início basta olhar o prazo para trás.
async function loadSales(prisma, { sellerIds, customerUserIds } = {}, cfg = config()) {
  const since = new Date((cfg.countBefore ? addDays(cfg.startDay, -cfg.days - 1) : cfg.startDay) + 'T03:00:00Z');
  const where = { customerUserId: { not: null }, status: 'completed', createdAt: { gte: since } };
  if (sellerIds) where.sellerId = { in: [...new Set(sellerIds)] };
  if (customerUserIds) where.customerUserId = { in: [...new Set(customerUserIds)] };
  return prisma.sale.findMany({ where, orderBy: { createdAt: 'asc' },
    select: { id: true, sellerId: true, customerUserId: true, createdAt: true, status: true, totalAmount: true, storeId: true } });
}

// Uma leitura só para a rede inteira, guardada por 1 minuto: o ranking recarrega a toda hora.
let cache = { at: 0, key: '', ids: null };
async function recompraSaleIds(prisma, sellerIds, cfg = config()) {
  if (sellerIds && !sellerIds.length) return new Set();
  const key = JSON.stringify(cfg);
  if (!cache.ids || cache.key !== key || Date.now() - cache.at > 60000) {
    const { bySale } = classify(await loadSales(prisma, {}, cfg), cfg);
    cache = { at: Date.now(), key, ids: new Set([...bySale].filter(([, kind]) => kind === 'RECOMPRA').map(([id]) => id)) };
  }
  return cache.ids;
}

// Carteira do vendedor: quem está no prazo (apto à recompra), quem venceu e o que já virou recompra.
async function wallet(prisma, sellerId, { now = new Date(), cfg = config(), preloaded = null, withClients = true } = {}) {
  const sales = preloaded ? preloaded.filter((s) => s.sellerId === sellerId) : await loadSales(prisma, { sellerIds: [sellerId] }, cfg);
  const { bySale, cycles } = classify(sales, cfg);
  const today = dayKey(now);
  const month = today.slice(0, 7);
  const customerIds = [...new Set([...cycles.values()].map((c) => c.customerUserId))];
  const users = withClients && customerIds.length ? await prisma.user.findMany({ where: { id: { in: customerIds } }, select: { id: true, name: true, phone: true } }) : [];
  const userById = new Map(users.map((u) => [u.id, u]));
  const clients = [];
  for (const c of cycles.values()) {
    const u = userById.get(c.customerUserId);
    const open = c.open;
    if (!open && !c.recompras) continue; // sem prazo aberto e sem recompra: nada a mostrar
    // "Apto" começa no dia seguinte à compra e vai até o último dia do prazo.
    const status = !open ? 'RECOMPROU' : today > open.deadline ? 'VENCIDO' : 'APTO';
    clients.push({
      customerUserId: c.customerUserId, name: (u && u.name) || 'Cliente', phone: (u && u.phone) || null, status,
      purchaseDay: open ? open.day : c.lastPurchaseDay, deadline: open ? open.deadline : null,
      daysLeft: open && status === 'APTO' ? diffDays(today, open.deadline) : null,
      lastAmount: open ? open.amount : null, recompras: c.recompras, lastRecompraDay: c.lastRecompraDay, purchases: c.purchases,
    });
  }
  const order = { APTO: 0, VENCIDO: 1, RECOMPROU: 2 };
  clients.sort((a, b) => order[a.status] - order[b.status]
    || (a.status === 'APTO' ? a.daysLeft - b.daysLeft : String(b.purchaseDay).localeCompare(String(a.purchaseDay)))
    || a.name.localeCompare(b.name, 'pt-BR'));
  const monthRecompras = sales.filter((s) => bySale.get(s.id) === 'RECOMPRA' && dayKey(s.createdAt).slice(0, 7) === month);
  const amount = monthRecompras.reduce((sum, s) => sum + (Number(s.totalAmount) || 0), 0);
  const aptos = clients.filter((c) => c.status === 'APTO');
  return {
    rule: { pct: cfg.pct, days: cfg.days, startDay: cfg.startDay },
    summary: {
      clients: clients.length, aptos: aptos.length, ending7: aptos.filter((c) => c.daysLeft <= 7).length,
      vencidos: clients.filter((c) => c.status === 'VENCIDO').length,
      monthRecompras: monthRecompras.length, monthAmount: Math.round(amount * 100) / 100,
      monthCommission: Math.round(amount * cfg.pct) / 100,
    },
    clients: withClients ? clients : undefined,
  };
}

module.exports = { config, classify, loadSales, recompraSaleIds, wallet, dayKey, addDays, diffDays };
