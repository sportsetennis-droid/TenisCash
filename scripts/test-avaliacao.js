// Seção 22 — Avaliação do vendedor: testes das contas e do acesso (sem banco). Rode: node scripts/test-avaliacao.js
'use strict';

const assert = require('assert');
const http = require('http');
const express = require('express');
const R = require('../src/services/avaliacao/regras');

let n = 0;
const fila = [];
const t = (nome, fn) => fila.push([nome, fn]);
const item = (x) => Object.assign({ qtd: 1, valor: 100, categoria: 'Tênis', nome: 'TENIS X', marca: 'Nike', precoTabela: null, eixo: null }, x);
const ind = (res, id) => res.lista.find((i) => i.id === id);

t('1. 40 vendas, 64 peças, R$ 14.400 → 1,6 peça; ticket R$ 360,00; R$ 225,00 por peça', () => {
  const vendas = [];
  for (let i = 0; i < 40; i++) vendas.push({ id: 'v' + i, valor: 360, cliente: 'c' + i, itens: [item({ qtd: i < 24 ? 2 : 1, valor: 360 })] });
  const r = R.indicadores({ vendas, de: '2027-01-01', ate: '2027-01-31' });
  assert.strictEqual(r.base.pecas, 64);
  assert.deepStrictEqual([ind(r, 'pecasVenda').v, ind(r, 'ticket').v, ind(r, 'precoPeca').v], [1.6, 360, 225]);
  assert.strictEqual(ind(r, 'vendas').v, 14400);
});

t('2. 30 vendas com tênis, 12 com meia → venda casada 40,0%', () => {
  const vendas = [];
  for (let i = 0; i < 30; i++) vendas.push({ id: 'v' + i, valor: 300, itens: [item({}), ...(i < 12 ? [item({ categoria: 'Roupas', nome: 'MEIA LUPO CANO ALTO' })] : [])] });
  vendas.push({ id: 'x', valor: 50, itens: [item({ categoria: 'Acessórios', nome: 'BONÉ' })] }); // sem tênis: fora da conta
  const r = R.indicadores({ vendas });
  assert.strictEqual(ind(r, 'casada').v, 40.0);
  assert.strictEqual(R.grupoItem({ categoria: 'Chuteiras' }), 'calcado');
  assert.strictEqual(R.grupoItem({ categoria: 'Acessórios' }), 'meiaAcessorio');
});

t('3. tabela R$ 1.000 e vendido R$ 950 → desconto médio 5,0%', () => {
  const r = R.indicadores({ vendas: [{ id: 'a', valor: 950, itens: [item({ qtd: 2, precoTabela: 500, valor: 950 })] }] });
  assert.strictEqual(ind(r, 'desconto').v, 5.0);
});

t('4. venda sem preço de tabela → desconto "falta dado"', () => {
  const r = R.indicadores({ vendas: [{ id: 'a', valor: 950, itens: [item({ valor: 950 })] }] });
  assert.ok(ind(r, 'desconto').falta);
  assert.strictEqual(ind(r, 'desconto').v, undefined);
});

t('5. 20 peças de fase (10/6/4) → 50,0% / 30,0% / 20,0%; Viver à parte', () => {
  const its = [item({ qtd: 10, eixo: 'COMECAR' }), item({ qtd: 6, eixo: 'PRATICAR' }), item({ qtd: 4, eixo: 'PERFORMAR' }), item({ qtd: 5, eixo: 'VIVER' })];
  const r = R.indicadores({ vendas: [{ id: 'a', valor: 2500, itens: its }] });
  assert.deepStrictEqual(['eixoCOMECAR', 'eixoPRATICAR', 'eixoPERFORMAR'].map((k) => ind(r, k).v), [50.0, 30.0, 20.0]);
  assert.strictEqual(ind(r, 'eixoVIVER').v, 20.0, 'Viver = 5 de 25 peças do total');
});

t('6. 40 vendas, 30 com cadastro completo → 75,0%', () => {
  const vendas = []; const clientes = {};
  for (let i = 0; i < 40; i++) {
    vendas.push({ id: 'v' + i, valor: 100, cliente: 'c' + i, itens: [item({})] });
    clientes['v' + i] = i < 30 ? { nome: 'Ana Souza', telefone: '83 99999-0000', cpf: '123.456.789-09' } : (i < 35 ? { nome: 'Ana', telefone: '' } : null);
  }
  assert.strictEqual(ind(R.indicadores({ vendas, clientes }), 'cadastro').v, 75.0);
});

