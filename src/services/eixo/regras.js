// Eixo do Esporte (seção 18) — regras puras, sem banco.
// Viver no Esporte é a base (viver o esporte sem se movimentar); Começar, Praticar e Performar
// no Esporte são as fases. Em todo relatório, Viver aparece separado das três fases.
'use strict';

const EIXOS = ['VIVER', 'COMECAR', 'PRATICAR', 'PERFORMAR'];
const FASES = ['COMECAR', 'PRATICAR', 'PERFORMAR'];
// nome completo (etiqueta e o que o consumidor ou o cliente vê) e rótulo curto (telas internas)
const NOME = { VIVER: 'Viver no Esporte', COMECAR: 'Começar no Esporte', PRATICAR: 'Praticar no Esporte', PERFORMAR: 'Performar no Esporte' };
const CURTO = { VIVER: 'Viver', COMECAR: 'Começar', PRATICAR: 'Praticar', PERFORMAR: 'Performar' };
const ORDEM = { VIVER: 0, COMECAR: 1, PRATICAR: 2, PERFORMAR: 3 };

const ehEixo = (e) => EIXOS.includes(e);
const ehFase = (e) => FASES.includes(e);

class EixoInvalido extends Error { constructor(m) { super(m); this.status = 400; } }

// item 2.1: o nível escolhido marca os eixos. Nas fases a regra é cumulativa.
function eixosDoNivel(nivel) {
  if (nivel === 'VIVER') return ['VIVER'];
  const i = FASES.indexOf(nivel);
  if (i < 0) throw new EixoInvalido('Nível inválido.');
  return FASES.slice(0, i + 1);
}

function normalizar(eixos) {
  const lista = Array.isArray(eixos) ? eixos : [];
  for (const e of lista) if (!ehEixo(e)) throw new EixoInvalido('Eixo inválido: ' + e);
  return [...new Set(lista)].sort((a, b) => ORDEM[a] - ORDEM[b]);
}

// produto de fase não acende Viver; produto de Viver não acende fase. Vazio = sem eixo.
function validarEixos(eixos) {
  const n = normalizar(eixos);
  if (n.includes('VIVER') && n.some(ehFase)) throw new EixoInvalido('Produto de fase não pode ser Viver');
  return n;
}

// item 2.2: fase mais alta marcada; produto de Viver = Viver; sem eixo = null
function eixoPrincipal(eixos) {
  const n = (eixos || []).filter(ehEixo);
  if (!n.length) return null;
  const fases = n.filter(ehFase);
  if (!fases.length) return 'VIVER';
  return fases.sort((a, b) => ORDEM[b] - ORDEM[a])[0];
}

const somaDias = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

// item 5.1: itens para a própria pessoa no prazo; nível = fase mais alta entre os eixos principais;
// só Viver = Viver; nada no prazo = null (falta dado).
// itens: [{ dia: 'AAAA-MM-DD', principal, paraPropria }]
function nivelCalculado(itens, { hoje, prazoDias = 180 } = {}) {
  const desde = somaDias(hoje, -prazoDias);
  const noPrazo = (itens || []).filter((i) => i.paraPropria !== false && i.principal && i.dia >= desde && i.dia <= hoje);
  if (!noPrazo.length) return null;
  const fases = noPrazo.map((i) => i.principal).filter(ehFase);
  if (!fases.length) return 'VIVER';
  return fases.sort((a, b) => ORDEM[b] - ORDEM[a])[0];
}

// item 5.2: a pergunta da venda e o nível de cada resposta
const PERGUNTA = 'Vai começar, já pratica, participa de provas ou joga em algum clube?';
const RESPOSTAS = [
  ['COMECAR', 'Vai começar'],
  ['PRATICAR', 'Já pratica'],
  ['PERFORMAR', 'Participa de provas ou joga em algum clube'],
  ['VIVER', 'Nenhuma: usa no dia a dia'],
];

// item 6.3: pessoa numa fase comprando produto de fase que não tem a fase dela acesa.
// Pessoa em Viver nunca conta. Produto sem eixo ou só de Viver não entra (não é produto de fase).
function produtoSemFaseDaPessoa(eixoPessoa, eixosProduto) {
  if (!ehFase(eixoPessoa)) return false;
  const e = (eixosProduto || []).filter(ehEixo);
  if (!e.some(ehFase)) return false;
  return !e.includes(eixoPessoa);
}

