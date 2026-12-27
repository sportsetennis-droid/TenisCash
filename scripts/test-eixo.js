// Testes da seção 18 (Eixo do Esporte) — item 11. Sem banco: regras puras, contas do card,
// leitura dos campos da venda, item 8 da Avaliação de ponto e o bloco da etiqueta.
'use strict';

const assert = require('assert');
const R = require('../src/services/eixo/regras');
const banco = require('../src/services/eixo/banco');
const m17 = require('../src/services/gestao/m/m17-eixo-do-esporte');
const ponto = require('../src/services/gestao/avaliacaoPonto');
const { TRANSFERENCIA } = require('../src/services/gestao/m/compartilhadas');
const tabelas = require('../src/services/gestao/base/tabelas');
const fs = require('fs');
const path = require('path');

let ok = 0; let falhou = 0;
function t(nome, fn) {
  try { fn(); ok++; console.log('ok  ', nome); } catch (e) { falhou++; console.log('FAIL', nome, '—', e.message); }
}
const r1 = (v) => R.r1(v);

// ---- produto (1 a 7)
t('1. Nível Praticar → Começar e Praticar; principal Praticar', () => {
  const e = R.eixosDoNivel('PRATICAR');
  assert.deepStrictEqual(e, ['COMECAR', 'PRATICAR']); assert.strictEqual(R.eixoPrincipal(e), 'PRATICAR');
});
t('2. Nível Performar → as três fases; placa de carbono só Performar', () => {
  assert.deepStrictEqual(R.eixosDoNivel('PERFORMAR'), ['COMECAR', 'PRATICAR', 'PERFORMAR']);
  const carbono = R.validarEixos(['PERFORMAR']);
  assert.deepStrictEqual(carbono, ['PERFORMAR']); assert.strictEqual(R.eixoPrincipal(carbono), 'PERFORMAR');
});
t('3. Nível Começar → só Começar', () => { const e = R.eixosDoNivel('COMECAR'); assert.deepStrictEqual(e, ['COMECAR']); assert.strictEqual(R.eixoPrincipal(e), 'COMECAR'); });
t('4. Pós-treino: Praticar sem Começar → só Praticar', () => { const e = R.validarEixos(['PRATICAR']); assert.strictEqual(R.eixoPrincipal(e), 'PRATICAR'); });
t('5. Nível Viver → só Viver', () => { const e = R.eixosDoNivel('VIVER'); assert.deepStrictEqual(e, ['VIVER']); assert.strictEqual(R.eixoPrincipal(e), 'VIVER'); });
t('6. Fase com Viver → erro', () => {
  assert.throws(() => R.validarEixos(['PRATICAR', 'VIVER']), /Produto de fase não pode ser Viver/);
  assert.ok(banco.DDL.some((s) => s.includes('ProdutoEixo_eixos_validos')), 'trava no banco');
});
t('7. Sem eixo → principal null; listagem filtra "sem eixo"', () => {
  assert.strictEqual(R.eixoPrincipal([]), null);
  assert.deepStrictEqual(R.validarEixos([]), []);
});

// ---- critério (8): a lista de esportes leva criterio null quando não há texto (a tela mostra "falta critério deste esporte")
t('8. Sem critério → "falta critério deste esporte" na tela', () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/eixo.html'), 'utf8');
  assert.ok(html.includes('falta critério deste esporte'));
});

