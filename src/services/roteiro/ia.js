// Seção 19 — as duas chamadas à IA: pesquisa (com busca na web) e escrita (só com a ficha).
// Dono 28/12/2026: "Faça isso sem precisar de crédito em api". Primeiro vai o Google Gemini (GOOGLE_API_KEY,
// uso gratuito, com busca no Google); a Anthropic só entra se não houver a chave do Google.
// O cliente da Anthropic é injetável (os testes passam um falso, sem rede).
'use strict';

const fs = require('fs');
const path = require('path');
const R = require('./regras');

const MODELO = () => process.env.ROTEIRO_MODELO || 'claude-sonnet-5-5';
const TEMPO_PESQUISA = 120000;
const TEMPO_ESCRITA = 60000;

class SemChave extends Error { constructor() { super('Falta configurar a chave da IA'); this.status = 503; this.code = 'SEM_CHAVE'; } }
class SemCredito extends Error { constructor() { super('A conta da IA (Anthropic) está sem crédito.'); this.status = 503; this.code = 'SEM_CREDITO'; } }
// erro da API que não é do produto: chave errada ou conta sem crédito. Esses param tudo (não viram "pesquisa falhou").
function erroDaConta(e) {
  const m = String((e && e.message) || '');
  if (/credit balance is too low/i.test(m)) return new SemCredito();
  if (e && (e.status === 401 || /invalid x-api-key|authentication_error/i.test(m))) return new SemChave();
  return null;
}
async function chamar(c, args) {
  try { return await c.messages.create(args); } catch (e) { throw erroDaConta(e) || e; }
}

function clientePadrao() {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new SemChave();
  const Anthropic = require('@anthropic-ai/sdk');
  return new Anthropic({ apiKey: key });
}

function textoDe(msg) {
  return (msg && msg.content ? msg.content : []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
}
// tira o JSON da resposta (aceita bloco ```json e texto em volta)
function lerJson(texto) {
  const t = String(texto || '').replace(/```(?:json)?/gi, '').trim();
  const i = t.indexOf('{'); const f = t.lastIndexOf('}');
  if (i < 0 || f <= i) return null;
  try { return JSON.parse(t.slice(i, f + 1)); } catch { return null; }
}
// domínios que a busca devolveu de verdade (resultados e citações), para não aceitar link inventado
function dominiosVistos(content) {
  const vistos = new Set();
  const visitar = (x) => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) { x.forEach(visitar); return; }
    if ((x.type === 'web_search_result' || x.type === 'web_search_result_location') && x.url) { const d = R.dominio(x.url); if (d) vistos.add(d); }
    for (const v of Object.values(x)) if (v && typeof v === 'object') visitar(v);
  };
  visitar(content);
  return vistos;
}
function comPrazo(promessa, ms, msg) {
  let t;
  return Promise.race([promessa, new Promise((_, rej) => { t = setTimeout(() => rej(Object.assign(new Error(msg), { status: 504 })), ms); })]).finally(() => clearTimeout(t));
}


// ------------------------------------------------------------- Google Gemini (sem crédito)
const GEMINI = () => process.env.ROTEIRO_GEMINI_MODELO || process.env.GEMINI_VISION_MODEL || 'gemini-3.6-flash';
const GEMINI_RESERVA = 'gemini-2.5-flash';
const temGemini = () => !!process.env.GOOGLE_API_KEY;
async function geminiChamar({ system, texto, buscar = false, json = false, maxTokens = 4000, ms }, fetchFn = fetch) {
  const corpo = {
    system_instruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: texto }] }],
    generationConfig: { temperature: buscar ? 0.2 : 0.8, maxOutputTokens: maxTokens, ...(json ? { responseMimeType: 'application/json' } : {}) },
    ...(buscar ? { tools: [{ google_search: {} }] } : {}),
  };
  let ultimo = null;
  for (const modelo of [...new Set([GEMINI(), GEMINI_RESERVA])]) {
    const r = await fetchFn(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent`, {
      method: 'POST', headers: { 'x-goog-api-key': process.env.GOOGLE_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo), signal: AbortSignal.timeout(ms),
    });
    const raw = await r.text();
    if (r.ok) {
      const j = JSON.parse(raw);
      const cand = (j.candidates || [])[0] || {};
      return { texto: ((cand.content && cand.content.parts) || []).map((x) => x.text || '').join('\n').trim(), grounding: cand.groundingMetadata || null, modelo };
    }
    let msg = raw.slice(0, 300); try { msg = JSON.parse(raw).error.message || msg; } catch (_) {}
    ultimo = Object.assign(new Error(`Gemini ${r.status}: ${msg}`), { status: 502 });
    if (r.status !== 404 && r.status !== 400) break; // modelo inexistente: tenta o de reserva
  }
  throw ultimo;
}
// domínios das páginas que a busca do Google usou de verdade
function dominiosDoGoogle(g) {
  const out = new Set();
  for (const c of (g && g.groundingChunks) || []) {
    const t = String((c.web && c.web.title) || '').trim().toLowerCase().replace(/^www\./, '');
    if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(t)) out.add(t);
    const d = c.web && c.web.uri ? R.dominio(c.web.uri) : null;
    if (d && !/vertexaisearch|googleusercontent|google\.com$/.test(d)) out.add(d);
  }
  return out;
}
// fontes de um trecho: as páginas que o Google ligou ao pedaço da resposta onde o trecho está
function fontesDoTrecho(g, trecho) {
  const alvo = R.semAcento(trecho).slice(0, 40);
  if (!g || !alvo) return [];
  const chunks = g.groundingChunks || [];
  const out = new Set();
  for (const s of g.groundingSupports || []) {
    const seg = R.semAcento((s.segment && s.segment.text) || '');
    if (!seg.includes(alvo)) continue;
    for (const i of s.groundingChunkIndices || []) {
      const c = chunks[i] && chunks[i].web; if (!c) continue;
      const t = String(c.title || '').trim().toLowerCase().replace(/^www\./, '');
      out.add(/^[a-z0-9.-]+\.[a-z]{2,}$/.test(t) ? 'https://' + t : c.uri);
    }
  }
  return [...out].filter(Boolean);
}
function completarFontes(bruto, g) {
  for (const lista of [bruto.fatos, bruto.para_que_serve]) {
    for (const f of Array.isArray(lista) ? lista : []) {
      if (!f || typeof f !== 'object') continue;
      const extra = fontesDoTrecho(g, f.fato || f.uso || '');
      f.fontes = [...new Set([...(Array.isArray(f.fontes) ? f.fontes : []), ...extra])];
    }
  }
  return bruto;
}

