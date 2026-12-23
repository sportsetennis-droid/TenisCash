// Venda paga = cupom autorizado (dono 23/12/2026: a roleta não contou a venda #e9ca70aa).
// PIX manual (e maquininha avulsa) deixa a venda em 'pending_payment' até o vendedor
// emitir o cupom pela lista de vendas: emitir é a confirmação de que o dinheiro caiu
// ("emitir o cupom só DEPOIS que o PIX cair"). Antes, a emissão não marcava a venda
// como paga, e ela ficava fora da roleta, do ranking, da comissão e do financeiro.
const { prisma } = require('../middleware');

async function marcarPaga(saleId, tag = 'cupom', { anunciar = true } = {}) {
  const r = await prisma.sale.updateMany({ where: { id: saleId, status: 'pending_payment' }, data: { status: 'completed' } });
  if (!r.count) return false;
  const storeRadio = require('./storeRadio');
  const relationshipCommission = require('./relationshipCommission');
  // Rádio da loja só anuncia venda de agora (acerto de venda antiga não toca na loja).
  if (anunciar) await storeRadio.queueSaleAnnouncement(saleId).catch((e) => console.error(`[${tag}] anúncio:`, e.message));
  await relationshipCommission.activateJourneyAfterPayment(prisma, saleId).catch(() => {});
  await relationshipCommission.submitReservedReferralAfterPayment(prisma, saleId).catch((e) => console.error(`[${tag}] indicação:`, e.message));
  return true;
}

// Acerta as vendas que já tinham cupom autorizado e ficaram como pendentes (idempotente).
async function acertarPendentesComCupom() {
  const desde = new Date(Date.now() - 90 * 86400000);
  // O 1º acerto (23/12) enfileirou anúncio de rádio de vendas antigas: tira da fila.
  await prisma.radioAnnouncement.updateMany({
    where: { status: 'QUEUED', source: 'sale', createdAt: { gte: new Date('2026-12-23T20:30:00Z'), lt: new Date('2026-12-23T21:30:00Z') }, sale: { createdAt: { lt: new Date('2026-12-23T20:00:00Z') } } },
    data: { status: 'FAILED', error: 'Venda antiga acertada pelo cupom: não anunciar.' },
  }).catch((e) => console.error('[venda-paga-cupom] rádio:', e.message));
  const pend = await prisma.sale.findMany({ where: { status: 'pending_payment', createdAt: { gte: desde } }, select: { id: true, createdAt: true } });
  if (!pend.length) return 0;
  const docs = await prisma.fiscalDocument.findMany({
    where: { docType: 'NFCE', status: 'authorized', saleId: { in: pend.map((s) => s.id) } },
    select: { saleId: true },
  });
  let n = 0;
  const quando = new Map(pend.map((s) => [s.id, new Date(s.createdAt).getTime()]));
  for (const id of new Set(docs.map((d) => d.saleId))) if (await marcarPaga(id, 'acerto-cupom', { anunciar: Date.now() - quando.get(id) < 30 * 60000 }).catch(() => false)) n++;
  if (n) console.log('[venda-paga-cupom] vendas com cupom autorizado marcadas como pagas:', n);
  return n;
}

module.exports = { marcarPaga, acertarPendentesComCupom };
