#!/usr/bin/env node
// Agente do treino do atendimento (dono 29/12/2026) — roda no notebook do dono, chamado pela
// tarefa agendada de 15 em 15 min. O Claude do plano do dono escreve as propostas; nada de API paga.
//
//   node scripts/treino-agente.js fila                 → mensagens esperando proposta (ou "FILA VAZIA")
//   node scripts/treino-agente.js produtos "bondi 9"   → estoque real (mesma busca da IA de atendimento)
//   node scripts/treino-agente.js proposta 12 arq.json → grava {intencao, proposta} e manda o cartão ao dono
//
// A senha da rota fica em C:/Users/dougl/.teniscash/route-guards.env (ROUTE_GUARD_TREINO) e nunca é impressa.
const fs = require('fs');
const os = require('os');
const path = require('path');

const BASE = (process.env.TENISCASH_URL || 'https://teniscash.com.br').replace(/\/$/, '');

function guard() {
  const p = path.join(os.homedir(), '.teniscash', 'route-guards.env');
  const m = fs.existsSync(p) && fs.readFileSync(p, 'utf8').match(/^ROUTE_GUARD_TREINO=(.+)$/m);
  if (!m) { console.error('Sem ROUTE_GUARD_TREINO em ' + p); process.exit(2); }
  return m[1].trim();
}

async function chamar(metodo, rota, corpo) {
  const r = await fetch(BASE + '/api/whatsapp/treino/agente' + rota, {
    method: metodo,
    headers: { 'x-guard': guard(), 'Content-Type': 'application/json' },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const t = await r.text();
  let j; try { j = JSON.parse(t); } catch (e) { throw new Error('resposta não é JSON (HTTP ' + r.status + ')'); }
  if (r.status >= 400 && r.status !== 409) throw new Error((j && j.error) || 'HTTP ' + r.status);
  return j;
}

(async () => {
  const [cmd, a, b] = process.argv.slice(2);
  if (cmd === 'fila') {
    const j = await chamar('GET', '/fila');
    if (!j.ligado) return console.log('TREINO DESLIGADO');
    if (!j.itens || !j.itens.length) return console.log('FILA VAZIA');
    return console.log(JSON.stringify(j, null, 2));
  }
  if (cmd === 'produtos') return console.log(JSON.stringify(await chamar('GET', '/produtos?q=' + encodeURIComponent(a || '')), null, 2));
  if (cmd === 'proposta') {
    const corpo = JSON.parse(fs.readFileSync(b, 'utf8'));
    return console.log(JSON.stringify(await chamar('POST', '/' + Number(a) + '/proposta', corpo)));
  }
  console.log('uso: fila | produtos "<busca>" | proposta <id> <arquivo.json>');
})().catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
