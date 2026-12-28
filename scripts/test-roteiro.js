// Seção 19 — testes das regras do roteiro (sem banco e sem rede). node scripts/test-roteiro.js
'use strict';
const assert = require('assert');
const R = require('../src/services/roteiro/regras');
const IA = require('../src/services/roteiro/ia');

let n = 0;
const pend = [];
const t = (nome, fn) => { const r = fn(); if (r && r.then) { pend.push(r.then(() => { n++; console.log('ok  ', nome); })); return; } n++; console.log('ok  ', nome); };

const BOM = {
  cena: 'Imagina amanhã, seis da manhã, na orla. O vento ainda fresco. Você calça o tênis, e o pé assenta firme.',
  dificuldade: 'Os primeiros passos pesam, o fôlego aperta.',
  prazer: 'Mas lá pelo meio, o corpo acha o ritmo, e fica leve.',
  ganho_social: 'O km acaba. Você para, respira, tira a foto. Seus amigos respondem antes do café.',
  linha_legenda: 'O vento da manhã e o primeiro km.',
  tomadas: { conexao: 'vendedor olhando a câmera', empatia: 'vendedor sorrindo', cena: 'close do tênis no pé', dificuldade: 'vendedor sério',
    prazer: 'vendedor leve', ganho_social: 'vendedor mostra o celular', oferta: 'tênis na mão', chamada: 'vendedor aponta a loja' },
};
const ctx = { marco: 'o primeiro km', fatosConfirmados: [], cadastro: '', marcas: ['Nike', 'Adidas', 'Skechers'] };
const com = (campo, texto) => ({ ...BOM, [campo]: texto });

