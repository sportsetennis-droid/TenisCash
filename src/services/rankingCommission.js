// Projeções do ranking; não cria lançamentos nem altera comissões já pagas.
const money = value => Math.round((Number(value) || 0) * 100) / 100;
const cents = value => Math.round((Number(value) || 0) * 100);
const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const monthKey = date => new Date(new Date(date).getTime() - 3 * 3600000).toISOString().slice(0, 7);

function isSportsClothing(item) {
  const brand = normalize(item.brand || item.product?.brand);
  const category = normalize(item.category || item.product?.category);
  return ['sportstennis', 'sportsandtennis', 'sportsetennis'].includes(brand)
    && ['roupa', 'roupas', 'vestuario', 'vestuarios', 'vestuarioesportivo'].includes(category);
}

// Campanha de meias (dono 15/11/2026): meia e meião de QUALQUER marca contam.
// Reconhece pelo nome do item vendido ("Meia Lupo...", "KIT MEIAO...", "MEIÃO
// UMBRO") ou pela categoria Meia/Meias. Soquete/outro nome não entra.
const fold = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function isSock(item) {
  const name = fold(item.productName || item.product?.name);
  const category = normalize(item.category || item.product?.category);
  if (/(^|[^a-z])meias? ?-?(manga|mangas|estacao|lua|idade|noite|hora|duzia)([^a-z]|$)/.test(name)) return false; // "camiseta meia manga" não é meia
  return /(^|[^a-z])mei(a|as|ao|oes)([^a-z]|$)/.test(name) || ['meia', 'meias', 'meiao', 'meioes'].includes(category);
}

// Valor da venda que cabe aos itens escolhidos, já com o desconto da venda rateado.
function allocatedCents(sale, predicate) {
  const items = sale.items || [];
  const gross = items.reduce((sum, item) => sum + Math.max(0, cents(item.totalPrice)), 0);
  const part = items.filter(predicate).reduce((sum, item) => sum + Math.max(0, cents(item.totalPrice)), 0);
  return gross ? Math.round(Math.max(0, cents(sale.totalAmount)) * part / gross) : 0;
}

function clothingCents(sale) {
  const items = sale.items || [];
  const gross = items.reduce((sum, item) => sum + Math.max(0, cents(item.totalPrice)), 0);
  const clothing = items.filter(isSportsClothing).reduce((sum, item) => sum + Math.max(0, cents(item.totalPrice)), 0);
  // Rateia descontos da venda proporcionalmente entre roupas e demais itens.
  return gross ? Math.round(Math.max(0, cents(sale.totalAmount)) * clothing / gross) : 0;
}

function commissionWindow(start, end) {
  const first = monthKey(start);
  const last = monthKey(new Date(new Date(end).getTime() - 1));
  const [year, month] = last.split('-').map(Number);
  return { start: new Date(`${first}-01T00:00:00-03:00`), end: new Date(Date.UTC(year, month, 1, 3)) };
}