// ------------------------------------------------------------- Groq (grátis; IA_GRATIS_* já no Railway)
// Pesquisa: groq/compound (busca na web embutida) e, de reserva, gpt-oss-120b com browser_search.
const temGroq = () => /groq\.com/i.test(process.env.IA_GRATIS_URL || '') && !!String(process.env.IA_GRATIS_KEY || process.env.GROQ_API_KEY || '').trim();
// só presença (nunca o valor), para a tela de Ajustes mostrar qual IA está pronta
const estadoIA = () => ({ groq: /groq\.com/i.test(process.env.IA_GRATIS_URL || ''), groqChave: !!String(process.env.IA_GRATIS_KEY || '').trim(), groqKey: !!process.env.GROQ_API_KEY, google: !!process.env.GOOGLE_API_KEY, anthropic: !!process.env.ANTHROPIC_API_KEY, usando: ordem() });
async function groqChamar({ system, texto, modelo, tools, json = false, maxTokens = 4000, ms }, fetchFn = fetch) {
  const corpo = { model: modelo, max_tokens: maxTokens, temperature: tools ? 0.2 : 0.8,
    messages: [{ role: 'system', content: system }, { role: 'user', content: texto }],
    ...(tools ? { tools } : {}), ...(json ? { response_format: { type: 'json_object' } } : {}) };
  const r = await fetchFn(process.env.IA_GRATIS_URL, { method: 'POST',
    headers: { Authorization: `Bearer ${String(process.env.IA_GRATIS_KEY || process.env.GROQ_API_KEY || '').trim()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo), signal: AbortSignal.timeout(ms) });
  const raw = await r.text();
  if (!r.ok) { let m = raw.slice(0, 300); try { m = JSON.parse(raw).error.message || m; } catch (_) {} throw Object.assign(new Error(`Groq ${r.status}: ${m}`), { status: 502 }); }
  const j = JSON.parse(raw);
  const msg = (j.choices && j.choices[0] && j.choices[0].message) || {};
  return { texto: String(msg.content || '').trim(), executados: msg.executed_tools || [], modelo };
}
// domínios das páginas que a busca do Groq abriu de verdade
function dominiosDoGroq(executados) {
  const out = new Set();
  const visitar = (x) => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) { x.forEach(visitar); return; }
    if (typeof x.url === 'string') { const d = R.dominio(x.url); if (d) out.add(d); }
    for (const v of Object.values(x)) if (v && typeof v === 'object') visitar(v);
  };
  visitar(executados);
  // texto de saída da ferramenta também traz links
  for (const e of executados || []) for (const m of String((e && e.output) || '').matchAll(/https?:\/\/[^\s)"'\]]+/g)) { const d = R.dominio(m[0]); if (d) out.add(d); }
  return out;
}

const INSTRUCAO_PESQUISA = (max) => `Você pesquisa um produto esportivo na internet para uma loja não errar ao falar dele.
Faça no máximo ${max} buscas. Ordem das fontes: primeiro o site oficial da marca; depois grandes varejistas e sites de review especializados.
Nunca use fórum, comentário de cliente ou rede social como fonte.
Confira se o produto encontrado é o mesmo do cadastro (nome e modelo batem). Se não achar o modelo exato, diga produto_encontrado: false.
Para cada fato (tecnologia, material, sensação descrita pela marca, especificação como peso e drop) e para cada uso indicado, liste os links exatos onde ele aparece.
Se duas fontes disserem coisas diferentes sobre o mesmo ponto (ex.: um site indica caminhada e outro corrida), marque "contradito": true e liste o caso em "contradicoes".
Escreva os fatos em português, curtos e literais (sem exagero, sem opinião).
Responda só com JSON, sem texto antes ou depois:
{"produto_encontrado": true, "modelo_encontrado": "...", "para_que_serve": [{"uso": "caminhada", "fontes": ["https://..."]}],
 "fatos": [{"fato": "palmilha com suporte de arco", "tipo": "tecnologia|material|sensacao|especificacao", "fontes": ["https://..."], "contradito": false}],
 "contradicoes": [{"assunto": "...", "fontes": ["https://...", "https://..."]}], "alertas": ["..."]}`;

// Item 3.1. entrada: { nome, marca, codigo, ean, categoria } — aqui (e só aqui) vão nome e marca.
// Ordem (dono 28/12/2026: "Já tem saldo na antropic"): Anthropic primeiro; Groq e Gemini de reserva.
// Se uma falhar (sem crédito, chave sem permissão, fora do ar), tenta a próxima.
function ordem() {
  const o = [];
  if (process.env.ANTHROPIC_API_KEY) o.push('anthropic');
  if (temGroq()) o.push('groq');
  if (temGemini()) o.push('gemini');
  return o;
}
async function emOrdem(nome, passos) {
  const erros = [];
  for (const [prov, fn] of passos) {
    try { return await fn(); } catch (e) { erros.push(e); console.error(`[roteiro] ${nome} ${prov}:`, e.message); }
  }
  if (!passos.length) throw new SemChave();
  if (erros.length === 1) throw erros[0];
  throw Object.assign(new Error(erros.map((x) => x.message).join(' | ')), { status: 502 });
}

async function pesquisarAnthropic(c, pedido, maxBuscas, modelo) {
  const messages = [{ role: 'user', content: `Pesquise este produto e responda o JSON:\n${JSON.stringify(pedido)}` }];
  const tools = [{ type: 'web_search_20260318', name: 'web_search', max_uses: maxBuscas, user_location: { type: 'approximate', country: 'BR', timezone: 'America/Fortaleza' } }];
  let msg = null; const conteudo = [];
  const corrida = (async () => {
    for (let i = 0; i < 4; i++) {
      msg = await chamar(c, { model: modelo, max_tokens: 6000, system: INSTRUCAO_PESQUISA(maxBuscas), tools, messages });
      conteudo.push(...(msg.content || []));
      if (msg.stop_reason !== 'pause_turn') break;
      messages.push({ role: 'assistant', content: msg.content });
    }
  })();
  await comPrazo(corrida, TEMPO_PESQUISA, 'A pesquisa passou de 120 segundos.');
  const bruto = lerJson(textoDe(msg));
  if (!bruto) throw Object.assign(new Error('A pesquisa não devolveu JSON.'), { status: 502 });
  const buscas = (msg.usage && msg.usage.server_tool_use && msg.usage.server_tool_use.web_search_requests) || null;
  return { bruto, vistos: dominiosVistos(conteudo), buscasUsadas: buscas, modelo };
}
async function pesquisarGroq(pedido, maxBuscas, fetchFn) {
  let ultimo = null;
  for (const [m, tools] of [['groq/compound', null], ['openai/gpt-oss-120b', [{ type: 'browser_search' }]]]) {
    try {
      const r = await groqChamar({ system: INSTRUCAO_PESQUISA(maxBuscas), texto: `Pesquise este produto na internet e responda o JSON:\n${JSON.stringify(pedido)}`, modelo: m, tools, maxTokens: 6000, ms: TEMPO_PESQUISA }, fetchFn);
      const bruto = lerJson(r.texto);
      if (!bruto) throw Object.assign(new Error(`${m}: a pesquisa não devolveu JSON.`), { status: 502 });
      const vistos = dominiosDoGroq(r.executados);
      if (!vistos.size) throw Object.assign(new Error(`${m}: a busca na web não rodou.`), { status: 502 });
      return { bruto, vistos, buscasUsadas: r.executados.length || null, modelo: m };
    } catch (e) { ultimo = e; }
  }
  throw ultimo;
}
async function pesquisarGemini(pedido, maxBuscas, fetchFn) {
  const r = await geminiChamar({ system: INSTRUCAO_PESQUISA(maxBuscas), texto: `Pesquise este produto no Google e responda o JSON:\n${JSON.stringify(pedido)}`, buscar: true, maxTokens: 6000, ms: TEMPO_PESQUISA }, fetchFn);
  const bruto = lerJson(r.texto);
  if (!bruto) throw Object.assign(new Error('A pesquisa não devolveu JSON.'), { status: 502 });
  const g = r.grounding;
  return { bruto: completarFontes(bruto, g), vistos: dominiosDoGoogle(g), buscasUsadas: ((g && g.webSearchQueries) || []).length || null, modelo: r.modelo };
}

async function pesquisar(entrada, { cliente, maxBuscas = 5, modelo = MODELO(), fetchFn } = {}) {
  const pedido = {
    nome: entrada.nome, marca: entrada.marca || null, codigo: entrada.codigo || null, ean: entrada.ean || null, categoria: entrada.categoria || null,
  };
  if (cliente) return pesquisarAnthropic(cliente, pedido, maxBuscas, modelo);
  return emOrdem('pesquisa', ordem().map((p) => [p, p === 'anthropic' ? () => pesquisarAnthropic(clientePadrao(), pedido, maxBuscas, modelo)
    : p === 'groq' ? () => pesquisarGroq(pedido, maxBuscas, fetchFn) : () => pesquisarGemini(pedido, maxBuscas, fetchFn)]));
}

let instrucaoCache = null;
function instrucao() {
  if (!instrucaoCache) instrucaoCache = fs.readFileSync(path.join(__dirname, '..', '..', 'roteiro', 'instrucao.md'), 'utf8');
  return instrucaoCache.replace('{{PROIBIDAS}}', R.PROIBIDAS.join(', '));
}

// Item 4.1. Só a ficha vai (sem nome, marca, preço e lojas). erros: lista da tentativa anterior.
async function escreverAnthropic(c, texto, modelo) {
  const msg = await comPrazo(chamar(c, { model: modelo, max_tokens: 2000, system: instrucao(), messages: [{ role: 'user', content: texto }] }),
    TEMPO_ESCRITA, 'A escrita do roteiro passou de 60 segundos.');
  const json = lerJson(textoDe(msg));
  if (!json) throw Object.assign(new Error('A IA não devolveu o roteiro em JSON.'), { status: 502 });
  return { json, modelo, pedido: texto };
}
async function escreverGratis(prov, texto, fetchFn) {
  const r = prov === 'groq'
    ? await groqChamar({ system: instrucao(), texto, modelo: process.env.IA_GRATIS_MODEL || 'openai/gpt-oss-120b', json: true, maxTokens: 3000, ms: TEMPO_ESCRITA }, fetchFn)
    : await geminiChamar({ system: instrucao(), texto, json: true, maxTokens: 3000, ms: TEMPO_ESCRITA }, fetchFn);
  const json = lerJson(r.texto);
  if (!json) throw Object.assign(new Error('A IA não devolveu o roteiro em JSON.'), { status: 502 });
  return { json, modelo: r.modelo, pedido: texto };
}
async function escrever(ficha, { cliente, modelo = MODELO(), erros = null, fetchFn } = {}) {
  let texto = `Ficha:\n${JSON.stringify(ficha)}`;
  if (erros && erros.length) texto += `\n\nA versão anterior foi reprovada por: ${erros.map((e) => `${e.campo}: ${e.erro}`).join('; ')}. Escreva de novo sem esses erros.`;
  if (cliente) return escreverAnthropic(cliente, texto, modelo);
  return emOrdem('escrita', ordem().map((p) => [p, p === 'anthropic' ? () => escreverAnthropic(clientePadrao(), texto, modelo) : () => escreverGratis(p, texto, fetchFn)]));
}

const iaConfigurada = () => ordem().length > 0;
const modeloAtual = () => ordem().map((p) => (p === 'anthropic' ? MODELO() : p === 'groq' ? 'Groq' : GEMINI())).join(' → ');

module.exports = { emOrdem, estadoIA, temGroq, dominiosDoGroq, iaConfigurada, modeloAtual, temGemini, dominiosDoGoogle, fontesDoTrecho, completarFontes, pesquisar, escrever, instrucao, lerJson, dominiosVistos, SemChave, SemCredito, erroDaConta, MODELO, clientePadrao };