// item 5.6: sinal de desistência, detectado na venda para a própria pessoa.
// historico: itens anteriores da pessoa [{ dia, principal, paraPropria, esporte, saleId }]
// venda: { itens: [{ principal }], paraPropria, eixoPessoa }
// Sinal = a pessoa já comprou item de fase para si e (a) esta compra é só de Viver, ou
// (b) o vendedor confirmou Viver no Esporte. Devolve o último item de fase, ou null.
function sinalDesistencia(historico, venda) {
  if (!venda || venda.paraPropria === false) return null;
  const fasesAntes = (historico || []).filter((i) => i.paraPropria !== false && ehFase(i.principal))
    .sort((a, b) => String(a.dia).localeCompare(String(b.dia)));
  if (!fasesAntes.length) return null;
  const principais = (venda.itens || []).map((i) => i.principal).filter(Boolean);
  const soViver = principais.length > 0 && principais.every((p) => p === 'VIVER');
  if (!soViver && venda.eixoPessoa !== 'VIVER') return null;
  if (principais.some(ehFase)) return null; // comprou fase de novo: não desistiu
  const ultima = fasesAntes[fasesAntes.length - 1];
  return { ultimaFase: ultima, motivo: soViver ? 'compra' : 'campo' };
}

function perguntaDesistencia(esporte) {
  const e = String(esporte || '').trim();
  return e ? `E aí, ainda tá praticando ${e.toLowerCase()}?` : 'E aí, ainda tá praticando?';
}

const RESPOSTAS_SINAL = [
  ['CONTINUA', 'Continua praticando'],
  ['PAROU', 'Parou'],
  ['COMPRA_FORA', 'Continua, mas compra em outro lugar'],
  ['SEM_RESPOSTA', 'Sem resposta'],
];

// ---------------------------------------------------------------- contas do card (item 6)
const r1 = (v) => (v == null ? null : Math.sign(v) * Math.round(Math.abs(v) * 10 + 1e-9) / 10);
const pct = (a, b) => (b ? (a / b) * 100 : null);

// item 6.1: itens [{ qtd, valor, principal }]
function vendaPorEixo(itens) {
  const base = () => ({ pecas: 0, valor: 0 });
  const por = { VIVER: base(), COMECAR: base(), PRATICAR: base(), PERFORMAR: base() };
  const semEixo = base();
  let total = 0;
  for (const i of itens || []) {
    const q = Number(i.qtd) || 0; const v = Number(i.valor) || 0;
    total += q;
    const alvo = i.principal && por[i.principal] ? por[i.principal] : semEixo;
    alvo.pecas += q; alvo.valor += v;
  }
  if (!total) return null;
  const pecasFase = FASES.reduce((s, f) => s + por[f].pecas, 0);
  const fases = FASES.map((f) => ({ eixo: f, pecas: por[f].pecas, valor: Math.round(por[f].valor * 100) / 100, pct: pecasFase ? pct(por[f].pecas, pecasFase) : null }));
  return {
    total, pecasFase, fases,
    viver: { pecas: por.VIVER.pecas, valor: Math.round(por.VIVER.valor * 100) / 100, pct: pct(por.VIVER.pecas, total) },
    semEixo: { pecas: semEixo.pecas, valor: Math.round(semEixo.valor * 100) / 100 },
  };
}

// item 6.2: vendidas ÷ (estoque no início + entradas) × 100
function giro(estoqueInicio, entradas, vendidas) {
  const disp = (Number(estoqueInicio) || 0) + (Number(entradas) || 0);
  if (!disp) return null;
  return pct(Number(vendidas) || 0, disp);
}

// ranking: [{ loja, pct }] do menor para o maior
const ranking = (lista) => (lista || []).filter((x) => x.pct != null).sort((a, b) => a.pct - b.pct);

// item 6.3: acerto do histórico e quanto o vendedor pergunta
function acertoHistorico(vendas) {
  const dois = (vendas || []).filter((v) => v.confirmado && v.calculado);
  if (!dois.length) return null;
  return pct(dois.filter((v) => v.confirmado === v.calculado).length, dois.length);
}

// Etiqueta (dono 27/12): só o que foi marcado. Esportes com as mesmas fases ficam juntos; principal primeiro.
function gruposEtiqueta(prod, nomes) {
  if (!prod) return [];
  if (prod.viver) return [{ esportes: prod.principal ? [nomes[prod.principal] || prod.principal] : [], eixos: ['VIVER'] }];
  const ids = Object.keys(prod.esportes || {}).sort((a, b) => (a === prod.principal ? -1 : b === prod.principal ? 1 : 0));
  const g = [];
  for (const id of ids) {
    const fases = FASES.filter((f) => (prod.esportes[id] || []).includes(f)).reverse();
    if (!fases.length) continue;
    const k = fases.join(',');
    let x = g.find((y) => y.k === k);
    if (!x) g.push(x = { k, esportes: [], eixos: fases });
    x.esportes.push(nomes[id] || id);
  }
  return g.map(({ esportes, eixos }) => ({ esportes, eixos }));
}
module.exports = {
  EIXOS, FASES, NOME, CURTO, ORDEM, ehEixo, ehFase, EixoInvalido,
  eixosDoNivel, normalizar, validarEixos, eixoPrincipal, nivelCalculado, somaDias,
  PERGUNTA, RESPOSTAS, produtoSemFaseDaPessoa, sinalDesistencia, perguntaDesistencia, RESPOSTAS_SINAL,
  vendaPorEixo, giro, ranking, acertoHistorico, r1, pct,
};

