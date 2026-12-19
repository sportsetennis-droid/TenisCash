'use strict';
// =====================================================================
// RECEBIMENTO ATIVO AUTOMÁTICO (dono, 18/11/2026)
// "Todos os produtos que tiverem recebimento precisam estar ativos
//  automaticamente."
//
// Cada peça bipada no modo Recebimento (ScanActionLot mode='receipt') entra no
// estoque da loja que recebeu NA HORA (StoreStock +1, com movimento no
// histórico), sem esperar alguém ligar a remessa e confirmar.
//
// Regras:
// - Vale desde o início da contagem nova de cada loja (09/11/2026). Dono, 18/11:
//   "Valide todos… veja o que foi vendido nesse tempo e faça a diminuição" — a venda
//   já baixa o estoque na hora; o recebimento anterior à contagem já está na recontagem
//   física (somar daria em dobro), então fica como está. (Antes: só a partir de 18/11.)
// - Só peça reconhecida, com variante e tamanho resolvidos (Adidas: tamanho
//   confirmado na caixa). Leitura removida, trocada ou lote arquivado = desfaz.
// - Uma leitura soma uma vez só (idempotente pelo clientScanId).
// - SEM SOMA DUPLA com a contagem: a contagem nova é uma recontagem completa;
//   quando ela bipa uma peça do mesmo tamanho que JÁ entrou pelo Recebimento
//   (recebida antes do bipe), o bipe confirma aquela peça em vez de somar outra
//   ("pareamento"). Recebeu 2 e contou 3 → 3; recebeu 2 e contou 2 → 2.
// - Remessa confirmada depois soma só o que ainda não entrou sozinho.
// O comprado (ProductSize.stock) nunca é tocado.
// =====================================================================
const { applyStoreStockDelta } = require('./storeStockLedger');

const SOURCE = 'camera-receipt-auto';
const SOURCE_REVERSE = 'camera-receipt-auto-reverse';
const SOURCE_PAIR = 'receipt-count-pairing';
const SOURCE_UNPAIR = 'receipt-count-unpairing';
const ROUND_OPEN = ['counting', 'review'];

// Ponto de partida pedido pelo dono ("eu falei de hoje", 18/11/2026). Ajustável sem deploy.
function desde() {
  const v = Date.parse(process.env.RECEBIMENTO_AUTOMATICO_DESDE || '2026-11-09T00:00:00-03:00');
  return Number.isFinite(v) ? v : Date.parse('2026-11-09T00:00:00-03:00');
}

function ctxOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }

// Início da contagem nova da loja (rodada de substituição ativa ou a última fechada).
async function replacementRound(tx, storeId) {
  const active = await tx.stocktakeRound.findFirst({
    where: { storeId, operationType: 'replacement', status: { in: ROUND_OPEN } },
    orderBy: { startedAt: 'desc' }, select: { id: true, number: true, startedAt: true, status: true },
  });
  if (active) return { ...active, open: true };
  const closed = await tx.stocktakeRound.findFirst({
    where: { storeId, operationType: 'replacement', status: 'closed' },
    orderBy: { startedAt: 'desc' }, select: { id: true, number: true, startedAt: true, status: true },
  });
  return closed ? { ...closed, open: false } : null;
}

const SRC_SQL = "('" + SOURCE + "', '" + SOURCE_REVERSE + "')"; // literal: casa com o índice parcial

// Pode ENTRAR agora (entrada nova): lote aberto, peça reconhecida e com tamanho, bipada depois
// do ponto de partida e do início da contagem nova da loja.
// Bipe é código lido + foto da etiqueta salva (dono 19/12/2026: "o que caracteriza um bip? lê o
// código de barra 100%. Nítido"). Leitura que pede foto e não tem foto arquivada não é bipe e não
// ENTRA no estoque. Só bloqueia entrada nova; entrada já feita não sai por isso (decisão do dono).
// A foto tem que ser do MESMO código lido. Vale para toda leitura que pede foto e, no servidor, para
// toda leitura feita a partir de FOTO_OBRIGATORIA_DESDE (tela antiga em cache manda photoRequired=false).
// Migração de entrada que já existe (card dividido depois) não passa por aqui.
function fotoObrigatoriaDesde() {
  const v = Date.parse(process.env.FOTO_OBRIGATORIA_DESDE || '2026-12-20T00:00:00-03:00');
  return Number.isFinite(v) ? v : Date.parse('2026-12-20T00:00:00-03:00');
}
function semFoto(read) {
  if (!read || read.migracao) return false;
  const exige = read.photoRequired || new Date(read.scannedAt).getTime() >= fotoObrigatoriaDesde();
  if (!exige) return false;
  const fotos = Array.isArray(read.photos) ? read.photos : [];
  return !fotos.some((f) => f && String(f.barcode || '') === String(read.barcode || ''));
}
function deveEntrar(read, lot, round) {
  if (!lot || lot.mode !== 'receipt' || lot.status !== 'open' || !round) return false;
  if (deveSair(read, lot) || semFoto(read)) return false;
  const t = new Date(read.scannedAt).getTime();
  return t >= new Date(round.startedAt).getTime() && t >= desde();
}
// Só sai do estoque por motivo EXPLÍCITO na própria leitura ou no lote (nunca por data/janela).
function deveSair(read, lot) {
  if (lot && lot.status === 'archived') return true;
  if (read.removed || !read.recognized || !read.productSizeId) return true;
  return !!(read.requiresSizeConfirmation && !String(read.confirmedSize || '').trim());
}