t('7. 20 janelas de 60 dias vencidas no mês, 5 voltaram → recompra 25,0%', () => {
  const janelas = [];
  for (let i = 0; i < 20; i++) janelas.push({ deadline: '2027-03-1' + (i % 9), recompraDay: i < 5 ? '2027-02-01' : null });
  janelas.push({ deadline: '2027-04-10', recompraDay: null }); // vence depois: fora
  const r = R.indicadores({ vendas: [], janelas, de: '2027-03-01', ate: '2027-03-31' });
  assert.strictEqual(ind(r, 'recompra').v, 25.0);
});

t('8. R$ 14.400 em 160 horas → R$ 90,00 por hora; sem ponto e sem escala → "falta dado: horas"', () => {
  const vendas = [{ id: 'a', valor: 14400, itens: [item({ valor: 14400 })] }];
  assert.strictEqual(ind(R.indicadores({ vendas, horas: { valor: 160, fonte: 'ponto' } }), 'vendaHora').v, 90);
  assert.strictEqual(ind(R.indicadores({ vendas, horas: null }), 'vendaHora').falta, 'horas');
});

t('9. 3 ofertas; compra do produto 5 dias depois conta, 9 dias depois não', () => {
  const D = 86400000; const t0 = Date.UTC(2027, 0, 10, 15);
  const ofertas = ['p1', 'p2', 'p3'].map((p) => ({ clienteId: 'c1', produtoId: p, ts: t0 }));
  const compras = [{ clienteId: 'c1', produtoId: 'p1', ts: t0 + 5 * D, saleId: 's5' }, { clienteId: 'c1', produtoId: 'p2', ts: t0 + 9 * D, saleId: 's9' }];
  const viraram = ofertas.map((o) => R.virouVenda(o, compras, 7)).filter(Boolean);
  assert.strictEqual(ofertas.length, 3);
  assert.deepStrictEqual(viraram, ['s5']);
  const r = R.indicadores({ vendas: [], ofertas: { n: 3, viraram: 1 } });
  assert.strictEqual(ind(r, 'ofertas').v, 3); assert.strictEqual(ind(r, 'ofertas').extra.v.v, 1);
});

t('10. loja sem contador → conversão "falta dado: câmera não ligada" e "clientes que compraram"', () => {
  const vendas = [{ id: 'a', valor: 100, cliente: 'c1', itens: [item({})] }, { id: 'b', valor: 100, cliente: 'c1', itens: [item({})] }, { id: 'c', valor: 100, cliente: 'c2', itens: [item({})] }];
  const r = R.indicadores({ vendas, camera: { ligada: false } });
  assert.strictEqual(ind(r, 'conversao').falta, 'câmera não ligada');
  assert.strictEqual(ind(r, 'clientes').nome, 'Clientes que compraram');
  assert.strictEqual(ind(r, 'clientes').v, 2);
  const c = R.indicadores({ vendas, camera: { ligada: true, atendimentos: 8, ligadas: 2 } });
  assert.strictEqual(ind(c, 'clientes').nome, 'Clientes atendidos');
  assert.strictEqual(ind(c, 'conversao').v, 25.0);
});

t('11. peças por venda 1,4 → 1,6 = +14,3%, seta para cima', () => {
  const mk = (pecasPor10) => ({ lista: [{ id: 'pecasVenda', tipo: 'num1', v: pecasPor10 }] });
  const [x] = R.comparar(mk(1.6), mk(1.4), [mk(1.2), mk(1.4)]);
  assert.strictEqual(x.variacao.v, 14.3);
  assert.strictEqual(x.seta, 'sobe');
  assert.strictEqual(x.media.v, 1.3);
});

t('12. no dia 10, o mês anterior conta só do dia 1 ao dia 10 (e 31 vira o último dia de fevereiro)', () => {
  const p = R.periodos('2027-03-10', 3);
  assert.deepStrictEqual(p.atual, { de: '2027-03-01', ate: '2027-03-10' });
  assert.deepStrictEqual(p.anterior, { de: '2027-02-01', ate: '2027-02-10' });
  assert.deepStrictEqual(p.fechados.map((f) => f.de), ['2027-02-01', '2027-01-01', '2026-12-01']);
  assert.strictEqual(p.fechados[0].ate, '2027-02-28');
  assert.deepStrictEqual(R.periodos('2027-03-31').anterior, { de: '2027-02-01', ate: '2027-02-28' });
});

t('14. reunião: um indicador por mês ("um ponto por vez"); meta tem que ser número', () => {
  const b = { indicadorEscolhido: 'pecasVenda', metaValor: '1,8', comoVaiFazer: 'Oferecer a meia em toda venda de tênis.' };
  assert.strictEqual(R.validarReuniao(b, false).metaValor, 1.8);
  assert.throws(() => R.validarReuniao(b, true), /um ponto por vez/i);
  assert.throws(() => R.validarReuniao(Object.assign({}, b, { metaValor: 'muito' }), false), /número/);
});

