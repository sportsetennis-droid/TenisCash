// Seção 19 — as duas chamadas à IA: pesquisa (com busca na web) e escrita (só com a ficha).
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
async function pesquisar(entrada, { cliente, maxBuscas = 5, modelo = MODELO() } = {}) {
  const c = cliente || clientePadrao();
  const pedido = {
    nome: entrada.nome, marca: entrada.marca || null, codigo: entrada.codigo || null, ean: entrada.ean || null, categoria: entrada.categoria || null,
  };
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

let instrucaoCache = null;
function instrucao() {
  if (!instrucaoCache) instrucaoCache = fs.readFileSync(path.join(__dirname, '..', '..', 'roteiro', 'instrucao.md'), 'utf8');
  return instrucaoCache.replace('{{PROIBIDAS}}', R.PROIBIDAS.join(', '));
}

// Item 4.1. Só a ficha vai (sem nome, marca, preço e lojas). erros: lista da tentativa anterior.
async function escrever(ficha, { cliente, modelo = MODELO(), erros = null } = {}) {
  const c = cliente || clientePadrao();
  let texto = `Ficha:\n${JSON.stringify(ficha)}`;
  if (erros && erros.length) texto += `\n\nA versão anterior foi reprovada por: ${erros.map((e) => `${e.campo}: ${e.erro}`).join('; ')}. Escreva de novo sem esses erros.`;
  const msg = await comPrazo(chamar(c, { model: modelo, max_tokens: 2000, system: instrucao(), messages: [{ role: 'user', content: texto }] }),
    TEMPO_ESCRITA, 'A escrita do roteiro passou de 60 segundos.');
  const json = lerJson(textoDe(msg));
  if (!json) throw Object.assign(new Error('A IA não devolveu o roteiro em JSON.'), { status: 502 });
  return { json, modelo, pedido: texto };
}

module.exports = { pesquisar, escrever, instrucao, lerJson, dominiosVistos, SemChave, SemCredito, erroDaConta, MODELO, clientePadrao };