// ---- etiqueta (9 a 11)
const etq = fs.readFileSync(path.join(__dirname, '../public/eixo-etiquetas.html'), 'utf8');
function blocoDaPagina() {
  const ini = etq.indexOf('function bloco('); const fim = etq.indexOf('\nfunction carregar');
  const src = 'var NOME = { PERFORMAR: "PERFORMAR NO ESPORTE", PRATICAR: "PRATICAR NO ESPORTE", COMECAR: "COMEÇAR NO ESPORTE", VIVER: "VIVER NO ESPORTE" };' +
    'var VERBO = { PERFORMAR: "PERFORMAR", PRATICAR: "PRATICAR", COMECAR: "COMEÇAR", VIVER: "VIVER" }; function esc(s){return String(s);}' + etq.slice(ini, fim) + '; return bloco;';
  return new Function(src)(); // eslint-disable-line no-new-func
}
const bloco = blocoDaPagina();
const CFG = { etiquetaCorAcesa: '#E5571E', etiquetaCorApagada: '#9A9A9A', etiquetaVersao: 'completo' };
const linhas = (html) => [...html.matchAll(/<div class="lin" style="([^"]+)">([^<]+)<\/div>/g)].map((m) => ({ acesa: m[1].includes('background:#E5571E'), txt: m[2] }));
// dono 27/12: a etiqueta mostra só o que foi marcado; o que não foi marcado sai
t('9. Etiqueta Começar+Praticar: só Praticar e Começar, acesas', () => {
  const l = linhas(bloco(['COMECAR', 'PRATICAR'], CFG));
  assert.deepStrictEqual(l.map((x) => x.txt), ['PRATICAR NO ESPORTE', 'COMEÇAR NO ESPORTE']);
  assert.ok(l.every((x) => x.acesa));
});
t('10. Etiqueta de Viver → só Viver', () => { assert.deepStrictEqual(linhas(bloco(['VIVER'], CFG)).map((x) => x.txt), ['VIVER NO ESPORTE']); });
t('11. Etiqueta curta → "NO ESPORTE" uma vez e só o verbo marcado', () => {
  const h = bloco(['COMECAR'], Object.assign({}, CFG, { etiquetaVersao: 'curto' }));
  assert.strictEqual((h.match(/NO ESPORTE/g) || []).length, 1);
  assert.deepStrictEqual(linhas(h).map((x) => x.txt), ['COMEÇAR']);
});
t('11b. Arch Fit: caminhada e academia juntas, todas as fases marcadas e nada mais', () => {
  const p = { grupos: R.gruposEtiqueta({ principal: 'caminhada', esportes: { academia: ['COMECAR', 'PRATICAR'], caminhada: ['COMECAR', 'PRATICAR'] } }, { caminhada: 'Caminhada', academia: 'Academia' }) };
  const h = bloco([], CFG, p);
  assert.ok(h.includes('CAMINHADA · ACADEMIA'));
  assert.deepStrictEqual(linhas(h).map((x) => x.txt), ['PRATICAR NO ESPORTE', 'COMEÇAR NO ESPORTE']);
  const p2 = { grupos: R.gruposEtiqueta({ principal: 'corrida', esportes: { caminhada: ['COMECAR', 'PRATICAR'], corrida: ['COMECAR'] } }, { caminhada: 'Caminhada', corrida: 'Corrida' }) };
  const h2 = bloco([], CFG, p2);
  assert.ok(h2.indexOf('CORRIDA') < h2.indexOf('CAMINHADA'));
  assert.deepStrictEqual(linhas(h2).map((x) => x.txt), ['COMEÇAR NO ESPORTE', 'PRATICAR NO ESPORTE', 'COMEÇAR NO ESPORTE']);
});

// ---- card (12 a 14)
t('12. Venda por eixo: 30/20/10 de fase + 20 Viver → 50,0 / 33,3 / 16,7 e Viver 25,0', () => {
  const v = R.vendaPorEixo([{ qtd: 30, valor: 0, principal: 'COMECAR' }, { qtd: 20, valor: 0, principal: 'PRATICAR' }, { qtd: 10, valor: 0, principal: 'PERFORMAR' }, { qtd: 20, valor: 0, principal: 'VIVER' }]);
  assert.deepStrictEqual(v.fases.map((f) => r1(f.pct)), [50, 33.3, 16.7]); assert.strictEqual(r1(v.viver.pct), 25);
});
t('13. Giro: 6 + 0, 5 vendidas → 83,3; 6 + 4, 8 vendidas → 80,0', () => { assert.strictEqual(r1(R.giro(6, 0, 5)), 83.3); assert.strictEqual(r1(R.giro(6, 4, 8)), 80); });
t('14. Ranking: A 10,0% e B 25,0% → vende menos Performar = A', () => { assert.strictEqual(R.ranking([{ loja: 'B', pct: 25 }, { loja: 'A', pct: 10 }])[0].loja, 'A'); });

