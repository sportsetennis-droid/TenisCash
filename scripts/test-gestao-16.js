#!/usr/bin/env node
// Seção 16 — Gestão: mecanismos 2 a 16. Testes da base, de cada mecanismo e os 6 testes gerais.
// Uso: node scripts/test-gestao-16.js   (não precisa de banco)
//      node scripts/test-gestao-16.js m05   (só um mecanismo + base)
'use strict';

const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const express = require('express');
const num = require('../src/services/gestao/base/num');
const tabelas = require('../src/services/gestao/base/tabelas');
const engine = require('../src/services/gestao/base/engine');
const vendaCampos = require('../src/services/gestao/vendaCampos');
const { LISTA, POR_SLUG } = require('../src/services/gestao/m');
const mecanismos = require('../src/services/gestao/mecanismos');
const esquema = require('../src/services/gestao/esquema16');
const { criarRouter } = require('../src/routes/gestao');

const SO = process.argv[2] || null;
let ok = 0; let falhou = 0;
async function t(nome, fn) {
  try { await fn(); ok += 1; console.log('  ✓ ' + nome); } catch (e) { falhou += 1; console.log('  ✗ ' + nome + '\n    ' + (e.stack || e.message).split('\n').slice(0, 3).join('\n    ')); }
}

const SLUGS = ['caminho-do-cliente', 'comunidade-e-servico', 'calendario-esportivo', 'omnicanal', 'diagnostico-de-loja', 'mix-por-categoria',
  'grade-de-numeracao', 'preco-margem-remarcacao', 'exposicao-e-padrao', 'equipe', 'gestao-de-estoque', 'planejamento-de-compra',
  'marcas-e-fornecedores', 'perdas', 'resultado-da-loja', 'eixo-do-esporte'];
const TITULOS = ['Avaliação de ponto', 'Caminho do cliente', 'Comunidade e serviço', 'Calendário esportivo', 'Omnicanal', 'Diagnóstico de loja',
  'Mix por categoria', 'Grade de numeração', 'Preço, margem e remarcação', 'Exposição e padrão', 'Equipe', 'Gestão de estoque',
  'Planejamento de compra', 'Marcas e fornecedores', 'Perdas', 'Resultado da loja', 'Eixo do Esporte', 'Fluxo e atendimento', 'Avaliação do vendedor'];

// banco falso: loja existe, nenhum registro em lugar nenhum
function dbVazio() {
  const users = { a: { name: 'Admin', role: 'admin', active: true }, v: { name: 'Vendedor', role: 'seller', active: true } };
  return {
    user: { findUnique: async ({ where }) => users[where.id] || null },
    store: { findMany: async () => [{ id: 's1', code: 'LOJA02', name: 'Bessa' }], findUnique: async ({ where }) => (where.id === 's1' ? { id: 's1', code: 'LOJA02', name: 'Bessa' } : null) },
    $queryRawUnsafe: async () => [],
    $executeRawUnsafe: async () => 0,
  };
}
function servidor(db) {
  const auth = (req, res, next) => { if (!req.headers['x-user']) return res.status(401).json({ error: 'Token não fornecido' }); req.userId = req.headers['x-user']; next(); };
  const a = express(); a.use(express.json());
  a.use('/api/gestao', criarRouter({ db, auth, media: { put: async () => ({ url: '/media/x.jpg' }) } }));
  return new Promise((res) => { const s = a.listen(0, '127.0.0.1', () => res(s)); });
}
function req(server, metodo, p, headers = {}, body) {
  return new Promise((resolve, reject) => {
    const { port } = server.address();
    const data = body ? JSON.stringify(body) : null;
    const r = http.request({ host: '127.0.0.1', port, path: p, method: metodo, headers: Object.assign(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}, headers) }, (res) => {
      let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, body: b }));
    });
    r.on('error', reject); if (data) r.write(data); r.end();
  });
}

