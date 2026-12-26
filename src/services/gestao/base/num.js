// Gestão (seção 16) — números. Regra: vazio é null e aparece como "falta dado"; nunca vira zero.
// Arredondamento meio para cima (5 sobe), com a casa pedida pela regra 10.
'use strict';

const has = (v) => v !== null && v !== undefined && v !== '' && !(typeof v === 'number' && !Number.isFinite(v));
const n = (v) => (has(v) ? Number(v) : null);

// meio para cima: 0,125 → 0,13; −0,125 → −0,13 (simétrico). O 1e-9 corrige 1,005 * 100 = 100,49999…
function r(v, d = 2) {
  if (!has(v)) return null;
  const x = Number(v); const f = 10 ** d;
  return (Math.sign(x) * Math.round(Math.abs(x) * f + 1e-9)) / f;
}

// divisão segura: falta dado se faltar um dos lados ou se o divisor for zero
const div = (a, b) => (has(a) && has(b) && Number(b) !== 0 ? Number(a) / Number(b) : null);
const pct = (a, b) => { const q = div(a, b); return q == null ? null : q * 100; };
// variação contra a base: a ÷ b − 1, em %
const variacao = (a, b) => { const q = div(a, b); return q == null ? null : (q - 1) * 100; };
const soma = (lista) => { const v = lista.filter(has); return v.length ? v.reduce((s, x) => s + Number(x), 0) : null; };
const somaObrig = (lista) => (lista.every(has) ? lista.reduce((s, x) => s + Number(x), 0) : null);

// valor tipado que a tela formata. Casas: brl 2, pct 1, num1 1, num2 2, int 0.
const CASAS = { brl: 2, pct: 1, num1: 1, num2: 2, int: 0, dias: 0, horas: 1, semanas: 1, pontos: 1, minutos: 1 };
function V(tipo, v, extra) {
  const casas = CASAS[tipo];
  const out = { tipo, v: casas == null ? (has(v) ? v : null) : r(v, casas) };
  return extra ? Object.assign(out, extra) : out;
}

module.exports = { has, n, r, div, pct, variacao, soma, somaObrig, V, CASAS };
