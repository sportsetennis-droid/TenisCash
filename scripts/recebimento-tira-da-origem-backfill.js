#!/usr/bin/env node
'use strict';
// Conserto dos recebimentos JÁ lançados antes da regra "recebimento tira da loja de origem"
// (dono 06/12/2026: "a partir do momento que dá recebimento na mercadoria, o estoque tem que
// mudar automaticamente para não ser duplicado, mesmo que não faça transferência").
//
// Usa a mesma decisão do recebimento automático (origemDoRecebimento) e uma trava a mais:
// a loja de origem tinha a peça no momento do recebimento (saldo > 0 antes dele), senão a
// peça de lá é outra e não se mexe. Recebimento anterior à contagem nova não entra.
// Sem --apply só mostra o que faria. Com --apply grava um movimento por peça (desfazível).
//
// Uso: node scripts/recebimento-tira-da-origem-backfill.js [--apply] [--json=arquivo]
const fs = require('fs');
const { PrismaClient } = require('@prisma/client');
const R = require('../src/services/receiptAutoApply');
const { applyStoreStockDelta } = require('../src/services/storeStockLedger');

const APPLY = process.argv.includes('--apply');
const JSON_OUT = (process.argv.find((a) => a.startsWith('--json=')) || '').slice(7) || null;
class Rollback extends Error {}

(async () => {
  const db = new PrismaClient();
  const stores = Object.fromEntries((await db.store.findMany({ select: { id: true, code: true } })).map((s) => [s.id, s.code]));
  // recebimentos ativos, depois da contagem nova, sem decisão de origem, cuja peça está em outra loja hoje
  const cands = await db.$queryRawUnsafe(`
    SELECT m.cs, m.sid, m.ps, m.em, m.lot, m.criado FROM (
      SELECT metadata->>'clientScanId' AS cs, "storeId" AS sid, "productSizeId" AS ps, MIN(metadata->>'scannedAt') AS em,
             MAX(metadata->>'lotId') AS lot, MIN("createdAt") AS criado, COALESCE(bool_or(metadata->>'anteriorAContagem' = 'true'), false) AS ant
      FROM "StoreStockMovement" WHERE source IN ('${R.SOURCE}', '${R.SOURCE_REVERSE}') GROUP BY 1, 2, 3 HAVING SUM(quantity) > 0) m
    WHERE NOT m.ant
      AND NOT EXISTS (SELECT 1 FROM "StoreStockMovement" o WHERE o.source = '${R.SOURCE_ORIGEM}' AND o.metadata->>'clientScanId' = m.cs)
      AND EXISTS (SELECT 1 FROM "StoreStock" s WHERE s."productSizeId" = m.ps AND s."storeId" <> m.sid AND s.stock > 0)
    ORDER BY m.criado`);
  console.log('recebimentos com a peça também em outra loja:', cands.length);
  const linhas = [];
  const resumo = {};
  for (const c of cands) {
    try {
      await db.$transaction(async (tx) => {
        const read = await tx.scanActionRead.findFirst({ where: { clientScanId: c.cs } });
        const lot = read && await tx.scanActionLot.findUnique({ where: { sessionId: read.lotId } });
        if (!read || !lot) { resumo['sem-leitura'] = (resumo['sem-leitura'] || 0) + 1; return; }
        const r = { ...read, productSizeId: c.ps };
        const round = await R.replacementRound(tx, lot.toStoreId);
        const o = await R.origemDoRecebimento(tx, r, lot, round, { ate: c.criado });
        let motivo = o.motivo, origem = o.storeId;
        if (origem) {
          // a origem tinha a peça antes do recebimento?
          const [ult] = await tx.$queryRawUnsafe('SELECT "stockAfter" AS s FROM "StoreStockMovement" WHERE "storeId" = $1 AND "productSizeId" = $2 AND "createdAt" < $3 ORDER BY "createdAt" DESC, id DESC LIMIT 1', origem, c.ps, c.criado);
          if (!ult || Number(ult.s) <= 0) { motivo = 'origem-sem-peca-na-hora'; origem = null; }
          else {
            const hoje = await tx.storeStock.findFirst({ where: { storeId: origem, productSizeId: c.ps }, select: { stock: true } });
            if (!hoje || hoje.stock <= 0) { motivo = 'origem-ja-sem-peca-hoje'; origem = null; }
          }
        }
        resumo[origem ? 'tira:' + motivo : motivo] = (resumo[origem ? 'tira:' + motivo : motivo] || 0) + 1;
        const ps = await tx.productSize.findUnique({ where: { id: c.ps }, select: { size: true, barcode: true, product: { select: { brand: true, name: true } } } });
        linhas.push({ recebeu: stores[c.sid], em: c.em, marca: ps.product.brand, produto: ps.product.name, tam: ps.size, codigo: ps.barcode, origem: origem ? stores[origem] : null, motivo });
        if (!origem) return;
        await applyStoreStockDelta(tx, { storeId: origem, productSizeId: c.ps, quantity: -1, type: 'transfer_out', source: R.SOURCE_ORIGEM,
          reason: 'Peça recebida em outra loja sem transferência: sai daqui para não ficar em dobro (dono 06/12, conserto dos recebimentos anteriores à regra)',
          metadata: { lotId: lot.sessionId, clientScanId: c.cs, paraLoja: c.sid, motivo, roundId: round ? round.id : null, conserto: true } });
        if (!APPLY) throw new Rollback();
      }, { timeout: 60000 });
    } catch (e) { if (!(e instanceof Rollback)) { console.warn('erro', c.cs, e.message); resumo.erro = (resumo.erro || 0) + 1; } }
  }
  console.log(APPLY ? 'APLICADO' : 'SÓ SIMULAÇÃO (use --apply)', resumo);
  for (const l of linhas.filter((x) => x.origem)) console.log('  tira de', l.origem, '→ recebido em', l.recebeu, (l.em || '').slice(0, 10), '|', l.marca, '|', l.produto, '| tam', l.tam);
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(linhas, null, 1));
  await db.$disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
