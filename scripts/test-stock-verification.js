const assert=require('assert/strict');const {summarizeVariant,attachVerification}=require('../src/services/stockVerification');
const size={id:'s',productId:'p',size:'40',product:{active:true,brand:'Umbro'}};
const b={id:'b',productId:'p',found:true,barcode:'7899865918093',bipedAt:'2026-09-16T10:00:00Z'};
const result=(bs=[b],cs=[],ss=size,ms=[])=>summarizeVariant(bs,cs,ss,ms);
assert.equal(result().status,'verified');
assert.equal(result([{...b,duplicate:true}]).status,'pending');
assert.equal(result([b],[{bipeId:'b',status:'pendente'}]).status,'pending');
assert.equal(result([{...b,barcode:''}]).counted,0);
assert.equal(result([b],[],{...size,product:{active:true,brand:'Adidas'},sizeConfirmedAt:'2026-08-01'}).status,'pending');
const sale={createdAt:'2026-09-16T11:00:00Z',type:'sale',quantity:-1};
assert.equal(result([b],[],size,[sale]).available,0);
assert.equal(result([b],[],size,[sale]).status,'verified');
assert.equal(result([b],[],size,[{...sale,quantity:-2}]).status,'pending');
assert.equal(result([b],[],size,[{...sale,type:'transfer_in',quantity:1}]).status,'pending');
assert.equal(result([b,{...b,id:'b2',bipedAt:'2026-09-16T12:00:00Z'}],[],size,[sale]).status,'pending');
// Stock-replacement entry of the same bipe is not a later change; applied check confirms box size.
const ownEntry={createdAt:'2026-09-16T10:00:05Z',type:'inventory_adjustment',quantity:1,source:'stock-replacement-scan',metadata:{bipeId:'b'}};
assert.equal(result([b],[],size,[ownEntry]).status,'verified');
assert.equal(result([b],[],size,[{...ownEntry,metadata:{bipeId:'outro'}}]).status,'pending');
assert.equal(result([b],[],size,[ownEntry,{...sale,createdAt:'2026-09-16T12:00:00Z'}]).available,0);
const nike={...size,product:{active:true,brand:'Nike'},sizeConfirmedAt:null};
const applied={bipeId:'b',appliedAt:'2026-09-16T10:00:05Z',reversedAt:null,appliedProductSizeId:'s'};
assert.equal(summarizeVariant([b],[],nike,[ownEntry]).status,'pending');
assert.equal(summarizeVariant([b],[],nike,[ownEntry],[applied]).status,'verified');
assert.equal(summarizeVariant([b],[],{...size,product:{active:true,brand:'Adidas'},sizeConfirmedAt:'2026-08-01'},[ownEntry],[applied]).status,'verified');
assert.equal(summarizeVariant([b],[],nike,[ownEntry],[{...applied,appliedProductSizeId:'outra'}]).status,'pending');
assert.equal(summarizeVariant([b],[],size,[ownEntry],[{...applied,reversedAt:'2026-09-16T11:00:00Z'}]).status,'pending');
const products=[{id:'p',sizes:[{id:'s',stock:20}]}];attachVerification(products,{rows:[{productId:'p',productSizeId:'s',available:1}]});assert.equal(products[0].sizes[0].stock,20);
const fs=require('fs'),vm=require('vm');for(const file of ['public/admin.html','public/index.html','public/loja.html']){const text=fs.readFileSync(file,'utf8');for(const m of text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)){if(m[1].trim())new vm.Script(m[1],{filename:file});}}
console.log('PASS verification: quantities, pending, Adidas, movements, unchanged stock and inline JS');

// Dono 08/12/2026: tamanho conferido e já vendido/transferido aparece cinza, dizendo o motivo.
{
 const assert=require('node:assert/strict');
 const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
 const {summarizeVariant:resumo}=require('../src/services/stockVerification');
 const w={};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../public/stock-verification.js'),'utf8'),{window:w});
 const tam={id:'s',size:'37',productId:'p',product:{active:true,brand:'Converse'}};
 const bipe={id:'b',found:true,duplicate:false,barcode:'7895491364914',productId:'p',bipedAt:'2026-11-11T01:00:00Z'};
 const tela=moves=>w.StockVerification.render({verification:[{...resumo([bipe],[],tam,moves),size:'37',storeCode:'LOJA06',productSizeId:'s'}]});
 const saida=type=>({type,quantity:-1,createdAt:'2026-11-28T18:00:00Z'});
 assert.match(tela([saida('sale')]),/background:#eee[\s\S]*○ 37 · vendido · LOJA06/);
 assert.match(tela([saida('transfer_out')]),/○ 37 · transferido · LOJA06/);
 assert.match(tela([]),/background:#dcfce7[\s\S]*✓ 37 · 1 un\. conferidas · LOJA06/);
 console.log('ok: tamanho zerado aparece cinza com o motivo');
}

// Dono 15/12/2026: peça lida no RECEBIMENTO da loja conta como conferida (sem bipe de contagem).
{
 const assert=require('node:assert/strict');
 const {summarizeVariant:resumo}=require('../src/services/stockVerification');
 const tam={id:'s',size:'40',barcode:'8447628014620',productId:'p',product:{active:true,brand:'Joma'}};
 const rec=(q=1,at='2026-11-18T15:00:00Z',source='camera-receipt-auto')=>({source,type:q>0?'receipt':'receipt_reverse',quantity:q,createdAt:at});
 let r=resumo([],[],tam,[rec(),rec()]);
 assert.equal(r.status,'verified');assert.equal(r.counted,2);assert.equal(r.available,2);
 r=resumo([],[],tam,[rec(),{type:'sale',quantity:-1,createdAt:'2026-11-20T10:00:00Z'}]);
 assert.equal(r.status,'verified');assert.equal(r.available,0);assert.equal(r.sold,1);
 r=resumo([],[],tam,[rec(),rec(-1,'2026-11-18T16:00:00Z','camera-receipt-auto-reverse')]);
 assert.equal(r.counted,0);assert.equal(r.status,'unverified');
 // Contagem leu a mesma peça: pareamento cancela a dupla, fica 1.
 const bip={id:'b',found:true,barcode:'8447628014620',productId:'p',bipedAt:'2026-11-18T14:00:00Z'};
 r=resumo([bip],[],tam,[rec(),rec(-1,'2026-11-18T15:00:01Z','receipt-count-pairing')]);
 assert.equal(r.counted,1);assert.equal(r.status,'verified');
 // Tamanho placeholder não vira verde.
 assert.equal(resumo([],[],{...tam,size:'T-8447628014620'},[rec()]).status,'pending');
 console.log('ok: recebimento conta como conferido');
}