// ---- nível (15 a 20)
const HOJE = '2026-12-26';
t('15. Três camisetas Viver + tênis Praticar → Praticar', () => {
  const it = [{ dia: '2026-10-01', principal: 'VIVER' }, { dia: '2026-10-01', principal: 'VIVER' }, { dia: '2026-11-01', principal: 'VIVER' }, { dia: '2026-09-10', principal: 'PRATICAR' }];
  assert.strictEqual(R.nivelCalculado(it, { hoje: HOJE, prazoDias: 180 }), 'PRATICAR');
});
t('16. Só Viver → Viver', () => { assert.strictEqual(R.nivelCalculado([{ dia: '2026-12-01', principal: 'VIVER' }], { hoje: HOJE }), 'VIVER'); });
t('17. Performar há 8 meses e só Viver depois → Viver e sinal', () => {
  const hist = [{ dia: '2026-04-20', principal: 'PERFORMAR', esporte: 'Corrida', saleId: 's1' }, { dia: '2026-11-01', principal: 'VIVER' }];
  assert.strictEqual(R.nivelCalculado(hist, { hoje: HOJE, prazoDias: 180 }), 'VIVER');
  assert.ok(R.sinalDesistencia(hist, { itens: [{ principal: 'VIVER' }] }));
});
t('18. Compra para outra pessoa não muda o nível', () => {
  const it = [{ dia: '2026-12-01', principal: 'VIVER' }, { dia: '2026-12-20', principal: 'COMECAR', paraPropria: false }];
  assert.strictEqual(R.nivelCalculado(it, { hoje: HOJE }), 'VIVER');
});
t('19. Respostas da pergunta', () => {
  const nivel = (txt) => R.RESPOSTAS.find((r) => r[1].toLowerCase().startsWith(txt))[0];
  assert.strictEqual(nivel('participa de provas'), 'PERFORMAR'); assert.strictEqual(nivel('nenhuma: usa no dia a dia'), 'VIVER');
  assert.strictEqual(R.PERGUNTA, 'Vai começar, já pratica, participa de provas ou joga em algum clube?');
});
t('20. Campo da venda grava o que o vendedor confirmou (corrigiu para Performar)', () => {
  assert.strictEqual(banco.lerCamposEixo({ eixoPessoa: 'PERFORMAR' }).eixoPessoa, 'PERFORMAR');
  assert.throws(() => banco.lerCamposEixo({ eixoPessoa: 'AVANCADO' }), /inválido/);
  const pdv = fs.readFileSync(path.join(__dirname, '../public/loja.html'), 'utf8');
  assert.ok(pdv.includes('if (!_eixoManual) setEixo(n || \'\')'), 'PDV abre no calculado (do esporte da compra) e respeita a correção');
});

// ---- indicadores (21 a 23)
t('21. Acerto do histórico: 40 com os dois, 30 iguais → 75,0', () => {
  const v = []; for (let i = 0; i < 40; i++) v.push({ confirmado: 'PRATICAR', calculado: i < 30 ? 'PRATICAR' : 'COMECAR' });
  assert.strictEqual(r1(R.acertoHistorico(v)), 75);
});
t('22. Nível: 40 vendas de fase confirmadas, 24 em Começar → 60,0', () => {
  const v = []; for (let i = 0; i < 40; i++) v.push({ confirmado: i < 24 ? 'COMECAR' : 'PRATICAR', calculado: null, semFase: false });
  assert.strictEqual(r1(m17.contas.nivelResumo(v).fases[0].pct), 60);
});
t('23. Produto sem a fase da pessoa', () => {
  assert.strictEqual(R.produtoSemFaseDaPessoa('COMECAR', ['PERFORMAR']), true);
  assert.strictEqual(R.produtoSemFaseDaPessoa('COMECAR', ['PRATICAR']), true);
  assert.strictEqual(R.produtoSemFaseDaPessoa('COMECAR', ['COMECAR', 'PRATICAR', 'PERFORMAR']), false);
  assert.strictEqual(R.produtoSemFaseDaPessoa('VIVER', ['PERFORMAR']), false);
});
t('24. Três eixos: loja sem Performar em corrida → "sem estoque"', () => {
  const c = m17.calcular({ lojaId: 'L', lojas: [{ id: 'L', code: 'LOJA02' }], estoque: [{ esporte: 'Corrida', eixo: 'COMECAR', q: 3 }, { esporte: 'Corrida', eixo: 'PRATICAR', q: 2 }] }, {});
  const lin = c.itens['tres-eixos'][0].linhas[0];
  assert.strictEqual(lin[3].v, 'sem estoque');
});