// recompraSaleIds/recompraPct: vendas de recompra (services/recompra.js) pagam o percentual próprio,
// salvo a parte de roupa S&T que já estiver a 4%.
function calculateRankingCommissions(sales, { start, end, storeId = null, recompraSaleIds = null, recompraPct = 3 }) {
  const recompraRate = Number(recompraPct) / 100;
  const recompra = new Map();
  const sellers = new Map();
  const clothingItems = new Map();
  const socks = new Map();
  for (const sale of sales) {
    if (sale.status === 'canceled') continue;
    const key = monthKey(sale.createdAt);
    if (!sellers.has(sale.sellerId)) sellers.set(sale.sellerId, new Map());
    const months = sellers.get(sale.sellerId);
    if (!months.has(key)) months.set(key, { month: key, total: 0, clothing: 0, selected: 0, selectedClothing: 0, recompra: 0, recompraClothing: 0 });
    const row = months.get(key);
    const total = Math.max(0, cents(sale.totalAmount));
    const clothing = clothingCents(sale);
    row.total += total;
    row.clothing += clothing;
    if (new Date(sale.createdAt) >= start && new Date(sale.createdAt) < end && (!storeId || sale.storeId === storeId)) {
      row.selected += total;
      row.selectedClothing += clothing;
      if (recompraSaleIds && recompraSaleIds.has(sale.id)) {
        row.recompra += total;
        row.recompraClothing += clothing;
        if (!recompra.has(sale.sellerId)) recompra.set(sale.sellerId, { count: 0, cents: 0, clothingCents: 0 });
        const acc = recompra.get(sale.sellerId);
        acc.count += 1; acc.cents += total; acc.clothingCents += clothing;
      }
      const selectedItems = (sale.items || []).filter(isSportsClothing);
      const grossClothing = selectedItems.reduce((sum, item) => sum + Math.max(0, cents(item.totalPrice)), 0);
      let cumulative = 0, allocated = 0;
      if (!clothingItems.has(sale.sellerId)) clothingItems.set(sale.sellerId, []);
      for (const item of selectedItems) {
        cumulative += Math.max(0, cents(item.totalPrice));
        const nextAllocated = grossClothing ? Math.round(clothing * cumulative / grossClothing) : 0;
        clothingItems.get(sale.sellerId).push({ saleId: sale.id, itemId: item.id,
          date: sale.createdAt, productName: item.productName || item.product?.name || 'Vestuário Sports & Tennis',
          quantity: Math.max(0, Number(item.quantity) || 0) || 1, amount: (nextAllocated - allocated) / 100 });
        allocated = nextAllocated;
      }
      const sockItems = (sale.items || []).filter(isSock);
      if (sockItems.length) {
        if (!socks.has(sale.sellerId)) socks.set(sale.sellerId, { quantity: 0, cents: 0, items: [] });
        const acc = socks.get(sale.sellerId);
        const sockTotal = allocatedCents(sale, isSock);
        const grossSocks = sockItems.reduce((sum, item) => sum + Math.max(0, cents(item.totalPrice)), 0);
        let sockCumulative = 0, sockAllocated = 0;
        for (const item of sockItems) {
          sockCumulative += Math.max(0, cents(item.totalPrice));
          const next = grossSocks ? Math.round(sockTotal * sockCumulative / grossSocks) : 0;
          const quantity = Math.max(0, Number(item.quantity) || 0) || 1;
          acc.quantity += quantity;
          acc.items.push({ saleId: sale.id, itemId: item.id, date: sale.createdAt,
            productName: item.productName || item.product?.name || 'Meia', quantity, amount: (next - sockAllocated) / 100 });
          sockAllocated = next;
        }
        acc.cents += sockTotal;
      }
    }
  }
  const result = new Map();
  for (const [sellerId, months] of sellers) {
    let total = 0, clothing = 0, earned = 0;
    const targets = [];
    for (const row of months.values()) {
      const generalReached = row.total >= 5000000;
      const clothingReached = row.clothing >= 2000000;
      const rate = generalReached ? 0.02 : 0.01;
      total += row.selected;
      clothing += row.selectedClothing;
      earned += Math.round((row.selected - row.selectedClothing) * rate
        + row.selectedClothing * (clothingReached ? 0.04 : rate));
      // Recompra: sobe a venda até o percentual da recompra; o que já paga mais não muda.
      earned += Math.round((row.recompra - row.recompraClothing) * Math.max(0, recompraRate - rate)
        + row.recompraClothing * Math.max(0, recompraRate - (clothingReached ? 0.04 : rate)));
      targets.push({ month: row.month, salesAmount: row.total / 100, clothingAmount: row.clothing / 100,
        generalReached, clothingReached, generalRate: generalReached ? 2 : 1,
        remainingGeneral: Math.max(0, 5000000 - row.total) / 100,
        remainingClothing: Math.max(0, 2000000 - row.clothing) / 100 });
    }
    const rec = recompra.get(sellerId) || { count: 0, cents: 0, clothingCents: 0 };
    const recGeneral = rec.cents - rec.clothingCents;
    result.set(sellerId, { recompraCount: rec.count, recompraSalesAmount: rec.cents / 100, recompraPct: Number(recompraPct),
      recompraAmount: money(rec.cents / 100 * recompraRate),
      baseAmount: money(total / 100 * 0.01), at50kAmount: money(total / 100 * 0.02),
      clothingSalesAmount: clothing / 100,
      clothingQuantity: (clothingItems.get(sellerId) || []).reduce((sum, item) => sum + item.quantity, 0), clothingBaseAmount: money(clothing / 100 * 0.01), at20kClothingAmount: money(clothing / 100 * 0.04),
      totalAt1Percent: money((total + rec.cents * Math.max(0, recompraRate * 100 - 1)) / 100 * 0.01),
      totalAt2And4Percent: Math.round((total - clothing) * 0.02 + clothing * 0.04
        + recGeneral * Math.max(0, recompraRate - 0.02) + rec.clothingCents * Math.max(0, recompraRate - 0.04)) / 100,
      earnedAmount: earned / 100, clothingItems: (clothingItems.get(sellerId) || []).sort((a, b) => new Date(b.date) - new Date(a.date)),
      months: targets.sort((a, b) => a.month.localeCompare(b.month)),
      socksQuantity: socks.get(sellerId)?.quantity || 0, socksAmount: (socks.get(sellerId)?.cents || 0) / 100,
      socksItems: (socks.get(sellerId)?.items || []).sort((a, b) => new Date(b.date) - new Date(a.date)) });
  }
  return result;
}

module.exports = { isSock, isSportsClothing, clothingCents, commissionWindow, calculateRankingCommissions };