t('2. conexão de corrida em Começar', () => {
  assert.strictEqual(R.marcoPadrao('corrida', 'COMECAR').texto, 'o primeiro km');
  assert.strictEqual(R.conexao('o primeiro km'), 'Você tá deixando o primeiro km pra depois?');
});
t('3. eixo: fase mais baixa; só Performar em corrida → a próxima prova', () => {
  assert.strictEqual(R.eixoDoRoteiro(['PRATICAR', 'COMECAR']), 'COMECAR');
  assert.strictEqual(R.eixoDoRoteiro(['PERFORMAR']), 'PERFORMAR');
  assert.strictEqual(R.conexao(R.marcoPadrao('corrida', 'PERFORMAR').texto), 'Você tá deixando a próxima prova pra depois?');
  assert.strictEqual(R.marcoPadrao('futsal', 'PERFORMAR').texto, 'o próximo campeonato');
  assert.strictEqual(R.marcoPadrao('yoga', 'PRATICAR').texto, 'o treino de hoje');
  assert.strictEqual(R.marcosIniciais().length, 18 * 3);
});
t('4. oferta com 10 parcelas', () => {
  const o = R.oferta({ nome: 'Skechers Max Cushioning Endeavour Nova', preco: 599.9, parcelas: 10 });
  assert.ok(o.includes('10 vezes de R$ 59,99, total R$ 599,90'), o);
  assert.ok(o.endsWith('Nas lojas Sports & Tennis.'));
  assert.ok(!o.includes('sem juros'));
  assert.ok(R.oferta({ nome: 'X', preco: 599.9, parcelas: 10, semJuros: true }).includes('total R$ 599,90, sem juros.'));
});
t('5. arredondamento meio para cima', () => {
  const o = R.oferta({ nome: 'X', preco: 349.95, parcelas: 10 });
  assert.ok(o.includes('10 vezes de R$ 35,00, total R$ 349,95'), o);
  assert.strictEqual(R.reais(123456), '1.234,56');
});
t('6. sem regra de parcelamento: só o total', () => {
  assert.strictEqual(R.oferta({ nome: 'X', preco: 599.9, parcelas: 0 }), 'X. R$ 599,90. Nas lojas Sports & Tennis.');
});
t('referência de tom passa na conferência', () => {
  const c = R.conferir(BOM, ctx);
  assert.ok(c.ok, JSON.stringify(c.erros));
});
t('10. palavra proibida "movimento" reprova', () => {
  const c = R.conferir(com('prazer', 'O corpo entra em movimento e fica leve.'), ctx);
  assert.ok(!c.ok); assert.ok(c.erros.some((e) => /movimento/.test(e.erro)));
  for (const [campo, txt] of [['prazer', 'Nada de preguiça.'], ['prazer', 'É o básico.'], ['dificuldade', 'Você precisa praticar mais.'], ['cena', 'Imagina com desconto.'],
    ['ganho_social', 'Você emagrece.'], ['cena', 'Imagina, tipo um Nike.'], ['cena', 'Imagina com 10% de cashback.']]) {
    assert.ok(!R.conferir(com(campo, txt), ctx).ok, txt);
  }
});
t('11. número inventado reprova', () => {
  const c = R.conferir(com('cena', 'Imagina o tênis com 3 camadas de espuma.'), ctx);
  assert.ok(!c.ok); assert.ok(c.erros.some((e) => /número/.test(e.erro)));
  assert.ok(!R.conferir(com('cena', 'Imagina três quilômetros na orla.'), ctx).ok);
});
t('12. hora do dia passa', () => {
  assert.ok(R.conferir(com('cena', 'Imagina, cinco da tarde, na quadra. O som da bola. O tênis no pé.'), ctx).ok);
  assert.ok(R.conferir(com('cena', 'Imagina, às seis, na orla, o vento no rosto e o tênis no pé.'), ctx).ok);
});
t('13. nome de lugar → aviso para revisar', () => {
  const c = R.conferir(com('cena', 'Imagina amanhã, seis da manhã, na orla de Tambaú. O vento fresco, o tênis no pé.'), ctx);
  assert.ok(c.avisos.some((a) => /lugar/.test(a.aviso)), JSON.stringify(c));
});
t('14/29. a ficha da escrita não leva nome, marca, preço nem lojas', () => {
  const pesquisa = R.avaliarPesquisa({ produto_encontrado: true, fatos: [{ fato: 'palmilha com suporte de arco', fontes: ['https://www.skechers.com.br/x'] }] }, { dominiosOficiais: ['skechers.com.br'] });
  const f = R.ficha({ esporteNome: 'Corrida', eixo: 'COMECAR', marco: 'o primeiro km', produtoTipo: 'tênis', pesquisa, cadastro: '' });
  const s = JSON.stringify(f);
  for (const proib of ['Skechers', 'Endeavour', '599', 'R$', 'Bessa', 'loja']) assert.ok(!s.includes(proib), proib);
  assert.deepStrictEqual(Object.keys(f).sort(), ['eixo', 'esporte', 'fatos_confirmados', 'marco', 'para_que_serve', 'produto_cadastro', 'produto_tipo']);
  assert.deepStrictEqual(f.fatos_confirmados, ['palmilha com suporte de arco']);
});
t('8. sensações entram na ficha', () => {
  const f = R.ficha({ esporteNome: 'Corrida', eixo: 'COMECAR', marco: 'o primeiro km', sensacoes: ['macio no impacto', 'leve'] });
  assert.deepStrictEqual(f.sensacoes, ['macio no impacto', 'leve']);
  assert.ok(R.conferir(com('cena', 'Imagina, seis da manhã, na orla. O tênis macio no impacto.'), { ...ctx, sensacoes: f.sensacoes }).ok);
});
t('15. duração: 110 palavras a 150/min = 44 s, roteiro longo', () => {
  const texto = Array(110).fill('palavra').join(' ');
  const d = R.duracao({ cena: { texto } }, { palavrasPorMinuto: 150, duracaoAlvoSegundos: 35 });
  assert.strictEqual(d.palavras, 110); assert.strictEqual(d.segundos, 44); assert.strictEqual(d.longo, true);
  assert.strictEqual(R.duracao({ cena: { texto: 'a b c' } }).longo, false);
});
t('17. legenda com as lojas e as cidades', () => {
  const l = R.legenda({ conexao: 'C?', linhaLegenda: 'L', plano: 'P', chamada: 'Ch', lojas: ['Sports & Tennis Praia do Bessa', 'Sports & Tennis Rainha da Borborema'],
    cidades: ['João Pessoa', 'Campina Grande'], esporteNome: 'Corrida' });
  assert.ok(l.includes('📍 Sports & Tennis Praia do Bessa · Sports & Tennis Rainha da Borborema'));
  assert.ok(l.includes('#JoãoPessoa #CampinaGrande #corrida'), l);
  assert.strictEqual(l.split('\n')[0], 'C?'); assert.strictEqual(l.split('\n')[1], 'L');
});
t('19. medir', () => {
  assert.strictEqual(R.comparar(4, 6).texto, '+2 unidades (+50,0%)');
  assert.strictEqual(R.comparar(0, 3).texto, '+3 unidades (sem base)');
  assert.strictEqual(R.comparar(0, 3).percentual, null);
});
t('20. fato no site oficial = confirmado', () => {
  const p = R.avaliarPesquisa({ produto_encontrado: true, fatos: [{ fato: 'x', fontes: ['https://www.skechers.com.br/p'] }] }, { dominiosOficiais: ['skechers.com.br'] });
  assert.strictEqual(p.fatos[0].confirmado, true);
});
t('21. fato em 2 sites diferentes = confirmado', () => {
  const p = R.avaliarPesquisa({ produto_encontrado: true, fatos: [{ fato: 'x', fontes: ['https://www.netshoes.com.br/a', 'https://www.centauro.com.br/b'] }] });
  assert.strictEqual(p.fatos[0].confirmado, true);
});
t('22. fato com uma fonte só = não confirmado', () => {
  const p = R.avaliarPesquisa({ produto_encontrado: true, fatos: [{ fato: 'x', fontes: ['https://www.netshoes.com.br/a', 'https://netshoes.com.br/b'] }] });
  assert.strictEqual(p.fatos[0].confirmado, false);
  const r = R.avaliarPesquisa({ produto_encontrado: true, fatos: [{ fato: 'x', fontes: ['https://instagram.com/a', 'https://netshoes.com.br/b'] }] });
  assert.strictEqual(r.fatos[0].confirmado, false, 'rede social não conta');
  const v = R.avaliarPesquisa({ produto_encontrado: true, fatos: [{ fato: 'x', fontes: ['https://inventado.com/a', 'https://netshoes.com.br/b'] }] }, { vistos: new Set(['netshoes.com.br']) });
  assert.strictEqual(v.fatos[0].confirmado, false, 'link que a busca não devolveu não conta');
});
t('23. tecnologia sem fonte reprova', () => {
  assert.ok(!R.conferir(com('cena', 'Imagina, seis da manhã, na orla. A espuma Hyper Burst devolve o passo.'), ctx).ok);
  assert.ok(!R.conferir(com('cena', 'Imagina, seis da manhã, na orla. A placa de carbono empurra.'), ctx).ok);
  assert.ok(R.conferir(com('cena', 'Imagina, seis da manhã, na orla. A palmilha com suporte de arco firma o pé.'), { ...ctx, fatosConfirmados: ['palmilha com suporte de arco'] }).ok);
});
t('24. número da pesquisa passa', () => {
  assert.ok(R.conferir(com('cena', 'Imagina, seis da manhã, na orla. O drop de seis milímetros, o pé baixo.'), { ...ctx, fatosConfirmados: ['drop de 6 mm'] }).ok);
});
t('25. uso diferente do eixo → alerta', () => {
  const p = R.avaliarPesquisa({ produto_encontrado: true, para_que_serve: [{ uso: 'caminhada', fontes: ['https://skechers.com.br/a'] }] },
    { dominiosOficiais: ['skechers.com.br'], esporteId: 'corrida', esporteNome: 'Corrida' });
  assert.ok(p.alertas.some((a) => /Confira a classificação/.test(a) && /caminhada/.test(a)));
  const q = R.avaliarPesquisa({ produto_encontrado: true, para_que_serve: [{ uso: 'corrida de rua', fontes: ['https://skechers.com.br/a'] }] },
    { dominiosOficiais: ['skechers.com.br'], esporteId: 'corrida', esporteNome: 'Corrida' });
  assert.ok(!q.alertas.some((a) => /Confira/.test(a)));
});
t('26. fontes que se contradizem → não confirmado e alerta com os dois links', () => {
  const p = R.avaliarPesquisa({ produto_encontrado: true,
    para_que_serve: [{ uso: 'caminhada', fontes: ['https://a.com.br/1', 'https://b.com.br/2'], contradito: true }],
    fatos: [{ fato: 'indicado para corrida', fontes: ['https://a.com.br/1', 'https://b.com.br/2'], contradito: true }],
    contradicoes: [{ assunto: 'uso', fontes: ['https://a.com.br/1', 'https://b.com.br/2'] }] });
  assert.strictEqual(p.fatos[0].confirmado, false); assert.deepStrictEqual(p.paraQueServe, []);
  assert.ok(p.alertas.some((a) => a.includes('https://a.com.br/1') && a.includes('https://b.com.br/2')));
});
t('7. pesquisa sem o modelo: alerta e nenhum fato confirmado', () => {
  const p = R.avaliarPesquisa({ produto_encontrado: false, fatos: [{ fato: 'x', fontes: ['https://skechers.com.br/a'] }] }, { dominiosOficiais: ['skechers.com.br'] });
  assert.ok(p.alertas[0].startsWith('A pesquisa não achou este modelo'));
  assert.strictEqual(R.ficha({ esporteNome: 'Corrida', eixo: 'COMECAR', marco: 'm', pesquisa: p }).fatos_confirmados.length, 0);
});
t('campo vazio e tomada faltando reprovam', () => {
  assert.ok(!R.conferir(com('prazer', ''), ctx).ok);
  assert.ok(!R.conferir({ ...BOM, tomadas: { ...BOM.tomadas, oferta: '' } }, ctx).ok);
});
t('instrução tem as palavras proibidas e o JSON lê bloco ```json', () => {
  const ins = IA.instrucao();
  assert.ok(ins.includes('movimento') && ins.includes('cabe no bolso') && !ins.includes('{{PROIBIDAS}}'));
  assert.deepStrictEqual(IA.lerJson('aqui:\n```json\n{"a":1}\n```'), { a: 1 });
  assert.deepStrictEqual([...IA.dominiosVistos([{ type: 'web_search_tool_result', content: [{ type: 'web_search_result', url: 'https://www.x.com.br/a' }] }])], ['x.com.br']);
});
t('conta sem crédito ou chave errada param com mensagem clara', () => {
  assert.strictEqual(IA.erroDaConta(new Error('400 {"error":{"message":"Your credit balance is too low to access the Anthropic API."}}')).code, 'SEM_CREDITO');
  assert.strictEqual(IA.erroDaConta(Object.assign(new Error('invalid x-api-key'), { status: 401 })).code, 'SEM_CHAVE');
  assert.strictEqual(IA.erroDaConta(new Error('timeout')), null);
});
t('busca do Google (Gemini): domínios vistos e fontes de cada fato', () => {
  const g = {
    groundingChunks: [{ web: { uri: 'https://vertexaisearch.cloud.google.com/x1', title: 'skechers.com.br' } }, { web: { uri: 'https://vertexaisearch.cloud.google.com/x2', title: 'netshoes.com.br' } }],
    groundingSupports: [{ segment: { text: 'palmilha com suporte de arco removível' }, groundingChunkIndices: [0, 1] }],
  };
  assert.deepStrictEqual([...IA.dominiosDoGoogle(g)].sort(), ['netshoes.com.br', 'skechers.com.br']);
  const b = IA.completarFontes({ fatos: [{ fato: 'palmilha com suporte de arco', fontes: [] }] }, g);
  assert.deepStrictEqual(b.fatos[0].fontes.sort(), ['https://netshoes.com.br', 'https://skechers.com.br']);
});
t('busca do Groq: domínios das páginas abertas', () => {
  const ex = [{ type: 'search', output: 'Title: X URL: https://www.skechers.com.br/arch-fit', search_results: { results: [{ url: 'https://www.netshoes.com.br/p/1' }] } }];
  assert.deepStrictEqual([...IA.dominiosDoGroq(ex)].sort(), ['netshoes.com.br', 'skechers.com.br']);
});
t('IA em ordem: se a primeira falha, usa a próxima', async () => {
  const r = await IA.emOrdem('teste', [['anthropic', async () => { throw new IA.SemCredito(); }], ['groq', async () => 'ok']]);
  assert.strictEqual(r, 'ok');
  await assert.rejects(IA.emOrdem('teste', [['a', async () => { throw new Error('x'); }], ['b', async () => { throw new Error('y'); }]]), /x \| y/);
});
t('tipo do produto sem marca', () => {
  assert.strictEqual(R.tipoProduto('Tênis', 'TENIS SKECHERS X'), 'tênis');
  assert.strictEqual(R.tipoProduto('Chuteiras', 'CHUTEIRA X'), 'chuteira');
});

Promise.all(pend).then(() => console.log(`\n${n} testes ok`), (e) => { console.error('FALHOU', e); process.exit(1); });