// ---- seção 17 (25, 26)
t('25. Migração da seção 17: a seção não estava no sistema (nada a migrar)', () => {
  const sch = fs.readFileSync(path.join(__dirname, '../prisma/schema.prisma'), 'utf8');
  assert.ok(!/comecandoAgora/.test(sch));
});
t('26. Iniciante: Começar + aceite → contatos dos dias 7, 21, 45 e 80', () => {
  assert.deepStrictEqual(banco.CONTATOS_INICIANTE, [7, 21, 45, 80]);
  const c = banco.lerCamposEixo({ eixoPessoa: 'COMECAR', esporteId: 'corrida', aceiteWhatsapp: 'sim' });
  assert.strictEqual(c.aceiteWhatsapp, true); assert.strictEqual(c.esporteId, 'corrida');
  assert.strictEqual(banco.lerCamposEixo({ eixoPessoa: 'PRATICAR', aceiteWhatsapp: 'sim' }).aceiteWhatsapp, null);
});

// ---- sinal (27 a 31)
t('27. Sinal pela compra: Começar em outubro, só Viver em dezembro', () => {
  const s = R.sinalDesistencia([{ dia: '2026-10-05', principal: 'COMECAR', esporte: 'Corrida', saleId: 's1' }], { itens: [{ principal: 'VIVER' }] });
  assert.ok(s); assert.strictEqual(R.perguntaDesistencia(s.ultimaFase.esporte), 'E aí, ainda tá praticando corrida?');
});
t('28. Sinal pelo campo: vendedor confirma Viver para cliente com fase', () => {
  const s = R.sinalDesistencia([{ dia: '2026-10-05', principal: 'PRATICAR', saleId: 's1' }], { itens: [{ principal: null }], eixoPessoa: 'VIVER' });
  assert.ok(s); assert.strictEqual(s.motivo, 'campo');
});
t('29. Só Viver desde o início → nenhum sinal', () => { assert.strictEqual(R.sinalDesistencia([{ dia: '2026-10-05', principal: 'VIVER' }], { itens: [{ principal: 'VIVER' }] }), null); });
t('29b. Comprou fase de novo ou para outra pessoa → nenhum sinal', () => {
  const h = [{ dia: '2026-10-05', principal: 'PRATICAR' }];
  assert.strictEqual(R.sinalDesistencia(h, { itens: [{ principal: 'VIVER' }, { principal: 'PRATICAR' }] }), null);
  assert.strictEqual(R.sinalDesistencia(h, { itens: [{ principal: 'VIVER' }], paraPropria: false }), null);
});
t('30. Respostas do sinal e "recomeçou"', () => {
  assert.deepStrictEqual(R.RESPOSTAS_SINAL.map((r) => r[0]), ['CONTINUA', 'PAROU', 'COMPRA_FORA', 'SEM_RESPOSTA']);
  const src = fs.readFileSync(path.join(__dirname, '../src/services/eixo/banco.js'), 'utf8');
  assert.ok(src.includes(`"resposta" = 'PAROU' AND "recomecouEm" IS NULL`), 'recomeçou marcado na compra de fase');
  assert.ok(banco.DDL.some((s) => s.includes('SinalDesistencia_aberto_key')), 'um sinal aberto por cliente');
});
t('31. Sem aceite → sem link de WhatsApp', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/services/eixo/banco.js'), 'utf8');
  assert.ok(src.includes('whatsapp: aceite ? waLink(cli.phone, pergunta) : null'));
  assert.strictEqual(banco.waLink('83999998888', 'oi'), 'https://wa.me/5583999998888?text=oi');
});

