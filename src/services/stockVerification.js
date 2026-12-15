'use strict';
const barcodePolicy=require('../../public/scanner-barcode-policy');
// Read model only: never adds the old official balance to the new count.
// Recebimento (dono 15/12/2026): a peça bipada no recebimento da loja já foi lida
// fisicamente ali, então entra como conferida. Fontes do receiptAutoApply: entrada,
// estorno, pareamento com a contagem (a contagem leu a mesma peça) e despareamento.
const RECEIPT_SOURCES=new Set(['camera-receipt-auto','camera-receipt-auto-reverse','receipt-count-pairing','receipt-count-unpairing']);
const RECEIPT_SALES_SOURCE='receipt-pre-round-sales';
function summarizeVariant(bipes, captures, size, movements, checks = []) {
 // Aceita os índices prontos (Map) do loadVerification: sem isso cada variante
 // varria TODAS as capturas e a aba Estoque levava dezenas de segundos.
 const captureByBipe = captures instanceof Map ? captures : new Map(captures.filter(c=>c.bipeId).map(c=>[c.bipeId,c]));
 const checkByBipe = checks instanceof Map ? checks : new Map((checks||[]).filter(k=>k&&k.bipeId).map(k=>[k.bipeId,k]));
 const bipeIds = new Set(bipes.map(b=>b.id));
 let counted=0,pending=0; const evidence=[];
 for(const b of bipes){
  const c=captureByBipe.get(b.id), k=checkByBipe.get(b.id);
  // A stock-replacement check applied to this exact variant already records the
  // size read on the box of THIS scan (per-reading confirmation). A reversed
  // application never counts as validated.
  const appliedHere=Boolean(k&&k.appliedAt&&!k.reversedAt&&size&&k.appliedProductSizeId===size.id);
  const reversed=Boolean(k&&k.reversedAt);
  const sizeConfirmed=appliedHere||((!/adidas|nike/i.test(size?.product?.brand||'')||Boolean(size?.sizeConfirmedAt))&&(!/adidas/i.test(size?.product?.brand||'')||+new Date(size?.sizeConfirmedAt)>=+new Date(b.bipedAt)));
  const valid=!reversed&&b.found&&!b.duplicate&&barcodePolicy.isScanCode(b.barcode)&&size&&size.productId===b.productId&&size.product.active&&size.size&&!/^(?:\?|T-|REF:)/i.test(size.size)&&(!c||c.status==='vinculado')&&sizeConfirmed;
  if(valid) counted++; else pending++;
  evidence.push({barcode:b.barcode,seller:b.sellerName,at:b.bipedAt,valid});
 }
 // Recebimento: soma o líquido das leituras de recebimento desta loja/tamanho.
 let received=0,firstReceipt=Infinity;
 for(const m of movements){
  if(!RECEIPT_SOURCES.has(m.source))continue;
  received+=Number(m.quantity)||0;
  if(m.source==='camera-receipt-auto'){firstReceipt=Math.min(firstReceipt,+new Date(m.createdAt));evidence.push({barcode:size?.barcode||'',seller:'Recebimento',at:m.createdAt,valid:true});}
 }
 if(received<0)received=0;
 if(received>0){
  const sizeOk=Boolean(size&&size.product?.active&&size.size&&!/^(?:\?|T-|REF:)/i.test(size.size)&&(!/adidas|nike/i.test(size?.product?.brand||'')||Boolean(size?.sizeConfirmedAt)));
  if(sizeOk)counted+=received;else pending+=received;
 }
 const first=Math.min(bipes.reduce((v,b)=>Math.min(v,+new Date(b.bipedAt)),Infinity),firstReceipt);
 const last=bipes.reduce((v,b)=>Math.max(v,+new Date(b.bipedAt)),0);
 let delta=0,sold=0,transferred=0,uncertain=false;
 for(const m of movements){
  if(RECEIPT_SOURCES.has(m.source))continue;
  if(+new Date(m.createdAt)<=first)continue;
  // Baixa das vendas feita pelo recebimento anterior à contagem = venda.
  if(m.source===RECEIPT_SALES_SOURCE&&m.quantity<0){delta+=m.quantity;sold-=m.quantity;continue;}
  // The stock-replacement entry (+1) of a bipe of this same group is the count
  // itself reaching the official balance, not a later stock change.
  if(m.source==='stock-replacement-scan'&&bipeIds.has(m.metadata?.bipeId))continue;
  // Sales/transfers out reduce the verified subset conservatively. Receipts,
  // returns, recounts and interleaved scans require reconciliation, not green.
  if(m.quantity<0 && /^(sale|exchange_sale|transfer_out)$/.test(m.type)) {delta+=m.quantity;if(m.type==='transfer_out')transferred-=m.quantity;else sold-=m.quantity;}
  else uncertain=true;
  if(+new Date(m.createdAt)<=last)uncertain=true;
 }
 if(counted+delta<0)uncertain=true;
 return {counted,available:Math.max(0,counted+delta),movementDelta:delta,sold,transferred,pending,status:pending||uncertain?'pending':counted?'verified':'unverified',reconcile:uncertain,evidence};
}
// Mesma loja consultada várias vezes seguidas (cada filtro da aba Estoque refaz a
// busca): reaproveita o cálculo por alguns segundos e junta pedidos simultâneos.
const VERIFICATION_CACHE_MS=15000, verificationCache=new Map();
function loadVerification(db,storeId){
 const key=storeId||'*', hit=verificationCache.get(key);
 if(hit&&hit.db===db&&Date.now()-hit.at<VERIFICATION_CACHE_MS)return hit.promise;
 const promise=computeVerification(db,storeId);
 verificationCache.set(key,{db,at:Date.now(),promise});
 promise.catch(()=>verificationCache.delete(key));
 return promise;
}
async function computeVerification(db,storeId){
 const allRounds=await db.stocktakeRound.findMany({where:{status:{in:['counting','review']},...(storeId?{storeId}:{})},select:{id:true,storeId:true,number:true,startedAt:true}});
 // Só a contagem ATUAL de cada loja (a mais recente); rodadas antigas ainda abertas não valem.
 const latest=new Map();for(const r of allRounds){const cur=latest.get(r.storeId);if(!cur||+r.startedAt>+cur.startedAt)latest.set(r.storeId,r);}
 const rounds=[...latest.values()];
 if(!rounds.length)return {rows:[],rounds:[],orphanPending:0};
 const ids=rounds.map(r=>r.id), stores=rounds.map(r=>r.storeId);
 const [bipes,captures,moves,storeRows]=await Promise.all([
 db.stocktakeBipe.findMany({where:{roundId:{in:ids},excludedAt:null},select:{id:true,roundId:true,storeId:true,productId:true,productSizeId:true,productSize:true,found:true,duplicate:true,barcode:true,sellerName:true,bipedAt:true}}),
 db.productCapture.findMany({where:{roundId:{in:ids},excludedAt:null,status:{not:'descartado'}},select:{id:true,bipeId:true,status:true,storeId:true,roundId:true}}),
 db.storeStockMovement.findMany({where:{storeId:{in:stores},createdAt:{gte:new Date(Math.min(...rounds.map(r=>+r.startedAt)))}},select:{storeId:true,productSizeId:true,quantity:true,type:true,createdAt:true,source:true,metadata:true}}),
 db.store.findMany({where:{id:{in:stores}},select:{id:true,code:true}})]);
 const checks=bipes.length?await db.stockReplacementCheck.findMany({where:{bipeId:{in:bipes.map(b=>b.id)}},select:{bipeId:true,appliedAt:true,reversedAt:true,appliedProductSizeId:true}}):[];
 // Recebimento lido nesta loja depois do início da contagem atual também é conferência.
 const roundByStore=new Map(rounds.map(r=>[r.storeId,r]));
 const receiptKeys=new Map();
 for(const m of moves){const r=roundByStore.get(m.storeId);if(!r||!m.productSizeId||!RECEIPT_SOURCES.has(m.source)||+new Date(m.createdAt)<+r.startedAt)continue;receiptKeys.set(r.id+':'+m.productSizeId,{round:r,storeId:m.storeId,productSizeId:m.productSizeId});}
 const sizes=await db.productSize.findMany({where:{id:{in:[...new Set([...bipes.map(b=>b.productSizeId),...[...receiptKeys.values()].map(k=>k.productSizeId)].filter(Boolean))]}},select:{id:true,size:true,barcode:true,productId:true,sizeConfirmedAt:true,product:{select:{active:true,brand:true}}}});
 const sizeMap=new Map(sizes.map(s=>[s.id,s])), groups=new Map();
 const captureByBipe=new Map(captures.filter(c=>c.bipeId).map(c=>[c.bipeId,c]));
 const checkByBipe=new Map(checks.filter(k=>k&&k.bipeId).map(k=>[k.bipeId,k]));
 const roundById=new Map(rounds.map(r=>[r.id,r])), storeCodeById=new Map(storeRows.map(s=>[s.id,s.code]));
 const movesByVariant=new Map();
 for(const m of moves){const r=roundByStore.get(m.storeId);if(r&&+new Date(m.createdAt)<+r.startedAt)continue;const key=m.storeId+':'+m.productSizeId;if(!movesByVariant.has(key))movesByVariant.set(key,[]);movesByVariant.get(key).push(m);}
 for(const b of bipes){if(!b.productSizeId)continue;const key=b.roundId+':'+b.productSizeId;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(b);}
 const rows=[];
 for(const group of groups.values()){
 const b=group[0],size=sizeMap.get(b.productSizeId),round=roundById.get(b.roundId);
 rows.push({storeId:b.storeId,storeCode:storeCodeById.get(b.storeId),roundId:round.id,roundNumber:round.number,productId:b.productId,productSizeId:b.productSizeId,size:size?.size||b.productSize,...summarizeVariant(group,captureByBipe,size,movesByVariant.get(b.storeId+':'+b.productSizeId)||[],checkByBipe)});
 }
 for(const [key,k] of receiptKeys){
 if(groups.has(key))continue;
 const size=sizeMap.get(k.productSizeId);if(!size)continue;
 const row=summarizeVariant([],captureByBipe,size,movesByVariant.get(k.storeId+':'+k.productSizeId)||[],checkByBipe);
 if(!row.counted&&!row.pending)continue;
 rows.push({storeId:k.storeId,storeCode:storeCodeById.get(k.storeId),roundId:k.round.id,roundNumber:k.round.number,productId:size.productId,productSizeId:k.productSizeId,size:size.size,...row});
 }
 return {rows,rounds,orphanPending:captures.filter(c=>!c.bipeId).length,unidentifiedPending:bipes.filter(b=>!b.productSizeId).length};
}
function attachVerification(products,snapshot){const byProduct=new Map();for(const r of snapshot.rows){if(!byProduct.has(r.productId))byProduct.set(r.productId,[]);byProduct.get(r.productId).push(r);}for(const p of products){p.verification=byProduct.get(p.id)||[];for(const s of p.sizes||[])s.verification=p.verification.filter(r=>r.productSizeId===s.id);}return products;}
function matchesVerification(p,status){const rows=p.verification||[];return !status||status==='all'||(status==='unverified'?(!rows.length||(p.sizes||[]).some(s=>!rows.some(r=>r.productSizeId===s.id))):rows.some(r=>r.status===status));}
module.exports={loadVerification,attachVerification,matchesVerification,summarizeVariant};
