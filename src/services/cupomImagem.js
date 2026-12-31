'use strict';

// Cupom fiscal (DANFE NFC-e) em IMAGEM, para a maquininha Stone imprimir depois do
// pagamento (Connect 2.0: POST /posconnect/v1/orders/{order_id}/prints).
// A Stone aceita imagem de 388 px de largura e no máximo 1500 px de altura.
// Os dados saem do XML autorizado, os mesmos do cupom térmico (cupomThermal.js).
// O texto é desenhado com a fonte do repositório: o servidor não tem fonte instalada.

const path = require('path');
const sharp = require('sharp');
const QRCode = require('qrcode');
const { XMLParser } = require('fast-xml-parser');

const LARGURA = 388;
const ALTURA_MAX = 1500;
const MARGEM = 8;
const UTIL = LARGURA - MARGEM * 2;
const FONTE_ARQUIVO = path.join(__dirname, '..', 'assets', 'fonts', 'BarlowCondensed-Bold.ttf');
const FONTE_NOME = 'Barlow Condensed Bold';
const TAM = { p: 19, n: 22, g: 28 };
const QR_LADO = 190;

const TPAG_LABEL = { '01': 'Dinheiro', '02': 'Cheque', '03': 'Cartão de Crédito', '04': 'Cartão de Débito', '05': 'Crédito Loja', '10': 'Vale Alimentação', '11': 'Vale Refeição', '12': 'Vale Presente', '13': 'Vale Combustível', '15': 'Boleto', '16': 'Depósito', '17': 'PIX', '18': 'Transf. Bancária', '19': 'Fidelidade', '90': 'Sem pagamento', '99': 'Outros' };
const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtCnpj = (c) => { c = String(c || '').replace(/\D/g, ''); return c.length === 14 ? c.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5') : c; };
const fmtCep = (c) => { c = String(c || '').replace(/\D/g, ''); return c.length === 8 ? c.replace(/(\d{5})(\d{3})/, '$1-$2') : c; };
const escMarkup = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Lê o XML autorizado e devolve as linhas do cupom, sem desenhar nada.
function linhasDoCupom(doc, { resumido = false } = {}) {
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', parseTagValue: false });
  const x = parser.parse(doc.xmlContent);
  const NFe = x.NFe || (x.nfeProc && x.nfeProc.NFe);
  if (!NFe || !NFe.infNFe) throw new Error('XML do cupom sem infNFe');
  const inf = NFe.infNFe;
  const supl = NFe.infNFeSupl || {};
  const ide = inf.ide || {}, emit = inf.emit || {}, ender = emit.enderEmit || {};
  const dets = inf.det ? (Array.isArray(inf.det) ? inf.det : [inf.det]) : [];
  const tot = (inf.total && inf.total.ICMSTot) || {};
  const pag = inf.pag || {};
  const pgs = pag.detPag ? (Array.isArray(pag.detPag) ? pag.detPag : [pag.detPag]) : [];
  const vTroco = Number(pag.vTroco || 0);
  const dataEmi = ide.dhEmi ? new Date(ide.dhEmi).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza' }) : '';
  const dataAut = doc.createdAt ? new Date(doc.createdAt).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza' }) : dataEmi;

  let consumidor = 'CONSUMIDOR NÃO IDENTIFICADO';
  const dest = inf.dest;
  if (dest) {
    if (dest.CPF) consumidor = 'CPF: ' + dest.CPF;
    else if (dest.CNPJ) consumidor = 'CNPJ: ' + fmtCnpj(dest.CNPJ);
    if (dest.xNome) consumidor += ' - ' + dest.xNome;
  }

  const L = [];
  const centro = (texto, tam = 'p') => L.push({ tipo: 'centro', texto, tam });
  const par = (esq, dir, tam = 'n') => L.push({ tipo: 'par', esq, dir, tam });
  const traco = () => L.push({ tipo: 'traco' });

  centro((doc.issuer && doc.issuer.fantasyName) || emit.xFant || emit.xNome || '', 'g');
  centro('CNPJ ' + fmtCnpj(emit.CNPJ) + ' - IE ' + (emit.IE || ''));
  centro((ender.xLgr || '') + ', ' + (ender.nro || '') + ' - ' + (ender.xBairro || ''));
  centro((ender.xMun || '') + '/' + (ender.UF || '') + ' - CEP ' + fmtCep(ender.CEP));
  traco();
  centro('DANFE NFC-e - Documento Auxiliar da Nota Fiscal de Consumidor Eletrônica');
  traco();
  if (!resumido) {
    dets.forEach((d, i) => {
      const p = d.prod || {};
      const qt = Number(p.qCom || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
      L.push({ tipo: 'esquerda', texto: (i + 1) + ' ' + (p.cProd || '') + ' ' + (p.xProd || ''), tam: 'p' });
      par(qt + ' ' + (p.uCom || '') + ' x ' + brl(p.vUnCom), brl(p.vProd), 'p');
    });
    traco();
  }
  par('Qtde. total de itens', String(dets.length));
  par('Valor total R$', brl(tot.vProd));
  if (Number(tot.vDesc) > 0) par('Descontos R$', '-' + brl(tot.vDesc));
  par('VALOR A PAGAR R$', brl(tot.vNF), 'g');
  traco();
  L.push({ tipo: 'esquerda', texto: 'FORMA DE PAGAMENTO', tam: 'p' });
  pgs.forEach((pp) => par(TPAG_LABEL[pp.tPag] || 'Pagamento', brl(pp.vPag), 'p'));
  if (vTroco > 0) par('Troco', brl(vTroco), 'p');
  traco();
  centro('Consulte pela Chave de Acesso em');
  centro(supl.urlChave || 'www.sefaz.pb.gov.br/nfce/consulta');
  centro(String(doc.accessKey || '').replace(/(\d{4})(?=\d)/g, '$1 ').trim());
  traco();
  centro(consumidor);
  centro('NFC-e n. ' + (ide.nNF || '') + '  Série ' + (ide.serie || ''));
  centro('Emissão: ' + dataEmi);
  centro('Protocolo de Autorização');
  centro(String(doc.protocol || ''), 'n');
  centro(dataAut);
  if (supl.qrCode) L.push({ tipo: 'qr', texto: String(supl.qrCode) });
  centro('Tributos Totais Incidentes (Lei Fed. 12.741/2012): R$ ' + brl(tot.vTotTrib));
  if (String(ide.tpAmb) === '2') centro('EMITIDA EM HOMOLOGAÇÃO - SEM VALOR FISCAL', 'n');
  return L;
}

// Desenha um texto (preto no branco) e devolve { buf, w, h }. Quebra linha na largura dada.
async function desenharTexto(texto, tam, larguraMax, alinhar = 'left') {
  const t = String(texto == null ? '' : texto).trim();
  if (!t) return null;
  const img = sharp({
    text: {
      text: '<span foreground="black">' + escMarkup(t) + '</span>',
      font: FONTE_NOME + ' ' + TAM[tam],
      fontfile: FONTE_ARQUIVO,
      width: larguraMax,
      align: alinhar,
      dpi: 72,
      rgba: true,
      wrap: 'word-char',
    },
  });
  const { data, info } = await img.png().toBuffer({ resolveWithObject: true });
  return { buf: data, w: Math.min(info.width, larguraMax), h: info.height };
}

async function montar(linhas) {
  const pecas = [];
  let y = MARGEM;
  for (const l of linhas) {
    if (l.tipo === 'traco') {
      const traco = await sharp({ create: { width: UTIL, height: 2, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 } } }).png().toBuffer();
      pecas.push({ input: traco, left: MARGEM, top: y + 4 });
      y += 10;
    } else if (l.tipo === 'qr') {
      const qr = await QRCode.toBuffer(l.texto, { margin: 0, width: QR_LADO, errorCorrectionLevel: 'M' });
      pecas.push({ input: qr, left: Math.round((LARGURA - QR_LADO) / 2), top: y + 6 });
      y += QR_LADO + 12;
    } else if (l.tipo === 'par') {
      const dir = await desenharTexto(l.dir, l.tam, Math.round(UTIL * 0.45), 'right');
      const larguraEsq = UTIL - (dir ? dir.w + 8 : 0);
      const esq = await desenharTexto(l.esq, l.tam, larguraEsq, 'left');
      if (esq) pecas.push({ input: esq.buf, left: MARGEM, top: y });
      if (dir) pecas.push({ input: dir.buf, left: LARGURA - MARGEM - dir.w, top: y });
      y += Math.max(esq ? esq.h : 0, dir ? dir.h : 0) + 3;
    } else {
      const t = await desenharTexto(l.texto, l.tam, UTIL, l.tipo === 'centro' ? 'centre' : 'left');
      if (!t) continue;
      pecas.push({ input: t.buf, left: l.tipo === 'centro' ? Math.round((LARGURA - t.w) / 2) : MARGEM, top: y });
      y += t.h + 3;
    }
  }
  const altura = y + MARGEM;
  return { pecas, altura };
}

// Devolve { png, width, height, resumido }. Cupom com muitos itens passa de 1500 px:
// nesse caso sai o DANFE resumido (sem a lista de itens), que cabe.
async function buildCupomPng(doc) {
  let resumido = false;
  let m = await montar(linhasDoCupom(doc));
  if (m.altura > ALTURA_MAX) {
    resumido = true;
    m = await montar(linhasDoCupom(doc, { resumido: true }));
  }
  if (m.altura > ALTURA_MAX) throw new Error('Cupom não cabe na imagem da maquininha (' + m.altura + ' px)');
  const png = await sharp({ create: { width: LARGURA, height: m.altura, channels: 3, background: '#ffffff' } })
    .composite(m.pecas)
    .png()
    .toBuffer();
  return { png, width: LARGURA, height: m.altura, resumido };
}

module.exports = { buildCupomPng, linhasDoCupom, LARGURA, ALTURA_MAX };