// ---- teste antes de cortar e raio (32, 33)
t('32. Teste: 70,0% no destino e 20,0% na origem lado a lado', () => {
  const c = m17.calcular({ lojaId: 'L', lojas: [{ id: 'L', code: 'LOJA02' }], testes: [{ produto: 'X', eixo: 'PERFORMAR', inicio: '2026-11-01', fim: '2026-11-28', origem: 'LOJA02', destino: 'LOJA06', giroDestino: 70, giroOrigem: 20 }] }, {});
  const lin = c.itens.teste.find((b) => b.t === 'tabela').linhas[0];
  assert.strictEqual(lin[3].v, 70); assert.strictEqual(lin[4].v, 20);
  assert.ok(TRANSFERENCIA.campos.some((x) => x.k === 'testeEixo') && TRANSFERENCIA.campos.some((x) => x.k === 'eixoTeste'));
});
t('33. Raio Praticar e loja que vende mais Começar', () => {
  const c = m17.calcular({ lojaId: 'L', lojas: [{ id: 'L', code: 'LOJA02' }], vendas: [{ loja: 'L', principal: 'COMECAR', qtd: 10, valor: 100 }, { loja: 'L', principal: 'PRATICAR', qtd: 4, valor: 50 }], raio: { principal: 'PRATICAR' } }, {});
  assert.strictEqual(c.itens.raio.find((b) => b.t === 'texto').v, 'O raio previu Praticar; a loja vende mais Começar.');
});
t('34. Loja sem venda com eixo → itens 1 a 3 sem situação (falta dado)', () => {
  const c = m17.calcular({ lojaId: 'L', lojas: [{ id: 'L', code: 'LOJA02' }], vendas: [{ loja: 'L', principal: null, qtd: 5, valor: 50 }], vendasN: [{ confirmado: null }] }, {});
  assert.strictEqual(c.itens.venda[0].t, 'falta'); assert.ok(!c.resumo.venda); assert.ok(!c.itens.giro); assert.ok(!c.itens.nivel);
});