// ---------------------------------------------------------------------
// RECEBIMENTO ANTERIOR À CONTAGEM NOVA (dono 18/11: "Valide todos… veja o que foi vendido
// nesse tempo e faça a diminuição"). A contagem nova conta todas as mercadorias, mas as lojas
// começaram pelo calçado: roupa e acessório recebidos antes dela nunca entraram no estoque e
// ainda não foram contados (auditoria 18/11: ~1.800 peças, saldo negativo pelas vendas).
// Entra quando: não é calçado nem insumo (calçado foi contado: tamanho sem bipe = peça que não
// está na loja), aquele tamanho não foi bipado na contagem e a loja ainda não está contando a
// família (menos de FAMILIA_CONTADA_MIN bipes). As vendas do tamanho entre o recebimento e o
// início da contagem — baixa apagada quando o saldo antigo foi arquivado — são baixadas de novo,
// uma vez (SOURCE_VENDAS). Se a contagem bipar a peça depois, o bipe pareia (não soma em dobro).
// ---------------------------------------------------------------------
const SOURCE_VENDAS = 'receipt-pre-round-sales';
const FAMILIA_CONTADA_MIN = Number(process.env.RECEBIMENTO_FAMILIA_CONTADA_MIN || 20);
const FAMILIAS_QUE_ENTRAM = new Set(['vestuario', 'acessorio']);
function anteriorDesde() {
  const v = Date.parse(process.env.RECEBIMENTO_ANTERIOR_DESDE || '2026-10-01T00:00:00-03:00');
  return Number.isFinite(v) ? v : Date.parse('2026-10-01T00:00:00-03:00');
}
function familiaDaCategoria(cat) {
  const c = String(cat || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();
  if (['TENIS', 'CHUTEIRAS', 'CHUTEIRA', 'SANDALIAS', 'SANDALIA', 'CALCADOS'].includes(c)) return 'calcado';
  if (['VESTUARIO', 'ROUPAS', 'ROUPA'].includes(c)) return 'vestuario';
  if (['ACESSORIOS', 'ACESSORIO'].includes(c)) return 'acessorio';
  return 'outro'; // insumo, dropper, "a classificar"…: não entra sem conferência
}
const FAMILIA_SQL = {
  calcado: "('TENIS','TÊNIS','CHUTEIRAS','CHUTEIRA','SANDALIAS','SANDÁLIAS','SANDALIA','SANDÁLIA','CALCADOS','CALÇADOS')",
  vestuario: "('VESTUARIO','VESTUÁRIO','ROUPAS','ROUPA')",
  acessorio: "('ACESSORIOS','ACESSÓRIOS','ACESSORIO','ACESSÓRIO')",
};
// cache por lote: { ps -> familia, 'fam:<f>' -> contada?, 'ps:<id>' -> bipado? }
async function podeEntrarAnterior(tx, read, lot, round, cache) {
  if (!lot || lot.mode !== 'receipt' || lot.status !== 'open' || !round || !round.open) return false;
  if (deveSair(read, lot) || semFoto(read)) return false;
  const t = new Date(read.scannedAt).getTime();
  if (!(t < new Date(round.startedAt).getTime()) || t < anteriorDesde()) return false;
  const ps = read.productSizeId;
  if (!cache.has(ps)) {
    const r = await tx.productSize.findUnique({ where: { id: ps }, select: { product: { select: { category: true } } } });
    cache.set(ps, familiaDaCategoria(r && r.product && r.product.category));
  }
  const fam = cache.get(ps);
  if (!FAMILIAS_QUE_ENTRAM.has(fam)) return false;
  const kPs = 'ps:' + ps;
  if (!cache.has(kPs)) {
    const b = await tx.$queryRawUnsafe(
      'SELECT 1 FROM "StockReplacementCheck" k JOIN "StocktakeBipe" b ON b.id = k."bipeId" WHERE k."roundId" = $1 AND k.status = \'applied\' AND k."reversedAt" IS NULL ' +
      'AND k."appliedProductSizeId" = $2 AND b."storeId" = $3 AND b."excludedAt" IS NULL LIMIT 1', round.id, ps, lot.toStoreId);
    cache.set(kPs, b.length > 0);
  }
  if (cache.get(kPs)) return false; // o tamanho foi contado: a contagem manda
  const kFam = 'fam:' + fam;
  if (!cache.has(kFam)) {
    const [c] = await tx.$queryRawUnsafe(
      'SELECT count(*)::int AS n FROM "StockReplacementCheck" k JOIN "StocktakeBipe" b ON b.id = k."bipeId" JOIN "ProductSize" s ON s.id = k."appliedProductSizeId" JOIN "Product" p ON p.id = s."productId" ' +
      'WHERE k."roundId" = $1 AND k.status = \'applied\' AND k."reversedAt" IS NULL AND b."storeId" = $2 AND b."excludedAt" IS NULL AND upper(btrim(p.category)) IN ' + FAMILIA_SQL[fam], round.id, lot.toStoreId);
    cache.set(kFam, (c && c.n) >= FAMILIA_CONTADA_MIN);
  }
  if (cache.get(kFam)) return false; // a loja já está contando essa família: a contagem manda
  // sem NF-e de entrada do código lido: não entra (auditoria 18/11 — não chutar)
  const kNf = 'nf:' + read.barcode;
  if (!cache.has(kNf)) {
    const n = await tx.$queryRawUnsafe('SELECT 1 FROM "XmlFiscalItem" i JOIN "XmlFiscalDocument" d ON d.id = i."fiscalDocumentId" WHERE i.ean = $1 AND d."docType" = \'entrada\' LIMIT 1', String(read.barcode || ''));
    cache.set(kNf, n.length > 0);
  }
  if (!cache.get(kNf)) { conta(cache, 'semNfe'); return false; }
  // teto = comprado (NF-e): recebido em todas as lojas acima do comprado vai para conferência
  // (pega peça bipada no recebimento de duas lojas — transferência física sem registro)
  // teto = o que a NF-e de entrada diz que foi comprado DESTE código (ou o comprado do card, o maior).
  // Se o total recebido em TODAS as lojas passa do teto, não entra em nenhuma (escolher a loja seria
  // chute de localização): vai para conferência na loja (auditoria 18/11).
  const kCap = 'cap:' + read.barcode;
  if (!cache.has(kCap)) {
    const [c] = await tx.$queryRawUnsafe(
      'SELECT GREATEST(COALESCE((SELECT SUM(i.quantity) FROM "XmlFiscalItem" i JOIN "XmlFiscalDocument" d ON d.id = i."fiscalDocumentId" WHERE i.ean = $1 AND d."docType" = \'entrada\'), 0), ' +
      'COALESCE((SELECT stock FROM "ProductSize" WHERE id = $2), 0))::int AS teto, ' +
      '(SELECT count(*) FROM "ScanActionRead" r JOIN "ScanActionLot" l ON l."sessionId" = r."lotId" WHERE l.mode = \'receipt\' AND l.status IN (\'open\', \'confirmed\') AND r.removed = false AND r.recognized AND r.barcode = $1)::int AS demanda',
      String(read.barcode || ''), ps);
    cache.set(kCap, !!c && c.demanda <= c.teto);
  }
  if (!cache.get(kCap)) { conta(cache, 'acimaDaNfe'); return false; }
  return true;
}
function conta(cache, k) { const st = cache.get('#barrados') || {}; st[k] = (st[k] || 0) + 1; cache.set('#barrados', st); }

// Baixa das vendas apagadas pelo arquivamento: só para tamanho com recebimento ANTERIOR ativo
// nesta contagem; alvo = soma das vendas (e estornos) entre o 1º recebimento anterior e o início
// da contagem. Idempotente: grava só a diferença para o que já foi baixado.
async function baixarVendasArquivadas(tx, storeId, productSizeId, round) {
  if (!round) return 0;
  const [a] = await tx.$queryRawUnsafe(
    'SELECT MIN(em) AS em FROM (SELECT metadata->>\'clientScanId\' AS cs, MIN(metadata->>\'scannedAt\') AS em, SUM(quantity) AS net, bool_or(metadata->>\'anteriorAContagem\' = \'true\') AS ant ' +
    'FROM "StoreStockMovement" WHERE source IN ' + SRC_SQL + ' AND "storeId" = $1 AND "productSizeId" = $2 AND metadata->>\'roundId\' = $3 GROUP BY 1) x WHERE net > 0 AND ant',
    storeId, productSizeId, round.id);
  let alvo = 0;
  if (a && a.em) {
    const [v] = await tx.$queryRawUnsafe(
      'SELECT COALESCE(SUM(quantity), 0)::int AS q FROM "StoreStockMovement" WHERE "storeId" = $1 AND "productSizeId" = $2 AND type ~ \'^(sale|exchange_|nuvemshop_order)\' AND "createdAt" >= $3::timestamp AND "createdAt" < $4::timestamp', // createdAt é UTC sem fuso: compara em UTC
      storeId, productSizeId, new Date(a.em).toISOString(), new Date(round.startedAt).toISOString());
    const vendas = -(v ? v.q : 0); // q é negativo (venda -1, estorno +1)
    // a venda consome primeiro o estoque que já existia antes do 1º recebimento (auditoria 18/11)
    const [s0] = await tx.$queryRawUnsafe(
      'SELECT "stockAfter" AS s FROM "StoreStockMovement" WHERE "storeId" = $1 AND "productSizeId" = $2 AND "createdAt" < $3::timestamp ORDER BY "createdAt" DESC, id DESC LIMIT 1',
      storeId, productSizeId, new Date(a.em).toISOString());
    const antes = Math.max(0, s0 ? Number(s0.s) || 0 : 0);
    alvo = -Math.max(0, vendas - antes);
  }
  const [j] = await tx.$queryRawUnsafe(
    'SELECT COALESCE(SUM(quantity), 0)::int AS q FROM "StoreStockMovement" WHERE source = $1 AND "storeId" = $2 AND "productSizeId" = $3 AND metadata->>\'roundId\' = $4',
    SOURCE_VENDAS, storeId, productSizeId, round.id);
  const delta = alvo - (j ? j.q : 0);
  if (!delta) return 0;
  await applyStoreStockDelta(tx, { storeId, productSizeId, quantity: delta, type: 'inventory_adjustment', source: SOURCE_VENDAS,
    reason: delta < 0 ? 'Vendas feitas antes da contagem nova (a baixa tinha sido arquivada) — recebimento anterior validado' : 'Recebimento anterior desfeito: devolve a baixa das vendas anteriores à contagem',
    metadata: { roundId: round.id, desde: a && a.em ? a.em : null } });
  return delta;
}

// ---------------------------------------------------------------------
// TRANSFERÊNCIA SEM REGISTRO (dono, 06/12/2026)
// "A partir do momento que dá recebimento na mercadoria, o estoque tem que mudar
//  automaticamente para não ser duplicado, mesmo que não faça transferência."
// Origem: Brooks contados na Loja 07 foram levados para a Loja 05 sem transferência;
// a 05 bipou o Recebimento e o par ficou nas duas lojas.
//
// Quando a peça entra pelo Recebimento, ela sai da loja onde estava (-1 no StoreStock
// dela, com movimento no histórico). Não sai de lugar nenhum quando:
// - a peça veio numa transferência já enviada (o envio já tirou da origem);
// - é compra nova: a NF-e de entrada do código emitida desde o início da contagem ainda
//   tem peça que não foi recebida em loja nenhuma;
// - nenhuma outra loja tem a peça;
// - mais de uma loja tem a peça e nada indica de qual veio: não se chuta a loja,
//   vai para conferência (estado do recebimento automático → origemIndefinida).
// Indica a loja de origem: o lote de envio aberto (não confirmado) dela para esta loja
// com o mesmo código, ou ser a única loja que tem a peça.
// Decide uma vez, na entrada; recebimento desfeito devolve a peça à loja de origem.
// O comprado (ProductSize.stock) nunca é tocado.
// ---------------------------------------------------------------------
const SOURCE_ORIGEM = 'receipt-implicit-transfer';
const tirarDaOrigemLigado = () => process.env.RECEBIMENTO_TIRA_DA_ORIGEM !== '0';

// NF-e de compra emitida até 30 dias antes da contagem ainda pode chegar depois dela.
const JANELA_NF_DIAS = 30;

// opts.ate (só no conserto de recebimentos antigos): decide com o que existia antes do recebimento.
async function origemDoRecebimento(tx, read, lot, round, opts = {}) {
  const ate = opts.ate ? new Date(opts.ate).toISOString() : null;
  const ps = read.productSizeId, para = lot.toStoreId, codigo = String(read.barcode || '');
  if (lot.fromStoreId && lot.fromStoreId !== para) return { storeId: lot.fromStoreId, motivo: 'lote-com-origem' };
  const transito = await tx.$queryRawUnsafe(
    'SELECT 1 FROM "StockTransferItem" i JOIN "StockTransfer" t ON t.id = i."transferId" WHERE t."toStoreId" = $1 AND t.status = \'in_transit\' AND i."productSizeId" = $2 LIMIT 1', para, ps);
  if (transito.length) return { storeId: null, motivo: 'transferencia-em-transito' };
  if (codigo && round) {
    const [c] = await tx.$queryRawUnsafe(
      'SELECT COALESCE((SELECT SUM(i.quantity) FROM "XmlFiscalItem" i JOIN "XmlFiscalDocument" d ON d.id = i."fiscalDocumentId" ' +
      'WHERE i.ean = $1 AND d."docType" = \'entrada\' AND d."issueDate" >= $6::timestamp), 0)::int AS novas, ' +
      '(SELECT count(*) FROM (SELECT metadata->>\'clientScanId\' AS cs FROM "StoreStockMovement" WHERE source IN ' + SRC_SQL + ' AND "productSizeId" = $3 ' +
      'AND "createdAt" >= $2::timestamp AND ($7::timestamp IS NULL OR "createdAt" < $7::timestamp) AND metadata->>\'clientScanId\' <> $4 GROUP BY 1 HAVING SUM(quantity) > 0) r ' +
      'WHERE NOT EXISTS (SELECT 1 FROM "StoreStockMovement" o WHERE o.source = $5 AND o.metadata->>\'clientScanId\' = r.cs))::int AS usadas',
      codigo, new Date(round.startedAt).toISOString(), ps, String(read.clientScanId), SOURCE_ORIGEM,
      new Date(new Date(round.startedAt).getTime() - JANELA_NF_DIAS * 864e5).toISOString(), ate);
    if (c && c.usadas < c.novas) return { storeId: null, motivo: 'compra-nova' };
  }
  const outras = ate
    ? await tx.$queryRawUnsafe(
      'SELECT "storeId" FROM (SELECT DISTINCT ON ("storeId") "storeId", "stockAfter" FROM "StoreStockMovement" WHERE "productSizeId" = $1 AND "storeId" <> $2 AND "createdAt" < $3::timestamp ' +
      'ORDER BY "storeId", "createdAt" DESC, id DESC) u WHERE "stockAfter" > 0', ps, para, ate)
    : await tx.storeStock.findMany({ where: { productSizeId: ps, stock: { gt: 0 }, storeId: { not: para } }, select: { storeId: true } });
  if (!outras.length) return { storeId: null, motivo: 'sem-outra-loja' };
  if (codigo) {
    const lotes = await tx.$queryRawUnsafe(
      'SELECT DISTINCT l."fromStoreId" AS f FROM "ScanActionRead" r JOIN "ScanActionLot" l ON l."sessionId" = r."lotId" ' +
      'WHERE l.mode = \'transfer\' AND l.status = \'open\' AND l."toStoreId" = $1 AND r.barcode = $2 AND r.removed = false', para, codigo);
    const candidatas = lotes.map((x) => x.f).filter((f) => outras.some((o) => o.storeId === f));
    if (candidatas.length === 1) return { storeId: candidatas[0], motivo: 'lote-de-envio-aberto' };
  }
  if (outras.length === 1) return { storeId: outras[0].storeId, motivo: 'unica-loja-com-a-peca' };
  return { storeId: null, motivo: 'origem-indefinida' };
}

// Tira a peça recebida da loja de origem (uma vez por leitura).
async function tirarDaOrigem(tx, read, lot, round, cache) {
  if (!tirarDaOrigemLigado()) return null;
  const o = await origemDoRecebimento(tx, read, lot, round);
  if (!o.storeId) { if (o.motivo === 'origem-indefinida') conta(cache, 'origemIndefinida'); return null; }
  await lockSize(tx, o.storeId, read.productSizeId);
  await applyStoreStockDelta(tx, { storeId: o.storeId, productSizeId: read.productSizeId, quantity: -1, type: 'transfer_out', source: SOURCE_ORIGEM,
    reason: 'Peça recebida em outra loja sem transferência: sai daqui para não ficar em dobro (dono 06/12)',
    metadata: { lotId: lot.sessionId, clientScanId: read.clientScanId, paraLoja: lot.toStoreId, motivo: o.motivo, roundId: round ? round.id : null } });
  conta(cache, 'tiradasDaOrigem');
  return o.storeId;
}

// Recebimento desfeito: a peça volta para a loja de onde tinha saído.
async function devolverAOrigem(tx, clientScanId) {
  const rows = await tx.$queryRawUnsafe(
    'SELECT "storeId" AS sid, "productSizeId" AS ps, SUM(quantity)::int AS net, MAX(metadata->>\'lotId\') AS lot FROM "StoreStockMovement" WHERE source = $1 AND metadata->>\'clientScanId\' = $2 GROUP BY 1, 2',
    SOURCE_ORIGEM, String(clientScanId));
  for (const r of rows) {
    if (r.net >= 0) continue;
    await lockSize(tx, r.sid, r.ps);
    await applyStoreStockDelta(tx, { storeId: r.sid, productSizeId: r.ps, quantity: -r.net, type: 'transfer_in', source: SOURCE_ORIGEM,
      reason: 'Recebimento desfeito: a peça volta para a loja de origem', metadata: { lotId: r.lot, clientScanId: String(clientScanId), desfeito: true } });
  }
}

// Situação de cada leitura do lote: { clientScanId: { productSizeId, net, roundId } }
async function aplicadoPorLeitura(tx, lotId) {
  const rows = await tx.$queryRawUnsafe(
    'SELECT metadata->>\'clientScanId\' AS cs, "productSizeId" AS ps, SUM(quantity)::int AS net, MAX(metadata->>\'roundId\') AS rid FROM "StoreStockMovement" ' +
    'WHERE source IN ' + SRC_SQL + ' AND metadata->>\'lotId\' = $1 GROUP BY 1, 2', lotId);
  const out = new Map();
  for (const r of rows) if (r.net) out.set(r.cs, { productSizeId: r.ps, net: r.net, roundId: r.rid || null });
  return out;
}

async function lockSize(tx, storeId, productSizeId) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${'receipt-stock:' + storeId + ':' + productSizeId}))::text`;
}
// Ordem única de travas (auditoria 18/11): sempre em ordem crescente, ANTES de mexer no StoreStock.
async function lockSizes(tx, storeId, ids) {
  for (const id of [...new Set(ids.filter(Boolean))].sort()) await lockSize(tx, storeId, id);
}

// Pode desfazer uma entrada? Só na MESMA contagem em que ela entrou. Contagem nova aberta
// depois (que zerou e recontou a loja) = não desfaz. Contagem já fechada: só desfaz se a
// peça não foi confirmada por um bipe da contagem (pareada) — senão a peça contada some.
async function podeDesfazer(tx, storeId, entrada, clientScanId) {
  const atual = await replacementRound(tx, storeId);
  if (!atual || !entrada.roundId || atual.id !== entrada.roundId) return false;
  if (atual.open) return true;
  const pareado = await tx.$queryRawUnsafe(
    'SELECT 1 FROM "StockReplacementCheck" WHERE "roundId" = $1 AND "reversedAt" IS NULL AND evidence->>\'pareadoComRecebimento\' = $2 LIMIT 1', atual.id, clientScanId);
  return !pareado.length;
}

// Reaplica o lote: soma o que deve entrar e ainda não entrou; desfaz o que saiu por motivo explícito.
// Lote CONFIRMADO pela remessa não é mexido: a confirmação já descontou o que tinha entrado sozinho.
async function aplicarLote(tx, lotId) {
  const lot = await tx.scanActionLot.findUnique({ where: { sessionId: lotId }, include: { scans: { include: { photos: { select: { barcode: true } } } } } });
  if (!lot || lot.mode !== 'receipt' || lot.status === 'confirmed') return { aplicadas: 0, desfeitas: 0 };
  const round = await replacementRound(tx, lot.toStoreId);
  const atual = await aplicadoPorLeitura(tx, lotId);
  // planeja primeiro; trava todos os tamanhos em ordem; só então escreve
  // o CÓDIGO lido é a chave: se hoje ele pertence a UM outro tamanho (card dividido depois da leitura), vale esse
  const codigos = [...new Set(lot.scans.map((r) => r.barcode).filter(Boolean))];
  const donos = new Map();
  if (codigos.length) for (const r of await tx.productSize.findMany({ where: { barcode: { in: codigos } }, select: { id: true, barcode: true } })) donos.set(r.barcode, [...(donos.get(r.barcode) || []), r.id]);
  const efetiva = (read) => {
    const d = donos.get(read.barcode) || [];
    return d.length === 1 && read.productSizeId && d[0] !== read.productSizeId ? { ...read, productSizeId: d[0] } : read;
  };
  const planos = [];
  const cache = new Map();
  // 'novo' = depois do início da contagem; 'anterior' = recebido antes e ainda não contado; null = não entra
  const comoEntra = async (read) => (deveEntrar(read, lot, round) ? 'novo' : (await podeEntrarAnterior(tx, read, lot, round, cache)) ? 'anterior' : null);
  for (const lido of lot.scans) {
    const read = efetiva(lido);
    const ja = atual.get(read.clientScanId);
    const temEntrada = !!(ja && ja.net > 0);
    const trocou = temEntrada && !!read.productSizeId && ja.productSizeId !== read.productSizeId;
    if (temEntrada && (deveSair(read, lot) || trocou)) {
      if (await podeDesfazer(tx, lot.toStoreId, ja, read.clientScanId)) {
        planos.push({ tipo: 'sai', read, ja });
        // é a MESMA entrada mudando de tamanho (card dividido): não é entrada nova, a foto não barra
        const modo = trocou ? await comoEntra({ ...read, migracao: true }) : null;
        if (modo) planos.push({ tipo: 'entra', read, anterior: modo === 'anterior' });
      }
    } else if (!temEntrada) {
      const modo = await comoEntra(read);
      if (modo) planos.push({ tipo: 'entra', read, anterior: modo === 'anterior' });
    }
  }
  const barrados = cache.get('#barrados') || {};
  if (!planos.length) return { aplicadas: 0, desfeitas: 0, barrados };
  await lockSizes(tx, lot.toStoreId, planos.map((x) => (x.tipo === 'sai' ? x.ja.productSizeId : x.read.productSizeId)));
  let aplicadas = 0, desfeitas = 0;
  const tocados = new Set();
  for (const x of planos) {
    if (x.tipo === 'sai') {
      await applyStoreStockDelta(tx, { storeId: lot.toStoreId, productSizeId: x.ja.productSizeId, quantity: -x.ja.net, type: 'receipt_reverse', source: SOURCE_REVERSE,
        reason: 'Recebimento desfeito (leitura removida, trocada ou lote arquivado)', metadata: { lotId, clientScanId: x.read.clientScanId, roundId: x.ja.roundId } });
      await devolverAOrigem(tx, x.read.clientScanId);
      desfeitas++; tocados.add(x.ja.productSizeId);
    } else {
      await applyStoreStockDelta(tx, { storeId: lot.toStoreId, productSizeId: x.read.productSizeId, quantity: 1, type: 'receipt', source: SOURCE,
        reason: x.anterior ? 'Recebimento anterior à contagem nova, ainda não contado (validado; dono 18/11)' : 'Recebimento bipado (entra automático no estoque da loja)',
        metadata: { lotId, clientScanId: x.read.clientScanId, scannedAt: new Date(x.read.scannedAt).toISOString(), roundId: round.id, ...(x.anterior ? { anteriorAContagem: true } : {}) } });
      // entrada nova (depois da contagem): a peça sai da loja onde estava, se veio de outra loja sem transferência
      if (!x.anterior) await tirarDaOrigem(tx, x.read, lot, round, cache);
      aplicadas++; tocados.add(x.read.productSizeId);
    }
  }
  if (round) for (const ps of [...tocados].sort()) await baixarVendasArquivadas(tx, lot.toStoreId, ps, round);
  if (round && round.open) for (const ps of [...tocados].sort()) await parear(tx, lot.toStoreId, ps, round);
  return { aplicadas, desfeitas, barrados: cache.get('#barrados') || {} };
}

// Leituras de recebimento ativas (net>0) da loja/tamanho, desde o início da rodada, em ordem de horário.
async function recebimentosAtivos(tx, storeId, productSizeId, round) {
  const rows = await tx.$queryRawUnsafe(
    'SELECT metadata->>\'clientScanId\' AS cs, MIN(metadata->>\'scannedAt\') AS em, SUM(quantity)::int AS net, bool_or(metadata->>\'anteriorAContagem\' = \'true\') AS ant, MAX(metadata->>\'lotId\') AS lot FROM "StoreStockMovement" ' +
    'WHERE source IN ' + SRC_SQL + ' AND "storeId" = $1 AND "productSizeId" = $2 GROUP BY 1 HAVING MAX(metadata->>\'roundId\') = $3', storeId, productSizeId, round.id);
  // todas as entradas desta contagem (o HAVING já prende ao roundId), inclusive recebimento ANTERIOR
  // validado: se a contagem bipar a peça depois, ela pareia com ele e não soma em dobro.
  return rows.filter((r) => r.net > 0 && r.em)
    .map((r) => ({ cs: r.cs, em: new Date(r.em).getTime(), anterior: !!r.ant, lotId: r.lot }))
    .sort((a, b) => a.em - b.em || String(a.cs).localeCompare(String(b.cs)));
}

// Recalcula o pareamento contagem × recebimento de UMA loja/tamanho na rodada aberta e
// acerta o estoque com movimentos (nunca escreve saldo direto). Cada bipe da contagem
// pareia com um recebimento ANTERIOR ainda livre; bipe pareado não soma (-1 de pareamento).
async function parear(tx, storeId, productSizeId, roundIn) {
  const round = roundIn || await replacementRound(tx, storeId);
  if (!round || !round.open) return { pareados: 0 };
  await lockSize(tx, storeId, productSizeId);
  const recebidos = await recebimentosAtivos(tx, storeId, productSizeId, round);
  const checks = await tx.stockReplacementCheck.findMany({
    where: { roundId: round.id, status: 'applied', appliedAt: { not: null }, reversedAt: null, appliedProductSizeId: productSizeId },
    include: { bipe: { select: { id: true, bipedAt: true, storeId: true, excludedAt: true } } },
  });
  const contagem = checks.filter((c) => c.bipe && c.bipe.storeId === storeId && !c.bipe.excludedAt)
    .sort((a, b) => new Date(a.bipe.bipedAt) - new Date(b.bipe.bipedAt) || a.bipeId.localeCompare(b.bipeId));
  // recebimento ANTERIOR à contagem: quando a contagem bipa o tamanho, ela manda — o anterior sai e a baixa
  // de vendas volta (auditoria 18/11: parear impediria a contagem de corrigir para baixo)
  const anteriores = recebidos.filter((r) => r.anterior);
  if (contagem.length && anteriores.length) {
    for (const r of anteriores) {
      await applyStoreStockDelta(tx, { storeId, productSizeId, quantity: -1, type: 'receipt_reverse', source: SOURCE_REVERSE,
        reason: 'Contagem nova bipou este tamanho: vale a contagem, o recebimento anterior sai', metadata: { lotId: r.lotId, clientScanId: r.cs, roundId: round.id, motivo: 'contagem-manda' } });
    }
    await baixarVendasArquivadas(tx, storeId, productSizeId, round);
  }
  // pareamento guloso: cada bipe da contagem pega o recebimento livre mais antigo feito ANTES dele
  const livres = recebidos.filter((r) => !r.anterior);
  const alvo = new Map(); // bipeId -> clientScanId
  for (const c of contagem) {
    const t = new Date(c.bipe.bipedAt).getTime();
    const i = livres.findIndex((r) => r.em <= t);
    if (i >= 0) { alvo.set(c.bipeId, livres[i].cs); livres.splice(i, 1); }
  }
  let pareados = 0;
  for (const c of contagem) {
    const ev = ctxOf(c.evidence);
    const agora = ev.pareadoComRecebimento || null;
    const deve = alvo.get(c.bipeId) || null;
    if (!!agora === !!deve) {
      if (agora && agora !== deve) await tx.stockReplacementCheck.update({ where: { bipeId: c.bipeId }, data: { evidence: { ...ev, pareadoComRecebimento: deve } } });
      if (deve) pareados++;
      continue;
    }
    if (deve) {
      await applyStoreStockDelta(tx, { storeId, productSizeId, quantity: -1, type: 'inventory_adjustment', source: SOURCE_PAIR,
        reason: 'Bipe da contagem confirmou peça que já tinha entrado pelo Recebimento (não soma duas vezes)', metadata: { roundId: round.id, bipeId: c.bipeId, clientScanId: deve } });
      await tx.stockReplacementCheck.update({ where: { bipeId: c.bipeId }, data: { evidence: { ...ev, pareadoComRecebimento: deve } } });
      pareados++;
    } else {
      await applyStoreStockDelta(tx, { storeId, productSizeId, quantity: 1, type: 'inventory_adjustment', source: SOURCE_UNPAIR,
        reason: 'Recebimento pareado saiu: o bipe da contagem volta a valer a peça', metadata: { roundId: round.id, bipeId: c.bipeId, clientScanId: agora } });
      const { pareadoComRecebimento, ...resto } = ev;
      await tx.stockReplacementCheck.update({ where: { bipeId: c.bipeId }, data: { evidence: { ...resto, despareadoEm: new Date().toISOString() } } });
    }
  }
  return { pareados };
}

// Antes de excluir um bipe da contagem: se ele estava pareado, devolve o +1 do pareamento
// (o -1 da exclusão desfaz o +1 do bipe) — o recebimento continua valendo a peça.
async function antesDeExcluirBipe(tx, check, storeId) {
  const ev = ctxOf(check && check.evidence);
  if (!check || !ev.pareadoComRecebimento || !check.appliedAt || check.reversedAt) return;
  await applyStoreStockDelta(tx, { storeId, productSizeId: check.appliedProductSizeId, quantity: 1, type: 'inventory_adjustment', source: SOURCE_UNPAIR,
    reason: 'Bipe da contagem excluído: o recebimento pareado continua valendo a peça', metadata: { roundId: check.roundId, bipeId: check.bipeId, clientScanId: ev.pareadoComRecebimento } });
  const { pareadoComRecebimento, ...resto } = ev;
  await tx.stockReplacementCheck.update({ where: { bipeId: check.bipeId }, data: { evidence: { ...resto, despareadoEm: new Date().toISOString() } } });
}

// Quantas leituras deste lote já entraram sozinhas, por tamanho (para a remessa não somar de novo).
async function jaEntrouPorTamanho(tx, lotId) {
  const atual = await aplicadoPorLeitura(tx, lotId);
  const out = new Map();
  for (const v of atual.values()) if (v.net > 0) out.set(v.productSizeId, (out.get(v.productSizeId) || 0) + v.net);
  return out;
}

// Mesma conta, pelas leituras (a remessa pode ser confirmada sem o id do lote).
async function jaEntrouPorLeituras(tx, storeId, clientScanIds) {
  const ids = [...new Set((clientScanIds || []).map(String))];
  const out = new Map();
  if (!ids.length) return out;
  const rows = await tx.$queryRawUnsafe(
    'SELECT "productSizeId" AS ps, SUM(quantity)::int AS net FROM "StoreStockMovement" WHERE source IN ' + SRC_SQL + ' AND "storeId" = $1 AND metadata->>\'clientScanId\' = ANY($2::text[]) GROUP BY 1',
    storeId, ids);
  for (const r of rows) if (r.net > 0) out.set(r.ps, r.net);
  return out;
}

// Varredura: aplica todos os lotes de recebimento (inclui leituras que ganharam tamanho depois).
async function aplicarTodos(db, { limite = 500 } = {}) {
  // só lote aberto (ou arquivado há pouco, para desfazer); confirmado pela remessa não se mexe
  const lots = await db.scanActionLot.findMany({ where: { mode: 'receipt', OR: [{ status: 'open' }, { status: 'archived', updatedAt: { gte: new Date(Date.now() - 3 * 86400e3) } }] },
    select: { sessionId: true }, orderBy: { updatedAt: 'desc' }, take: limite });
  let aplicadas = 0, desfeitas = 0, erros = 0;
  const barrados = { semNfe: 0, acimaDaNfe: 0, origemIndefinida: 0, tiradasDaOrigem: 0 }; // semNfe/acimaDaNfe: recebimento anterior para conferência; origemIndefinida: peça em 2+ lojas, não se sabe de qual saiu
  for (const l of lots) {
    try {
      const r = await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${'scan-action-lot:' + l.sessionId}))::text`;
        return aplicarLote(tx, l.sessionId);
      }, { timeout: 180000, maxWait: 30000 }); // lote grande (2.500 leituras) na 1ª varredura do recebimento anterior
      aplicadas += r.aplicadas; desfeitas += r.desfeitas;
      for (const [k, v] of Object.entries(r.barrados || {})) barrados[k] = (barrados[k] || 0) + v;
    } catch (e) { erros++; console.warn('[recebimento automático] lote', l.sessionId, e.message); }
  }
  return { lotes: lots.length, aplicadas, desfeitas, erros, anterioresParaConferencia: barrados };
}

