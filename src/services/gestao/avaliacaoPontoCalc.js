// Avaliação de ponto (seção 15) — cálculos puros, sem banco.
// Regra: vazio é null e aparece como "falta dado"; nunca vira zero.
'use strict';

const AVISO_SEMANAS = 'O estudo recomenda contar por algumas semanas representativas.';
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

const has = (v) => v !== null && v !== undefined && v !== '' && !(typeof v === 'number' && Number.isNaN(v));
const num = (v) => (has(v) ? Number(v) : null);
const cents = (v) => Math.round(Number(v) * 100);
const r1 = (v) => Math.round(v * 10) / 10;

function minutos(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return null;
  const h = Number(m[1]); const mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}

// horas de uma contagem; null se o horário for inválido ou o fim não vier depois do início
function horas(c) {
  const a = minutos(c.horaInicio); const b = minutos(c.horaFim);
  if (a == null || b == null || b <= a) return null;
  return (b - a) / 60;
}

function isoDate(d) {
  if (d instanceof Date) return d.toISOString().slice(0, 10);
  return String(d || '').slice(0, 10);
}

// semana ISO (segunda a domingo) no formato AAAA-Wnn
function semana(data) {
  const s = isoDate(data);
  const d = new Date(s + 'T12:00:00Z');
  if (Number.isNaN(d.getTime())) return null;
  const dia = (d.getUTCDay() + 6) % 7; // 0 = segunda
  d.setUTCDate(d.getUTCDate() - dia + 3); // quinta da semana
  const ano = d.getUTCFullYear();
  const jan4 = new Date(Date.UTC(ano, 0, 4));
  const n = 1 + Math.round(((d - jan4) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  return ano + '-W' + String(n).padStart(2, '0');
}

function diaSemana(data) {
  const d = new Date(isoDate(data) + 'T12:00:00Z');
  return Number.isNaN(d.getTime()) ? null : DIAS[d.getUTCDay()];
}

function faixa(horaInicio) {
  const m = minutos(horaInicio);
  if (m == null) return null;
  if (m < 12 * 60) return 'manhã';
  if (m < 18 * 60) return 'tarde';
  return 'noite';
}

function media(grupo) {
  return Object.entries(grupo).map(([k, g]) => ({ chave: k, pessoas: g.p, horas: Math.round(g.h * 100) / 100, porHora: r1(g.p / g.h) }));
}

// Item 2 — fluxo do local
function fluxo(contagens) {
  const validas = (contagens || []).filter((c) => has(c.passantes) && horas(c) != null);
  if (!validas.length) return null;
  let p = 0; let h = 0;
  const porDia = {}; const porFaixa = {}; const semanas = new Set();
  for (const c of validas) {
    const hc = horas(c); const pc = Number(c.passantes);
    p += pc; h += hc;
    const d = diaSemana(c.data); const f = faixa(c.horaInicio); const s = semana(c.data);
    if (d) { porDia[d] = porDia[d] || { p: 0, h: 0 }; porDia[d].p += pc; porDia[d].h += hc; }
    if (f) { porFaixa[f] = porFaixa[f] || { p: 0, h: 0 }; porFaixa[f].p += pc; porFaixa[f].h += hc; }
    if (s) semanas.add(s);
  }
  const ordemDia = (a, b) => DIAS.indexOf(a.chave) - DIAS.indexOf(b.chave);
  const ordemFaixa = (a, b) => ['manhã', 'tarde', 'noite'].indexOf(a.chave) - ['manhã', 'tarde', 'noite'].indexOf(b.chave);
  return {
    porHora: r1(p / h),
    pessoas: p,
    horas: Math.round(h * 100) / 100,
    contagens: validas.length,
    semanas: semanas.size,
    aviso: semanas.size < 2 ? AVISO_SEMANAS : null,
    porDiaSemana: media(porDia).sort(ordemDia),
    porFaixa: media(porFaixa).sort(ordemFaixa),
  };
}

// Item 5 — captura: só contagens com passantes e entradas
function captura(contagens) {
  const com = (contagens || []).filter((c) => has(c.passantes) && has(c.entradas) && Number(c.passantes) > 0);
  if (!com.length) return null;
  const soma = (l) => l.reduce((a, c) => ({ p: a.p + Number(c.passantes), e: a.e + Number(c.entradas) }), { p: 0, e: 0 });
  const t = soma(com);
  const grupos = {};
  for (const c of com) { const s = semana(c.data) || '?'; (grupos[s] = grupos[s] || []).push(c); }
  const porSemana = Object.keys(grupos).sort().map((s) => { const g = soma(grupos[s]); return { semana: s, passantes: g.p, entradas: g.e, pct: r1((g.e / g.p) * 100) }; });
  return {
    pct: r1((t.e / t.p) * 100),
    passantes: t.p,
    entradas: t.e,
    contagens: com.length,
    ignoradas: (contagens || []).length - com.length,
    porSemana,
    ultimaSemana: porSemana[porSemana.length - 1],
  };
}

const FAIXAS = {
  verde: 'Dentro do teto usado por franqueadores (12%)',
  amarelo: 'Acima de 12%, abaixo do limite de 15%',
  vermelho: 'Acima de 15%: pode comprometer o negócio',
};

// Item 6 — custo de ocupação de um mês. vendaSistema = venda do TenisCash no mês (ou null).
function ocupacao(row, vendaSistema) {
  const falta = [];
  const aluguel = num(row && row.aluguel); const condominio = num(row && row.condominio); const fundo = num(row && row.fundo);
  if (aluguel == null) falta.push('aluguel');
  if (condominio == null) falta.push('condomínio');
  if (fundo == null) falta.push('fundo de promoção');
  const vendaManual = num(row && row.venda);
  const venda = vendaManual != null ? vendaManual : num(vendaSistema);
  const vendaFonte = vendaManual != null ? 'manual' : (venda != null ? 'sistema' : null);
  if (venda == null || venda <= 0) falta.push('venda do mês');
  const base = { mes: row && row.mes, aluguel, condominio, fundo, outros: num(row && row.outros), venda, vendaFonte };
  if (venda != null && venda > 0) {
    base.comporta12 = cents(venda) * 12 / 10000;
    base.comporta15 = cents(venda) * 15 / 10000;
  }
  if (falta.length) return Object.assign(base, { pct: null, falta });
  const custoC = cents(aluguel) + cents(condominio) + cents(fundo);
  const vendaC = cents(venda);
  const cor = custoC * 100 <= vendaC * 12 ? 'verde' : (custoC * 100 <= vendaC * 15 ? 'amarelo' : 'vermelho');
  const out = Object.assign(base, { custo: custoC / 100, pct: r1((custoC / vendaC) * 100), cor, faixa: FAIXAS[cor], falta: [] });
  if (out.outros != null) out.pctComOutros = r1(((custoC + cents(out.outros)) / vendaC) * 100);
  return out;
}

function meses(de, ate) {
  const out = [];
  let [y, m] = de.split('-').map(Number);
  const [yf, mf] = ate.split('-').map(Number);
  while (y < yf || (y === yf && m <= mf)) { out.push(y + '-' + String(m).padStart(2, '0')); m += 1; if (m > 12) { m = 1; y += 1; } }
  return out;
}

// Item 7 — conferência depois de abrir. vendaReal(mes) → número ou null.
function conferencia(conf, vendaReal, mesAtual) {
  const prevista = num(conf && conf.vendaPrevistaMes);
  const abertura = conf && conf.dataAbertura ? isoDate(conf.dataAbertura) : null;
  if (prevista == null || prevista <= 0) return { prevista: null, abertura, falta: ['venda prevista'], meses: [] };
  if (!abertura) return { prevista, abertura: null, falta: ['data de abertura'], meses: [] };
  const lista = meses(abertura.slice(0, 7), mesAtual).map((mes) => {
    const real = num(vendaReal(mes));
    return { mes, real, pct: real == null ? null : r1((real / prevista) * 100), parcial: mes === mesAtual };
  });
  return { prevista, abertura, falta: [], meses: lista };
}

const vazio = (v) => !has(v) || (Array.isArray(v) && !v.length);

// Resumo do topo (uma linha por item). null = "falta dado".
function resumo(d) {
  const a = d.area || {};
  const area = vazio(a.primariaTempoMax) ? null : { tempoMax: Number(a.primariaTempoMax), concorrentes: (d.concorrentes || []).length };
  const fl = fluxo(d.contagens);
  const vis = d.visibilidade && !vazio(d.visibilidade.pontos) ? { pontos: d.visibilidade.pontos } : null;
  const viz = (d.vizinhos || []).length ? { mesmoCliente: d.vizinhos.filter((v) => v.mesmoCliente === 'sim').length, total: d.vizinhos.length } : null;
  const cap = captura(d.contagens);
  const ocs = (d.ocupacao || []).slice().sort((x, y) => String(y.mes).localeCompare(String(x.mes)));
  // último mês com a conta completa (mês com custo faltando não entra)
  const oc = ocs.map((o) => ocupacao(o, d.vendaSistema ? d.vendaSistema(o.mes) : null)).find((o) => o.pct != null) || null;
  const conf = conferencia(d.conferencia, d.vendaReal || (() => null), d.mesAtual);
  // último mês fechado; o mês corrente (parcial) só entra se for o único
  const comReal = conf.meses.filter((m) => m.pct != null && !m.parcial);
  if (!comReal.length) comReal.push(...conf.meses.filter((m) => m.pct != null));
  return {
    area,
    fluxo: fl ? { porHora: fl.porHora, semanas: fl.semanas } : null,
    visibilidade: vis,
    vizinhos: viz,
    captura: cap ? { pct: cap.ultimaSemana.pct, semana: cap.ultimaSemana.semana } : null,
    ocupacao: oc && oc.pct != null ? { pct: oc.pct, cor: oc.cor, mes: oc.mes } : null,
    conferencia: comReal.length ? comReal[comReal.length - 1] : null,
    eixoRaio: d.eixoRaio && d.eixoRaio.length ? { eixoPrincipal: d.eixoRaio[0].eixoPrincipal, eixoSecundario: d.eixoRaio[0].eixoSecundario, data: d.eixoRaio[0].data } : null,
  };
}

module.exports = { AVISO_SEMANAS, FAIXAS, has, horas, minutos, semana, fluxo, captura, ocupacao, conferencia, resumo, meses };