// ---- avaliação de ponto (item 8) e banco
t('Avaliação de ponto: item Eixo do raio, lista e DDL', () => {
  assert.ok(ponto.DDL.some((s) => s.includes('"PontoEixoRaio"')));
  const campos = ponto.LISTAS.eixoRaio.campos({ eixoPrincipal: 'PRATICAR', motivo: 'quadras de beach tennis', data: '2026-12-26' });
  assert.strictEqual(campos.eixoPrincipal, 'PRATICAR');
  assert.throws(() => ponto.LISTAS.eixoRaio.campos({ eixoPrincipal: 'PRATICAR', eixoSecundario: 'PRATICAR', data: '2026-12-26' }));
  const m = ponto.montar({ loja: { id: 'L' }, raio: [{ id: 'r', eixoPrincipal: 'COMECAR', data: '2026-12-01' }], mesAtual: '2026-12' });
  assert.strictEqual(m.resumo.eixoRaio.eixoPrincipal, 'COMECAR'); assert.ok(m.textos.some((x) => x.id === 'eixoRaio'));
});
t('schema.prisma tem os models do eixo e o GestaoTransferencia bate', () => {
  const sch = fs.readFileSync(path.join(__dirname, '../prisma/schema.prisma'), 'utf8').replace(/\r\n/g, '\n');
  for (const m of ['ProdutoEixo', 'EixoCriterio', 'EixoConfig', 'VendaEixo', 'EixoIniciante', 'EixoIniciante_contato', 'SinalDesistencia', 'PontoEixoRaio', 'EixoEsporte', 'ProdutoEsporteEixo']) assert.ok(sch.includes('model ' + m + ' {'), m);
  assert.ok(sch.includes(tabelas.prismaModel(TRANSFERENCIA)));
});
t('Nomes: nunca "Performance" nem iniciante/intermediário/avançado nos textos do eixo', () => {
  const todos = ['../public/eixo.html', '../public/eixo-etiquetas.html', '../public/meus-clientes.html', '../src/services/eixo/regras.js', '../src/services/gestao/m/m17-eixo-do-esporte.js'].map((f) => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n');
  assert.ok(!/\bPerformance\b/.test(todos)); assert.ok(!/intermedi[aá]rio|avan[cç]ado/i.test(todos));
});

// ================================================================ Seção 18.1 — eixo por esporte
const ARCH = () => R.validarProduto({ principal: 'caminhada', esportes: { caminhada: R.fasesDoNivel('PRATICAR'), academia: R.fasesDoNivel('PRATICAR') } });
const NOMES = { caminhada: 'Caminhada', academia: 'Academia', corrida: 'Corrida' };
t('18.1-1. Arch Fit: caminhada e academia em Praticar, principal caminhada', () => {
  const p = ARCH();
  assert.strictEqual(R.eixoPrincipal(R.eixosEfetivos(p)), 'PRATICAR');
  assert.deepStrictEqual(R.eixosEfetivos(p), ['COMECAR', 'PRATICAR']);
  assert.strictEqual(R.linhaTambem(p, NOMES), 'Também: Academia · Começar, Praticar');
  assert.strictEqual(R.linhaTambem(p, NOMES, { curta: true }), 'Também: Academia');
  const html = fs.readFileSync(path.join(__dirname, '../public/eixo-etiquetas.html'), 'utf8');
  assert.ok(html.includes("'<div class=\"esp\">'"), 'etiqueta com o esporte no topo');
  assert.deepStrictEqual(R.gruposEtiqueta(p, NOMES), [{ esportes: ['Caminhada', 'Academia'], eixos: ['PRATICAR', 'COMECAR'] }]);
});
t('18.1-2. Arch Fit não atende corrida', () => {
  const p = ARCH();
  assert.strictEqual(R.eixoNoEsporte(p.esportes, 'corrida'), null);
  assert.ok(fs.readFileSync(path.join(__dirname, '../src/services/eixo/banco.js'), 'utf8').includes('x."esporteId" = ?)'), 'filtro de esporte pela tabela esporte × fase');
});
t('18.1-3. Eixos diferentes por esporte: principal corrida → Começar', () => {
  const p = R.validarProduto({ principal: 'corrida', esportes: { caminhada: ['COMECAR', 'PRATICAR'], corrida: ['COMECAR'] } });
  assert.strictEqual(R.eixoPrincipal(R.eixosEfetivos(p)), 'COMECAR');
});
t('18.1-4. Produto de fase sem esporte principal → erro', () => {
  assert.throws(() => R.validarProduto({ esportes: { caminhada: ['COMECAR'] } }), /Escolha o esporte principal/);
});
t('18.1-5. Esporte principal fora da lista → erro', () => {
  assert.throws(() => R.validarProduto({ principal: 'corrida', esportes: { caminhada: ['COMECAR'] } }), /esporte principal/);
});
t('18.1-6. Viver com fase → erro', () => {
  assert.throws(() => R.validarProduto({ viver: true, esportes: { caminhada: ['COMECAR'] } }), /Produto de fase não pode ser Viver/);
  assert.throws(() => R.validarProduto({ principal: 'caminhada', esportes: { caminhada: ['VIVER'] } }), /Produto de fase não pode ser Viver/);
  const v = R.validarProduto({ viver: true, principal: 'caminhada' });
  assert.deepStrictEqual(R.eixosEfetivos(v), ['VIVER']);
});
t('18.1-8. Academia e musculação separados, cada um com a descrição', () => {
  const a = banco.ESPORTES_INICIAIS.find((e) => e[0] === 'academia'); const m = banco.ESPORTES_INICIAIS.find((e) => e[0] === 'musculacao');
  assert.ok(a && m && a[2] && m[2] && a[2] !== m[2]);
  assert.strictEqual(banco.ESPORTES_INICIAIS.length, 18);
  for (const n of ['Vôlei de praia', 'Futevôlei', 'Treino funcional', 'Crossfit', 'Yoga', 'Natação', 'Futebol de campo', 'Society', 'Futsal']) assert.ok(banco.ESPORTES_INICIAIS.some((e) => e[1] === n), n);
});
t('18.1-9/10. Venda: conta no esporte da compra; fora do produto, no principal', () => {
  const p = ARCH();
  assert.deepStrictEqual(R.esporteDaVenda(p, 'academia'), { esporte: 'academia', eixo: 'PRATICAR' });
  assert.deepStrictEqual(R.esporteDaVenda(p, 'corrida'), { esporte: 'caminhada', eixo: 'PRATICAR' });
  assert.deepStrictEqual(R.esporteDaVenda(p, null), { esporte: 'caminhada', eixo: 'PRATICAR' });
  assert.deepStrictEqual(R.esporteDaVenda({ viver: true, principal: null, esportes: {} }, 'academia'), { esporte: null, eixo: 'VIVER' });
});
t('18.1-11. Nível por esporte: Começar na corrida, Praticar na academia', () => {
  const n = R.nivelPorEsporte([{ dia: '2026-10-01', principal: 'COMECAR', esporte: 'corrida' }, { dia: '2026-11-01', principal: 'PRATICAR', esporte: 'academia' }], { hoje: '2026-12-27', prazoDias: 180 });
  assert.deepStrictEqual(n, { corrida: 'COMECAR', academia: 'PRATICAR' });
});
t('18.1-12. Cobertura: o Arch Fit aparece em caminhada e em academia, Começar e Praticar', () => {
  const est = [{ esporte: 'Caminhada', eixo: 'COMECAR', q: 3 }, { esporte: 'Caminhada', eixo: 'PRATICAR', q: 3 }, { esporte: 'Academia', eixo: 'COMECAR', q: 3 }, { esporte: 'Academia', eixo: 'PRATICAR', q: 3 }];
  const c = m17.calcular({ lojaId: 'L', lojas: [{ id: 'L', code: 'LOJA02' }], estoque: est }, {});
  const lin = c.itens['tres-eixos'][0].linhas;
  assert.deepStrictEqual(lin.map((l) => l[0].v), ['Academia', 'Caminhada']);
  for (const l of lin) { assert.strictEqual(l[1].v, 3); assert.strictEqual(l[2].v, 3); assert.strictEqual(l[3].v, 'sem estoque'); }
});
t('18.1-13. Migração: fases sem esporte vão para a fila com as fases guardadas', () => {
  assert.ok(banco.MIGRACAO.some((q) => q.includes('"fasesSemEsporte" =')));
  assert.ok(banco.MIGRACAO.some((q) => q.includes('SET "viver" = true')));
});
t('18.1-14. Sinal: pergunta com o esporte da compra', () => {
  const s = R.sinalDesistencia([{ dia: '2026-10-05', principal: 'PRATICAR', esporte: 'academia', saleId: 's1' }], { itens: [{ principal: 'VIVER' }] });
  assert.strictEqual(R.perguntaDesistencia(NOMES[s.ultimaFase.esporte]), 'E aí, ainda tá praticando academia?');
});
t('18.1. Venda abre com o esporte principal do item de fase mais alto', () => {
  const corr = R.validarProduto({ principal: 'corrida', esportes: { corrida: ['COMECAR'] } });
  assert.strictEqual(R.esporteSugerido([corr, ARCH(), { viver: true, esportes: {} }]), 'caminhada');
  assert.strictEqual(R.esporteSugerido([{ viver: true, esportes: {} }]), null);
});
t('18.1. Gestão: venda filtrada por esporte e tabela esporte × eixo', () => {
  const vendas = [{ loja: 'L', esporte: 'academia', principal: 'PRATICAR', espPrinc: 'caminhada', eixoPrinc: 'PRATICAR', qtd: 2, valor: 200 },
    { loja: 'L', esporte: 'caminhada', principal: 'COMECAR', espPrinc: 'caminhada', eixoPrinc: 'COMECAR', qtd: 1, valor: 100 }];
  const c = m17.calcular({ lojaId: 'L', lojas: [{ id: 'L', code: 'LOJA02' }], vendas, nomes: NOMES, filtroEsporte: 'academia' }, {});
  const tab = c.itens.venda.find((b) => b.t === 'tabela' && b.cols[0].rot === 'Esporte');
  assert.deepStrictEqual(tab.linhas.map((l) => l[0].v), ['Academia']);
  assert.strictEqual(tab.linhas[0][2].v, 2);
  assert.strictEqual(c.filtros[0].atual, 'academia');
});

console.log('\n' + ok + ' ok, ' + falhou + ' falha(s)');
process.exit(falhou ? 1 : 0);
