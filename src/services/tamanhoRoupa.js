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

module.exports = { INGLES_PARA_PT, tamanhoRoupaPt, tamanhoInglesSemConversao };
