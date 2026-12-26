'use strict';
// Monitor da baixa de estoque nas vendas (dono 29/11/2026: "veja se os outros produtos
// estão sendo dado baixa no estoque normalmente").
// Só LÊ o banco. De hora em hora confere as vendas dos últimos 7 dias:
//  - todo item vendido na loja tem o movimento de baixa (StoreStockMovement 'sale'/'exchange_sale');
//  - quantas baixas deixaram a loja NEGATIVA (vendeu onde a peça não estava bipada,
//    ex.: veio de outra loja sem transferência registrada);
//  - pedidos do site com a baixa do pedido Nuvemshop.
// Resultado em /api/health -> baixaVendas. Desliga com BAIXA_VENDAS_MONITOR=0.

const DIAS = 7;
const state = { lastRunAt: null, lastError: null, lastResult: null };
const n = (v) => Number(v || 0);

async function conferirBaixaVendas(db) {
  const desde = new Date(Date.now() - DIAS * 24 * 60 * 60 * 1000);

  const porLoja = await db.$queryRaw`
    SELECT st.code AS loja,
           COUNT(si.id) AS itens,
           COALESCE(SUM(si.quantity), 0) AS unidades,
           COUNT(si.id) FILTER (WHERE m.id IS NOT NULL) AS "comBaixa",
           COUNT(si.id) FILTER (WHERE m.id IS NULL) AS "semBaixa",
           COUNT(si.id) FILTER (WHERE m."stockAfter" < 0) AS "ficouNegativo"
      FROM "Sale" s
      JOIN "SaleItem" si ON si."saleId" = s.id
      LEFT JOIN "Store" st ON st.id = s."storeId"
      LEFT JOIN LATERAL (
        SELECT mv.id, mv."stockAfter" FROM "StoreStockMovement" mv
         WHERE mv."saleItemId" = si.id AND mv.type IN ('sale', 'exchange_sale')
         ORDER BY mv."createdAt" ASC LIMIT 1
      ) m ON true
     WHERE s.status = 'completed' AND s."storeId" IS NOT NULL AND s."createdAt" >= ${desde}
     GROUP BY st.code
     ORDER BY st.code`;

  const semBaixa = await db.$queryRaw`
    SELECT to_char((s."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Fortaleza', 'DD/MM HH24:MI') AS quando,
           st.code AS loja, si."productName" AS produto, si.size AS tamanho, si.quantity AS qtd,
           (si."productSizeId" IS NULL) AS "semVariante"
      FROM "Sale" s
      JOIN "SaleItem" si ON si."saleId" = s.id
      LEFT JOIN "Store" st ON st.id = s."storeId"
     WHERE s.status = 'completed' AND s."storeId" IS NOT NULL AND s."createdAt" >= ${desde}
       AND NOT EXISTS (SELECT 1 FROM "StoreStockMovement" mv
                        WHERE mv."saleItemId" = si.id AND mv.type IN ('sale', 'exchange_sale'))
     ORDER BY s."createdAt" DESC
     LIMIT 30`;

  const negativos = await db.$queryRaw`
    SELECT to_char((mv."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Fortaleza', 'DD/MM HH24:MI') AS quando,
           st.code AS loja, si."productName" AS produto, si.size AS tamanho,
           mv."stockBefore" AS antes, mv."stockAfter" AS depois,
           (SELECT COALESCE(SUM(ss.stock), 0) FROM "StoreStock" ss WHERE ss."productSizeId" = mv."productSizeId") AS "saldoRedeAgora",
           (SELECT ss.stock FROM "StoreStock" ss WHERE ss."productSizeId" = mv."productSizeId" AND ss."storeId" = mv."storeId") AS "saldoLojaAgora"
      FROM "StoreStockMovement" mv
      JOIN "SaleItem" si ON si.id = mv."saleItemId"
      LEFT JOIN "Store" st ON st.id = mv."storeId"
     WHERE mv.type IN ('sale', 'exchange_sale') AND mv."stockAfter" < 0 AND mv."createdAt" >= ${desde}
     ORDER BY mv."createdAt" DESC
     LIMIT 40`;

  const [site] = await db.$queryRaw`
    SELECT (SELECT COUNT(*) FROM "Sale" s WHERE s."storeId" IS NULL AND s.status = 'completed' AND s."createdAt" >= ${desde}) AS "vendasSemLoja",
           (SELECT COUNT(*) FROM "StoreStockMovement" mv WHERE mv.type = 'nuvemshop_order_sale' AND mv."createdAt" >= ${desde}) AS "baixasPedidoSite"`;

  const negativosHoje = await db.$queryRaw`
    SELECT st.code AS loja, COUNT(*) AS tamanhos, COALESCE(SUM(ss.stock), 0) AS unidades
      FROM "StoreStock" ss LEFT JOIN "Store" st ON st.id = ss."storeId"
     WHERE ss.stock < 0
     GROUP BY st.code ORDER BY st.code`;

  const lojas = porLoja.map((r) => ({ loja: r.loja, itens: n(r.itens), unidades: n(r.unidades), comBaixa: n(r.comBaixa), semBaixa: n(r.semBaixa), ficouNegativo: n(r.ficouNegativo) }));
  const total = lojas.reduce((t, r) => ({ itens: t.itens + r.itens, comBaixa: t.comBaixa + r.comBaixa, semBaixa: t.semBaixa + r.semBaixa, ficouNegativo: t.ficouNegativo + r.ficouNegativo }), { itens: 0, comBaixa: 0, semBaixa: 0, ficouNegativo: 0 });
  return {
    dias: DIAS,
    total,
    porLoja: lojas,
    itensSemBaixa: semBaixa.map((r) => ({ quando: r.quando, loja: r.loja, produto: r.produto, tamanho: r.tamanho, qtd: n(r.qtd), semVariante: !!r.semVariante })),
    vendasQueDeixaramNegativo: negativos.map((r) => ({ quando: r.quando, loja: r.loja, produto: r.produto, tamanho: r.tamanho, antes: n(r.antes), depois: n(r.depois), saldoLojaAgora: r.saldoLojaAgora == null ? null : n(r.saldoLojaAgora), saldoRedeAgora: n(r.saldoRedeAgora) })),
    site: { vendasSemLoja: n(site?.vendasSemLoja), baixasPedidoSite: n(site?.baixasPedidoSite) },
    saldoNegativoAgora: negativosHoje.map((r) => ({ loja: r.loja, tamanhos: n(r.tamanhos), unidades: n(r.unidades) })),
  };
}

function iniciarMonitorBaixaVendas(db) {
  if (process.env.BAIXA_VENDAS_MONITOR === '0') { console.log('[baixa vendas] monitor desligado (BAIXA_VENDAS_MONITOR=0)'); return; }
  const rodar = () => conferirBaixaVendas(db)
    .then((r) => { state.lastRunAt = new Date().toISOString(); state.lastResult = r; state.lastError = null; })
    .catch((e) => { state.lastError = e.message; console.warn('[baixa vendas] conferência falhou:', e.message); });
  setTimeout(rodar, 60 * 1000);
  setInterval(rodar, 60 * 60 * 1000);
}

function estadoBaixaVendas() { return JSON.parse(JSON.stringify(state)); }

module.exports = { conferirBaixaVendas, iniciarMonitorBaixaVendas, estadoBaixaVendas };