const state = { lastRunAt: null, lastResult: null, lastError: null };
function iniciarRecebimentoAutomatico(db) {
  if (process.env.RECEBIMENTO_AUTOMATICO === '0') { console.log('[recebimento automático] desligado (RECEBIMENTO_AUTOMATICO=0)'); return; }
  // índices parciais para as buscas por lote/leitura (só as linhas do recebimento automático)
  const indices = async () => {
    for (const sql of [
      'CREATE INDEX CONCURRENTLY IF NOT EXISTS "StoreStockMovement_recebimento_lote_idx" ON "StoreStockMovement" ((metadata->>\'lotId\')) WHERE source IN ' + SRC_SQL,
      'CREATE INDEX CONCURRENTLY IF NOT EXISTS "StoreStockMovement_recebimento_leitura_idx" ON "StoreStockMovement" ((metadata->>\'clientScanId\')) WHERE source IN ' + SRC_SQL,
    ]) { try { await db.$executeRawUnsafe(sql); } catch (e) { console.warn('[recebimento automático] índice:', e.message); } }
  };
  indices();
  const rodar = () => aplicarTodos(db).then((r) => { state.lastRunAt = new Date().toISOString(); state.lastResult = r; state.lastError = null; if (r.aplicadas || r.desfeitas) console.log('[recebimento automático]', JSON.stringify(r)); })
    .catch((e) => { state.lastError = e.message; console.warn('[recebimento automático] falhou:', e.message); });
  setTimeout(rodar, 90 * 1000);
  setInterval(rodar, 10 * 60 * 1000);
  console.log('[recebimento automático] ligado: cada recebimento bipado entra no estoque da loja (varredura a cada 10 min + na hora do bipe)');
}
function estadoRecebimentoAutomatico() { return { ...JSON.parse(JSON.stringify(state)), desde: new Date(desde()).toISOString(), anteriorDesde: new Date(anteriorDesde()).toISOString(), familiaContadaMin: FAMILIA_CONTADA_MIN }; }

module.exports = { semFoto, SOURCE_ORIGEM, origemDoRecebimento, tirarDaOrigem, devolverAOrigem, desde, anteriorDesde, familiaDaCategoria, podeEntrarAnterior, baixarVendasArquivadas, SOURCE_VENDAS, deveSair, SOURCE, SOURCE_REVERSE, SOURCE_PAIR, SOURCE_UNPAIR, aplicarLote, parear, antesDeExcluirBipe, jaEntrouPorTamanho, jaEntrouPorLeituras, aplicarTodos, iniciarRecebimentoAutomatico, estadoRecebimentoAutomatico, deveEntrar, replacementRound };
