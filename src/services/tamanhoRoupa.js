'use strict';

// Tamanho de roupa: a etiqueta de fábrica (Adidas, Nike, Puma...) vem em inglês
// (S, M, L, XL). A nossa grade é em português (P, M, G, GG). Ordem do dono
// (19/12): "o sistema precisa reconhecer o que é M, o que é L... e transformar
// para o português". Equivalência das revendas BR (Centauro): P (S), M (M),
// G (L), GG (XL); PP = XS.
//
// 2XL/XXL e maiores NÃO são convertidos: no Brasil viram EG, XG, XGG ou 2GG
// conforme a marca. Sem prova da marca, o tamanho fica pendente (regra: não chutar).
const INGLES_PARA_PT = { XS: 'PP', S: 'P', M: 'M', L: 'G', XL: 'GG' };

// Recebe um tamanho escrito (ex "L", "xl", "G") e devolve na grade em português.
// Tamanho que não é letra de roupa em inglês volta como veio.
function tamanhoRoupaPt(valor) {
  const s = String(valor == null ? '' : valor).trim().toUpperCase();
  return Object.prototype.hasOwnProperty.call(INGLES_PARA_PT, s) ? INGLES_PARA_PT[s] : valor;
}

// Letra de roupa em inglês que não tem conversão segura (2XL, XXL, 3XL, XXS...).
function tamanhoInglesSemConversao(valor) {
  return /^(?:XXS|XXL|XXXL|[2-5]XL)$/.test(String(valor == null ? '' : valor).trim().toUpperCase());
}

// Tamanho digitado pelo vendedor lendo a etiqueta/caixa. Devolve na nossa grade
// ou null (não grava lixo). Calçado 15–50 (.5) e par "40/41"; roupa PP..EGG e a
// letra em inglês convertida; infantil 2A–16A; acessório Único.
function normalizarTamanhoDigitado(valor) {
  let s = String(valor == null ? '' : valor).trim().toUpperCase().replace(/^BRA?\s*[:\-]?\s*/, '').replace(',', '.').replace(/\s+/g, '');
  if (!s) return null;
  if (/^\d{2}\/\d{2}$/.test(s)) return +s.slice(3) === +s.slice(0, 2) + 1 && s.split('/').every(n => +n >= 15 && +n <= 50) ? s : null;
  if (/^\d{2}(\.5)?$/.test(s)) { const n = parseFloat(s); return n >= 15 && n <= 50 ? s : null; }
  if (tamanhoInglesSemConversao(s)) return null;
  s = tamanhoRoupaPt(s);
  if (/^(PP|P|M|G|GG|XG|XGG|EG|EGG)$/.test(s)) return s;
  if (/^\d{1,2}A$/.test(s)) { const n = parseInt(s, 10); return n >= 2 && n <= 16 ? s : null; }
  if (/^(U|UNICO|ÚNICO)$/.test(s)) return 'Único';
  return null;
}

module.exports = { INGLES_PARA_PT, tamanhoRoupaPt, tamanhoInglesSemConversao, normalizarTamanhoDigitado };