(async () => {
  console.log('Base');
  await t('arredondamento meio para cima', () => {
    assert.strictEqual(num.r(0.125, 2), 0.13); assert.strictEqual(num.r(1.005, 2), 1.01); assert.strictEqual(num.r(17.55, 1), 17.6);
    assert.strictEqual(num.r(-0.125, 2), -0.13); assert.strictEqual(num.r(null, 2), null); assert.strictEqual(num.r(2.5, 0), 3);
  });
  await t('vazio é null, nunca zero', () => {
    assert.strictEqual(num.div(1, 0), null); assert.strictEqual(num.pct(null, 10), null); assert.strictEqual(num.soma([null, '']), null);
    assert.strictEqual(num.V('brl', null).v, null);
    const spec = { nome: 'GestaoTeste', campos: [{ k: 'valor', t: 'brl' }, { k: 'qtd', t: 'int' }, { k: 'dia', t: 'date', obrig: true }] };
    const reg = tabelas.lerRegistro(spec, { valor: '', qtd: ' ', dia: '2027-01-02' });
    assert.strictEqual(reg.valor, null); assert.strictEqual(reg.qtd, null);
    assert.throws(() => tabelas.lerRegistro(spec, { dia: '' }), /obrigatório/);
    assert.strictEqual(tabelas.lerCampo({ k: 'v', t: 'brl' }, '1.234,567'), 1234.57);
  });
  await t('venda com desconto sem motivo não salva', () => {
    assert.throws(() => vendaCampos.lerCamposVenda({ motivoDesconto: null }, 10), /motivo do desconto/);
    assert.strictEqual(vendaCampos.lerCamposVenda({}, 10).motivoDesconto, null, 'página antiga sem o campo não trava a venda');
    assert.deepStrictEqual(vendaCampos.lerCamposVenda({ motivoDesconto: 'campanha', origem: 'indicacao' }, 10), { origem: 'indicacao', canal: null, motivoDesconto: 'campanha' });
    assert.deepStrictEqual(vendaCampos.lerCamposVenda({}, 0), { origem: null, canal: null, motivoDesconto: null });
    assert.throws(() => vendaCampos.lerCamposVenda({ origem: 'xx' }, 0), /inválido/);
  });
  await t('PDV: a rota de venda confere o motivo antes de gravar', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/routes/seller.js'), 'utf8');
    const i = src.indexOf('lerCamposVenda('); const j = src.indexOf('tx.sale.create', src.indexOf("router.post('/sale'"));
    assert.ok(i > 0 && j > 0 && i < j, 'lerCamposVenda tem que rodar antes de tx.sale.create');
    const html = fs.readFileSync(path.join(__dirname, '../public/loja.html'), 'utf8');
    assert.ok(/id="sellMotivoDesconto"/.test(html) && /motivoDesconto:/.test(html), 'PDV manda o motivo');
    assert.ok(/function atualizarMotivo/.test(html) && (html.match(/class="motivo-btn"/g) || []).length === 5, 'PDV mostra os 5 botões do motivo e trava o Finalizar');
  });
  await t('DDL aditivo e schema.prisma bate com as tabelas', () => {
    const schema = fs.readFileSync(path.join(__dirname, '../prisma/schema.prisma'), 'utf8');
    for (const sql of esquema.DDL()) assert.ok(!/\bDROP\b|\bTRUNCATE\b|\bDELETE\b/i.test(sql), 'DDL destrutivo: ' + sql.slice(0, 60));
    for (const tb of esquema.todasTabelas()) {
      const model = tabelas.prismaModel(tb);
      assert.ok(schema.includes(model), 'schema.prisma sem o model igual ao gerado: ' + tb.nome);
    }
    for (const c of ['origem', 'canal', 'motivoDesconto']) assert.ok(new RegExp('model Sale \\{[\\s\\S]*?\\n  ' + c + ' +String\\?').test(schema), 'Sale.' + c);
    assert.ok(/model Store \{[\s\S]*?\n  dataAbertura +DateTime\? +@db\.Date/.test(schema), 'Store.dataAbertura');
  });

  // testes de cada mecanismo
  const dir = path.join(__dirname, 'test-gestao');
  for (const f of fs.readdirSync(dir).filter((x) => /^m\d\d\.js$/.test(x)).sort()) {
    if (SO && !f.startsWith(SO)) continue;
    console.log('Mecanismo ' + f.slice(1, 3));
    await require(path.join(dir, f))(t, assert, { r: num.r, num, engine, tabelas, dbVazio });
  }

  console.log('Testes gerais');
  await t('G1 as 16 páginas abrem em /gestao/<slug>', () => {
    assert.deepStrictEqual(LISTA.map((m) => m.slug), SLUGS);
    const idx = fs.readFileSync(path.join(__dirname, '../src/index.js'), 'utf8');
    assert.ok(/app\.get\(\['\/gestao\/:slug'/.test(idx) && /gestao-mecanismo\.html/.test(idx));
    assert.ok(fs.existsSync(path.join(__dirname, '../public/gestao-mecanismo.html')));
  });
  await t('G2 /gestao mostra os 19 cards na ordem (18º Fluxo e atendimento, seção 21; 19º Avaliação do vendedor, seção 22)', () => assert.deepStrictEqual(mecanismos.map((m) => m.titulo), TITULOS));
  await t('G3 sem perfil de admin: acesso negado em todas as páginas da Gestão', async () => {
    const s = await servidor(dbVazio());
    try {
      for (const slug of SLUGS) {
        assert.strictEqual((await req(s, 'GET', '/api/gestao/m/' + slug + '/s1')).status, 401);
        assert.strictEqual((await req(s, 'GET', '/api/gestao/m/' + slug + '/s1', { 'x-user': 'v' })).status, 403);
        const m = POR_SLUG.get(slug);
        if (m.tabelas && m.tabelas[0]) assert.strictEqual((await req(s, 'POST', '/api/gestao/m/' + slug + '/s1/t/' + m.tabelas[0].nome, { 'x-user': 'v' }, {})).status, 403);
      }
      assert.strictEqual((await req(s, 'GET', '/api/gestao/m/caminho-do-cliente/s1', { 'x-user': 'a' })).status, 200);
    } finally { s.close(); }
  });
  await t('G4 loja sem nenhum registro: todos os itens de todos os mecanismos com "falta dado"', async () => {
    const db = dbVazio();
    for (const m of LISTA) {
      const p = await engine.painel(db, m, 's1', {}, new Date('2027-06-15T15:00:00Z'));
      for (const r of p.resumo) assert.strictEqual(r.valor, null, m.slug + ' / ' + r.nome + ' devia mostrar falta dado');
      assert.strictEqual(p.itens.length, m.itens.length);
    }
  });
  await t('G5 toda frase de "O que o estudo diz" tem link de fonte', () => {
    for (const m of LISTA) {
      for (const it of m.itens) {
        assert.ok(it.oQueE && it.estudo && it.estudo.length, m.slug + '/' + it.id + ' sem texto');
        for (const e of it.estudo) {
          if (e.nota) continue; // "O estudo não traz um número..." não é frase de estudo
          assert.ok(/^https:\/\/\S+$/.test(e.fonte || ''), m.slug + '/' + it.id + ': frase sem fonte: ' + (e.frase || '').slice(0, 50));
        }
      }
      for (const e of m.abertura || []) if (e.fonte) assert.ok(/^https:\/\//.test(e.fonte));
    }
  });
  await t('G6 nenhum resultado calculado é gravado no banco', () => {
    const calculados = /^(captura|conversao|experimentacao|fechamento|retencao|recompra|margem|margemBruta|markup|lucro|lucroPorPar|retorno|gmroi|giro|cobertura|acuracia|resultado|nota|notaDia|indice|sobra|peso|verba|verbaAberta|cicloCaixa|pontoEquilibrio|ticket|ticketMedio|tiquete|rotatividade|participacao|cobranca|efeito|antecedencia|divergencia|variacao)$/i;
    for (const tb of esquema.todasTabelas()) for (const c of tb.campos) assert.ok(!calculados.test(c.k), tb.nome + '.' + c.k + ' parece resultado calculado');
    // e a página só lê do painel: nenhum mecanismo grava fora das tabelas de registro
    for (const m of LISTA) assert.ok(typeof m.calcular === 'function');
  });

  console.log('Centro de comando (pulso)');
  const pulso = require('../src/services/gestao/base/pulso');
  const { V } = num;
  await t('P1 item só com "falta dado" (linha vazia, texto, aviso) conta como falta dado', () => {
    assert.strictEqual(pulso.statusItem(null, [{ t: 'falta' }]).status, 'falta');
    assert.strictEqual(pulso.statusItem(null, [{ t: 'kv', linhas: [{ rot: 'x', v: V('brl', null) }] }, { t: 'texto', v: 'nota' }, { t: 'aviso', v: 'a' }]).status, 'falta');
    assert.strictEqual(pulso.statusItem(null, [{ t: 'tabela', cols: [], linhas: [] }]).status, 'falta');
    assert.strictEqual(pulso.statusItem(null, [{ t: 'simulador' }]).status, 'falta');
  });
  await t('P2 item com número vira "com dado"; cor manda no status (vermelho > amarelo > verde)', () => {
    assert.strictEqual(pulso.statusItem(V('brl', 10), []).status, 'dado');
    assert.strictEqual(pulso.statusItem(null, [{ t: 'tabela', cols: [], linhas: [[V('int', 0)]] }]).status, 'dado');
    assert.strictEqual(pulso.statusItem(V('pct', 98, { cor: 'verde' }), []).status, 'bom');
    assert.strictEqual(pulso.statusItem(V('pct', 90, { cor: 'amarelo' }), [{ t: 'kv', linhas: [{ rot: 'a', v: V('pct', 1, { cor: 'verde' }) }] }]).status, 'atencao');
    assert.strictEqual(pulso.statusItem(V('pct', 98, { cor: 'verde' }), [{ t: 'tabela', cols: [], linhas: [[V('brl', -5, { cor: 'vermelho' })]] }]).status, 'alerta');
  });
  await t('P3 loja vazia: pulso dos 16 mecanismos com 0% de cobertura e nada inventado', async () => {
    const p = await pulso.pulso(dbVazio(), LISTA, 's1', {}, { now: new Date('2027-06-15T15:00:00Z'), semCache: true });
    assert.strictEqual(p.mecanismos.length, 16);
    for (const m of p.mecanismos) {
      assert.ok(!m.erro, m.slug + ': ' + m.erro);
      assert.strictEqual(m.total, POR_SLUG.get(m.slug).itens.length);
      for (const it of m.itens) assert.strictEqual(it.valor, null, m.slug + '/' + it.id);
    }
    // o calendário semeia as datas de 2027 (item com dado de propósito); o resto é falta dado
    const fora = p.mecanismos.filter((m) => m.slug !== 'calendario-esportivo');
    for (const m of fora) assert.strictEqual(m.comDado, 0, m.slug + ' devia estar sem dado');
    assert.strictEqual(p.alertas, 0);
  });
  await t('P4 /api/gestao/pulso só para admin; loja inexistente = 404', async () => {
    const s = await servidor(dbVazio());
    try {
      assert.strictEqual((await req(s, 'GET', '/api/gestao/pulso/s1')).status, 401);
      assert.strictEqual((await req(s, 'GET', '/api/gestao/pulso/s1', { 'x-user': 'v' })).status, 403);
      assert.strictEqual((await req(s, 'GET', '/api/gestao/pulso/s1', { 'x-user': 'a' })).status, 200);
      assert.strictEqual((await req(s, 'GET', '/api/gestao/pulso/zzz', { 'x-user': 'a' })).status, 404);
    } finally { s.close(); }
  });
  await t('P5 telas usam o design compartilhado', () => {
    for (const f of ['gestao.html', 'gestao-mecanismo.html']) {
      const h = fs.readFileSync(path.join(__dirname, '../public', f), 'utf8');
      assert.ok(h.includes('/gestao-ui.css') && h.includes('/gestao-ui.js'), f);
    }
  });

  console.log('\n' + ok + ' ok, ' + falhou + ' falharam');
  process.exit(falhou ? 1 : 0);
})();