// ================================================================ Seção 18.1 — eixo por esporte
// O produto tem as fases marcadas em cada esporte que atende, um esporte principal (obrigatório
// para produto de fase) e a opção Viver (sem fase em esporte nenhum; esporte opcional).
// esportes: { [esporteId]: ['COMECAR', ...] }

function fasesDoNivel(nivel) {
  const i = FASES.indexOf(nivel);
  if (i < 0) throw new EixoInvalido('Nível inválido.');
  return FASES.slice(0, i + 1);
}

function normalizarFases(eixos) {
  const lista = Array.isArray(eixos) ? eixos : [];
  for (const e of lista) if (!ehFase(e)) throw new EixoInvalido(e === 'VIVER' ? 'Produto de fase não pode ser Viver' : 'Fase inválida: ' + e);
  return [...new Set(lista)].sort((a, b) => ORDEM[a] - ORDEM[b]);
}

// valida e normaliza a classificação de um produto. Devolve { viver, principal, esportes }.
function validarProduto({ viver, principal, esportes } = {}) {
  const out = {};
  for (const [id, eixos] of Object.entries(esportes || {})) {
    const k = String(id || '').trim();
    if (!k) continue;
    const f = normalizarFases(eixos);
    if (f.length) out[k] = f;
  }
  const temFase = Object.keys(out).length > 0;
  const p = principal ? String(principal).trim() : null;
  if (viver === true) {
    if (temFase) throw new EixoInvalido('Produto de fase não pode ser Viver');
    return { viver: true, principal: p || null, esportes: {} };
  }
  if (!temFase) return { viver: false, principal: null, esportes: {} };
  if (!p) throw new EixoInvalido('Escolha o esporte principal');
  if (!out[p]) throw new EixoInvalido('O esporte principal tem que ser um dos esportes marcados.');
  return { viver: false, principal: p, esportes: out };
}

// fase mais alta marcada num esporte (null se o produto não atende o esporte)
function eixoNoEsporte(esportes, id) { return eixoPrincipal((esportes || {})[id] || []); }

// eixos que valem para a faixa da parede e a etiqueta: os do esporte principal (ou Viver)
function eixosEfetivos(prod) {
  if (!prod) return [];
  if (prod.viver) return ['VIVER'];
  return prod.principal ? ((prod.esportes || {})[prod.principal] || []).slice() : [];
}

// item 6.1 / 5.3: em que esporte e eixo um item vendido conta. Esporte da compra se o produto o
// atende; senão o esporte principal. Produto de Viver conta em Viver (no esporte principal, se houver).
function esporteDaVenda(prod, esporteCompra) {
  if (!prod) return { esporte: null, eixo: null };
  if (prod.viver) return { esporte: prod.principal || null, eixo: 'VIVER' };
  const e = esporteCompra && (prod.esportes || {})[esporteCompra] ? esporteCompra : prod.principal;
  return { esporte: e || null, eixo: e ? eixoNoEsporte(prod.esportes, e) : null };
}

// item 5.3: nível por esporte. itens: [{ dia, principal, paraPropria, esporte }]
function nivelPorEsporte(itens, opts) {
  const grupos = {};
  for (const i of itens || []) { if (!i.esporte) continue; (grupos[i.esporte] = grupos[i.esporte] || []).push(i); }
  const out = {};
  for (const [e, lista] of Object.entries(grupos)) { const n = nivelCalculado(lista, opts); if (n) out[e] = n; }
  return out;
}

// item 5.1: esporte que abre preenchido na venda = esporte principal do item de fase mais alto
function esporteSugerido(prods) {
  const fase = (prods || []).filter((p) => p && !p.viver && p.principal)
    .map((p) => ({ p, e: eixoNoEsporte(p.esportes, p.principal) })).filter((x) => x.e)
    .sort((a, b) => ORDEM[b.e] - ORDEM[a.e]);
  return fase.length ? fase[0].p.principal : null;
}

// item 3.3 (etiqueta): "Também: Academia · Começar, Praticar"
function linhaTambem(prod, nomes, { curta = false } = {}) {
  if (!prod || prod.viver) return null;
  const outros = Object.keys(prod.esportes || {}).filter((id) => id !== prod.principal)
    .sort((a, b) => String((nomes || {})[a] || a).localeCompare(String((nomes || {})[b] || b), 'pt-BR'));
  if (!outros.length) return null;
  const nome = (id) => (nomes || {})[id] || id;
  return 'Também: ' + outros.map((id) => (curta ? nome(id) : nome(id) + ' · ' + prod.esportes[id].map((f) => CURTO[f]).join(', '))).join(curta ? ', ' : ' | ');
}

Object.assign(module.exports, { fasesDoNivel, normalizarFases, validarProduto, eixoNoEsporte, eixosEfetivos, esporteDaVenda, nivelPorEsporte, esporteSugerido, linhaTambem, gruposEtiqueta });
