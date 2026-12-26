#!/usr/bin/env node
// Seção 15 — Gestão: Avaliação de ponto. Os 13 testes obrigatórios.
// Uso: node scripts/test-avaliacao-ponto.js   (não precisa de banco)
'use strict';

const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const express = require('express');
const calc = require('../src/services/gestao/avaliacaoPontoCalc');
const ponto = require('../src/services/gestao/avaliacaoPonto');
const textos = require('../src/services/gestao/avaliacaoPontoTextos');
const { criarRouter, redirecionarAcento } = require('../src/routes/gestao');

let ok = 0; let falhou = 0;
async function t(nome, fn) {
  try { await fn(); ok += 1; console.log('  ✓ ' + nome); } catch (e) { falhou += 1; console.log('  ✗ ' + nome + '\n    ' + e.message); }
}

// app de teste: autenticação falsa pelo cabeçalho x-user, banco falso
function app() {
  const users = { a: { name: 'Admin', role: 'admin', active: true }, d: { name: 'Dono', role: 'superadmin', active: true }, v: { name: 'Vendedor', role: 'seller', active: true } };
  const db = {
    user: { findUnique: async ({ where }) => users[where.id] || null },
    store: { findMany: async () => [{ id: 's1', code: 'LOJA02', name: 'Bessa' }], findUnique: async () => null },
  };
  const auth = (req, res, next) => { if (!req.headers['x-user']) return res.status(401).json({ error: 'Token não fornecido' }); req.userId = req.headers['x-user']; next(); };
  const a = express();
  a.use(redirecionarAcento);
  a.use('/api/gestao', criarRouter({ db, auth }));
  a.get('/gestao', (_q, r) => r.send('ok'));
  return a;
}
function get(server, p, headers = {}) {
  return new Promise((resolve, reject) => {
    const { port } = server.address();
    http.get({ host: '127.0.0.1', port, path: p, headers }, (res) => {
      let body = ''; res.on('data', (c) => { body += c; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    }).on('error', reject);
  });
}
const cont = (data, hi, hf, passantes, entradas) => ({ data, horaInicio: hi, horaFim: hf, passantes, entradas });

(async () => {
  const server = http.createServer(app()).listen(0);
  await new Promise((r) => server.once('listening', r));
  console.log('Avaliação de ponto — testes da seção 15');

  await t('1. /gestão redireciona com 301 para /gestao', async () => {
    const r = await get(server, '/gest%C3%A3o');
    assert.strictEqual(r.status, 301); assert.strictEqual(r.headers.location, '/gestao');
    const r2 = await get(server, '/gest%C3%A3o/avaliacao-de-ponto');
    assert.strictEqual(r2.status, 301); assert.strictEqual(r2.headers.location, '/gestao/avaliacao-de-ponto');
  });

  await t('2. sem perfil de admin: acesso negado em /gestao e em /gestao/avaliacao-de-ponto', async () => {
    for (const p of ['/api/gestao/mecanismos', '/api/gestao/avaliacao-de-ponto/lojas', '/api/gestao/avaliacao-de-ponto/s1']) {
      assert.strictEqual((await get(server, p, { 'x-user': 'v' })).status, 403, p);
      assert.strictEqual((await get(server, p)).status, 401, p + ' sem login');
    }
    assert.strictEqual((await get(server, '/api/gestao/mecanismos', { 'x-user': 'a' })).status, 200);
    assert.strictEqual((await get(server, '/api/gestao/mecanismos', { 'x-user': 'd' })).status, 200);
    // as duas páginas só mostram o conteúdo depois que a API libera; sem isso mostram "Acesso negado"
    for (const f of ['gestao.html', 'gestao-avaliacao-ponto.html']) {
      let html = fs.readFileSync(path.join(__dirname, '../public', f), 'utf8');
      // o centro de comando usa o script compartilhado da Gestão (gestao-ui.js), que faz o bloqueio
      if (html.includes('/gestao-ui.js')) html += fs.readFileSync(path.join(__dirname, '../public/gestao-ui.js'), 'utf8');
      assert.ok(/status === 403/.test(html) && /Acesso negado/.test(html), f);
    }
  });

  await t('3. captura: 1.000 passantes e 80 entradas → 8,0%', () => {
    assert.strictEqual(calc.captura([cont('2026-12-01', '10:00', '11:00', 1000, 80)]).pct, 8.0);
  });

  await t('4. captura ignora contagem sem entradas → 8,0%', () => {
    const c = calc.captura([cont('2026-12-01', '10:00', '11:00', 1000, 80), cont('2026-12-01', '11:00', '12:00', 500, null)]);
    assert.strictEqual(c.pct, 8.0); assert.strictEqual(c.ignoradas, 1);
  });

  await t('5. fluxo médio: 120 em 1 h e 200 em 2 h → 106,7 pessoas por hora', () => {
    assert.strictEqual(calc.fluxo([cont('2026-12-01', '10:00', '11:00', 120), cont('2026-12-02', '14:00', '16:00', 200)]).porHora, 106.7);
  });

  await t('6. contagens na mesma semana → aviso de semanas', () => {
    const f = calc.fluxo([cont('2026-12-01', '10:00', '11:00', 120), cont('2026-12-03', '10:00', '11:00', 90)]);
    assert.strictEqual(f.semanas, 1); assert.strictEqual(f.aviso, 'O estudo recomenda contar por algumas semanas representativas.');
    const f2 = calc.fluxo([cont('2026-12-01', '10:00', '11:00', 120), cont('2026-12-09', '10:00', '11:00', 90)]);
    assert.strictEqual(f2.aviso, null);
  });

  const oc = (aluguel, condominio, fundo, venda) => calc.ocupacao({ mes: '2026-11', aluguel, condominio, fundo, venda });
  await t('7. ocupação R$ 13.320 / R$ 111.000 → 12,0%, verde', () => {
    const o = oc(10000, 2320, 1000, 111000); assert.strictEqual(o.pct, 12.0); assert.strictEqual(o.cor, 'verde');
    assert.strictEqual(o.comporta12, 13320); assert.strictEqual(o.comporta15, 16650);
  });
  await t('8. ocupação R$ 16.650 / R$ 111.000 → 15,0%, amarelo', () => {
    const o = oc(13000, 2650, 1000, 111000); assert.strictEqual(o.pct, 15.0); assert.strictEqual(o.cor, 'amarelo');
  });
  await t('9. ocupação R$ 17.000 / R$ 111.000 → 15,3%, vermelho', () => {
    const o = oc(14000, 2000, 1000, 111000); assert.strictEqual(o.pct, 15.3); assert.strictEqual(o.cor, 'vermelho');
  });
  await t('10. ocupação com condomínio vazio → falta dado (não calcula com zero)', () => {
    const o = oc(10000, null, 1000, 111000); assert.strictEqual(o.pct, null); assert.deepStrictEqual(o.falta, ['condomínio']);
    assert.strictEqual(oc(10000, '', 1000, 111000).pct, null);
  });

  await t('11. conferência: previsto R$ 100.000, real R$ 85.000 → 85,0%', () => {
    const c = calc.conferencia({ dataAbertura: '2026-11-01', vendaPrevistaMes: 100000 }, () => 85000, '2026-11');
    assert.strictEqual(c.meses[0].pct, 85.0);
    assert.deepStrictEqual(calc.conferencia({ dataAbertura: '2026-11-01' }, () => 85000, '2026-11').falta, ['venda prevista']);
  });

  await t('12. loja sem nenhum registro → os 8 itens do resumo mostram falta dado', () => {
    const p = ponto.montar({ loja: { id: 's1' }, mesAtual: '2026-12' });
    assert.deepStrictEqual(Object.keys(p.resumo), ['area', 'fluxo', 'visibilidade', 'vizinhos', 'captura', 'ocupacao', 'conferencia', 'eixoRaio']);
    for (const [k, v] of Object.entries(p.resumo)) assert.strictEqual(v, null, k);
    const html = fs.readFileSync(path.join(__dirname, '../public/gestao-avaliacao-ponto.html'), 'utf8');
    assert.ok(/falta dado/.test(html));
  });

  await t('13. toda frase de "O que o estudo diz" tem link de fonte clicável', () => {
    assert.strictEqual(textos.ITENS.length, 8);
    for (const it of textos.ITENS) {
      assert.ok(it.estudo.length, it.titulo);
      for (const e of it.estudo) { if (e.nota) continue; assert.ok(/^https:\/\/\S+$/.test(e.fonte || ''), it.titulo + ': ' + e.frase); }
    }
    const html = fs.readFileSync(path.join(__dirname, '../public/gestao-avaliacao-ponto.html'), 'utf8');
    assert.ok(/<a [^>]*href="' \+ esc\(e\.fonte\)/.test(html), 'a página desenha a fonte como link');
    assert.strictEqual(textos.fontes().length, 10);
  });

  server.close();
  console.log(`\n${ok} ok, ${falhou} falharam`);
  process.exit(falhou ? 1 : 0);
})();