t('15. a meta vale para o mês seguinte; diferença = resultado − meta', () => {
  assert.deepStrictEqual(R.periodoDaMeta('2027-01-20'), { de: '2027-02-01', ate: '2027-02-28' });
  assert.strictEqual(Math.round(R.diferenca(1.7, 1.8) * 10) / 10, -0.1);
  assert.strictEqual(R.diferenca(null, 1.8), null);
});

t('formato: dinheiro 2 casas, percentual 1 casa, meio para cima', () => {
  const r = R.indicadores({ vendas: [{ id: 'a', valor: 10.005, itens: [item({ qtd: 3, valor: 10.005 })] }, { id: 'b', valor: 0, itens: [] }] });
  assert.strictEqual(ind(r, 'ticket').v, 5);
  assert.strictEqual(ind(r, 'vendas').v, 10.01);
  assert.strictEqual(ind(R.indicadores({ vendas: [{ id: 'a', valor: 1, itens: [item({}), item({ categoria: 'Roupa', marca: 'Sports & Tennis' }), item({ categoria: 'Roupa' }), item({ categoria: 'roupa' }), item({ categoria: 'Roupa' }), item({ categoria: 'Roupa' }), item({ categoria: 'Roupa' }), item({ categoria: 'Roupa' })] }] }), 'roupaPropria').v, 14.3);
});

t('sem venda nenhuma: nenhum indicador vira zero', () => {
  const r = R.indicadores({ vendas: [] });
  for (const i of r.lista) if (i.id !== 'ofertas') assert.ok(i.falta, i.id + ' deveria ser falta dado');
});

t('mensagem da oferta: 10x sem juros, total pequeno, link da foto', () => {
  const m = R.mensagemOferta({ cliente: 'Ana Souza', vendedor: 'João', loja: 'Sports & Tennis Bessa', produto: 'Tênis X', preco: 499.9, link: 'https://teniscash.com.br/p/1' });
  assert.ok(m.includes('10x de R$ 49,99 sem juros') && m.includes('total R$ 499,90') && m.startsWith('Oi Ana!'));
});

// 13. acesso: o vendedor A não vê o B; equipe, reunião e regras só para o admin
t('13. acesso pelo servidor', async () => {
  const banco = require('../src/services/avaliacao/banco');
  const pedidos = [];
  banco.avaliacao = async (_db, id) => { pedidos.push(id); return { vendedor: { id } }; };
  banco.equipe = async () => ({ ok: true });
  const users = { A: { id: 'A', name: 'A', role: 'seller', active: true }, B: { id: 'B', name: 'B', role: 'seller', active: true }, ADM: { id: 'ADM', name: 'D', role: 'admin', active: true } };
  const db = { user: { findUnique: async ({ where }) => users[where.id] || null } };
  const { criarRouter } = require('../src/routes/avaliacao');
  const app = express().use('/api/avaliacao', criarRouter({ db, auth: (req, _res, next) => { req.userId = req.get('x-u'); next(); } }));
  const srv = http.createServer(app); await new Promise((ok) => srv.listen(0, ok));
  const get = (u, p) => new Promise((ok, no) => http.get({ port: srv.address().port, path: '/api/avaliacao' + p, headers: { 'x-u': u } }, (res) => {
    let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => ok({ s: res.statusCode, j: JSON.parse(b || '{}') }));
  }).on('error', no));
  try {
    const a = await get('A', '/numeros?vendedorId=B');
    assert.strictEqual(a.s, 200); assert.strictEqual(a.j.vendedor.id, 'A', 'vendedor A pediu o B e recebeu os dele');
    assert.strictEqual((await get('A', '/equipe?vendedorId=A')).s, 403);
    assert.strictEqual((await get('A', '/reuniao?vendedorId=A')).s, 403);
    assert.strictEqual((await get('A', '/vendedores')).s, 403);
    assert.strictEqual((await get('ADM', '/numeros?vendedorId=B')).j.vendedor.id, 'B');
    assert.strictEqual((await get('ADM', '/equipe?vendedorId=B')).s, 200);
    assert.strictEqual((await get('X', '/numeros')).s, 403, 'sem conta: negado');
  } finally { srv.close(); }
});

(async () => {
  for (const [nome, fn] of fila) { await fn(); n++; console.log('ok  ', nome); }
  console.log(`\n${n} testes ok`);
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
