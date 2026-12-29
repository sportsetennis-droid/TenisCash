'use strict';
// Testes do código paraibano (docs/narrativa-da-marca.md, item 7 do documento de 28/12/2026).
// Uso: DATABASE_URL=postgresql://...@localhost:.../teste node scripts/test-codigo-daqui.js
// Sem DATABASE_URL local, roda só os testes que não precisam de banco. Recusa banco que não seja localhost.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const cd = require('../src/services/codigoDaqui');
const n = require('../src/services/narrativa');
const R = require('../src/services/roteiro/regras');

const raiz = path.join(__dirname, '..');
const ler = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');
const L = cd.LUGARES_SEED.map(([nome, cidade]) => ({ nome, cidade, ativo: true }));
const E = cd.EXPRESSOES_SEED.map(([expressao, significado]) => ({ expressao, significado, ativo: true }));
const ctx = { lugares: L, expressoes: E };
const tipos = (t) => cd.alertas(t, ctx).map((a) => a.tipo);
let ok = 0; const falhas = [];
async function t(nome, fn) { try { await fn(); ok++; console.log('ok  ', nome); } catch (e) { falhas.push(nome); console.log('FALHA', nome, '\n     ', e.message); } }

(async () => {
  await t('1 CLAUDE.md cita a narrativa e as amostras', () => {
    const c = ler('CLAUDE.md');
    assert(/## Narrativa da marca/.test(c));
    assert(c.includes('docs/narrativa-da-marca.md') && c.includes('docs/narrativa/amostras-posts.html'));
  });
  await t('2 doc tem o ganho social e as regras do código paraibano', () => {
    const d = ler('docs/narrativa-da-marca.md');
    assert(d.includes('O ganho social: o código paraibano'));
    assert(d.includes('Regras do código paraibano'));
  });
  await t('3 MarcaFrase plano, texto_completo, convite e chamada_sozinha sem mudança', () => {
    assert.strictEqual(n.FRASES.plano, 'Vem na Sports & Tennis: você conta o que quer começar, sai com o que precisa pra começar, e a gente te acompanha.');
    assert.strictEqual(n.FRASES.texto_completo, 'Não deixe o esporte pra depois. Normal, a vida empurra. Vem na Sports & Tennis: você conta o que quer começar, sai com o que precisa pra começar, e a gente te acompanha. Começa hoje. Não deixa pra depois.');
    assert.strictEqual(n.FRASES.convite, 'Bora começar hoje?');
    assert.strictEqual(n.FRASES.chamada_sozinha, 'Não deixa o esporte pra depois.');
  });
  await t('4 seed: 9 lugares de João Pessoa, 3 de Campina, 8 expressões', () => {
    assert.strictEqual(L.filter((l) => l.cidade === 'JOAO_PESSOA').length, 9);
    assert.strictEqual(L.filter((l) => l.cidade === 'CAMPINA_GRANDE').length, 3);
    assert.strictEqual(E.length, 8);
  });
  await t('5 rivalidade', () => assert.deepStrictEqual(tipos('Campina é melhor que João Pessoa'), ['rivalidade']));
  await t('6 marca global', () => assert.deepStrictEqual(tipos('Mais amortecimento que a On'), ['marca_global']));
  await t('7 expressões demais', () => assert.deepStrictEqual(tipos('Chegou avexado, tava aperreado, mas foi arretado.'), ['expressoes_demais']));
  await t('   texto da narrativa sem alerta', () => assert.deepStrictEqual(tipos(n.FRASES.chamada_comercial + ' Vem na Sports & Tennis Praia do Bessa, em João Pessoa.'), []));
  await t('   lugar fora do cadastro vira "confira o lugar"', () => assert.deepStrictEqual(tipos('Bora correr na Praia de Copacabana.'), ['lugar_fora']));
  const jp = L.filter((l) => l.cidade === 'JOAO_PESSOA');
  await t('8 roteiro com "na Praia de Copacabana" recusado', () => {
    const r = cd.conferirRoteiro({ cena: 'Imagina amanhã cedo, na Praia de Copacabana, o ar fresco.' }, { permitidos: jp, expressoes: E });
    assert.strictEqual(r.ok, false); assert(/Copacabana/.test(r.erros[0].erro));
  });
  await t('9 roteiro de loja de João Pessoa com "na Orla de Tambaú" aceito', () => {
    assert.strictEqual(cd.conferirRoteiro({ cena: 'Imagina amanhã cedo, na Orla de Tambaú, o ar fresco.' }, { permitidos: jp, expressoes: E }).ok, true);
    const r = R.conferir({ cena: 'Imagina amanhã cedo, na Orla de Tambaú. O ar fresco.', dificuldade: 'O fôlego aperta.', prazer: 'O corpo acha o ritmo.', ganho_social: 'Você tira a foto e os amigos respondem.', linha_legenda: 'A orla te espera.',
      tomadas: Object.fromEntries(R.BLOCOS.map((b) => [b, 'Close do tênis.'])) }, { marco: 'o primeiro km', lugaresPermitidos: jp.map((l) => l.nome) });
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
  });
  await t('   lugar de Campina num roteiro de João Pessoa recusado', () => assert.strictEqual(cd.conferirRoteiro({ cena: 'Imagina, no Açude Velho.' }, { permitidos: jp, expressoes: E }).ok, false));
  await t('   expressão fora do cadastro recusada; três expressões recusadas', () => {
    assert.strictEqual(cd.conferirRoteiro({ cena: 'Oxente, imagina.' }, { permitidos: jp, expressoes: E }).ok, false);
    assert.strictEqual(cd.conferirRoteiro({ cena: 'Avexado, aperreado e arretado.' }, { permitidos: jp, expressoes: E }).ok, false);
    assert.strictEqual(cd.conferirRoteiro({ cena: 'Chegou avexado, foi arretado.' }, { permitidos: jp, expressoes: E }).ok, true);
  });
  await t('   cidade do roteiro: uma cidade só; duas = genérico', () => {
    assert.strictEqual(cd.cidadeDasLojas(['João Pessoa', 'João Pessoa']), 'JOAO_PESSOA');
    assert.strictEqual(cd.cidadeDasLojas(['Campina Grande']), 'CAMPINA_GRANDE');
    assert.strictEqual(cd.cidadeDasLojas(['João Pessoa', 'Campina Grande']), null);
  });
  await t('10 aprovar post sem as quatro regras = bloqueado', () => {
    assert.throws(() => cd.checarChecklist([9, 10, 11]), /12/);
    assert.throws(() => cd.checarChecklist([]), /9, 10, 11, 12/);
    assert.deepStrictEqual(cd.checarChecklist([12, 11, 10, 9]), [9, 10, 11, 12]);
  });
  await t('11 alcance 2.000 e 37 compartilhamentos = 1,9%', () => assert.strictEqual(cd.taxa(37, 2000), 1.9));
  const P = (tipo, alcance, compartilhamentos) => ({ tipo, alcance, compartilhamentos });
  const cod = [P('CODIGO_DAQUI', 1000, 20), P('CODIGO_DAQUI', 1500, 30), P('CODIGO_DAQUI', 2000, 50), P('CODIGO_DAQUI', 500, 10)];
  const atu = [P('ATUAL', 1000, 8), P('ATUAL', 1200, 12), P('ATUAL', 1800, 18), P('ATUAL', 1000, 10)];
  await t('12 comparação: 2,2% × 1,0% = "Código daqui passou"', () => {
    const r = cd.comparar([...cod, ...atu]);
    assert.strictEqual(r.codigoDaqui.taxa, 2.2); assert.strictEqual(r.atual.taxa, 1.0); assert.strictEqual(r.resultado, 'Código daqui passou');
  });
  await t('13 só 3 posts CODIGO_DAQUI com dado = "Sem base"', () => assert.strictEqual(cd.comparar([...cod.slice(0, 3), ...atu]).resultado, 'Sem base'));
  await t('14 post sem alcance = "falta dado" e fora da comparação', () => {
    const p = cd.enfeitar({ data: '2026-12-28', alcance: null, compartilhamentos: 5, salvamentos: 2 });
    assert.strictEqual(p.taxaCompartilhamentoTexto, 'falta dado'); assert.strictEqual(p.faltaDado, true);
    assert.strictEqual(cd.comparar([...cod, ...atu, { tipo: 'CODIGO_DAQUI', alcance: null, compartilhamentos: 99 }]).codigoDaqui.posts, 4);
  });
  const amostra = ler('public/narrativa/amostras-posts.html');
  await t('15 amostras: 14 telas em 5 posts (e cópia idêntica em docs)', () => {
    const telas = [...amostra.matchAll(/<figure class="tela" id="[^"]+" data-post="(post\d)"/g)].map((m) => m[1]);
    assert.strictEqual(telas.length, 14);
    assert.strictEqual(new Set(telas).size, 5);
    assert.strictEqual(ler('docs/narrativa/amostras-posts.html'), amostra);
  });
  await t('16 legenda do post 2', () => {
    const m = amostra.match(/<li data-post="post2"><strong>Legenda do post 2:<\/strong> ([^<]+)<\/li>/);
    assert.strictEqual(m[1].trim(), 'Salva pra próxima ida à orla e manda pra quem diz que começa segunda.');
    assert(ler('public/narrativa.html').includes("c.querySelector('strong')"), 'a tela tira o rótulo antes de copiar');
  });

  const url = process.env.DATABASE_URL || '';
  if (!url) { console.log('\n(sem DATABASE_URL local: testes de banco pulados)'); }
  else if (!/@(localhost|127\.0\.0\.1)(:\d+)?\//.test(url)) { console.log('\nRecusado: DATABASE_URL não é localhost.'); process.exit(1); }
  else {
    const { PrismaClient } = require('@prisma/client');
    const db = new PrismaClient();
    try {
      await cd.ensureSchema(db); await cd.ensureSchema(db); // idempotente
      await t('4b seed no banco: 9 + 3 lugares, 8 expressões, todos ativos', async () => {
        const ls = await cd.lugares(db); const es = await cd.expressoes(db);
        assert.strictEqual(ls.filter((l) => l.cidade === 'JOAO_PESSOA' && l.ativo).length, 9);
        assert.strictEqual(ls.filter((l) => l.cidade === 'CAMPINA_GRANDE' && l.ativo).length, 3);
        assert.strictEqual(es.filter((e) => e.ativo).length, 8);
      });
      await t('   desativar e reativar lugar; seed não reativa sozinho', async () => {
        const l = (await cd.lugares(db)).find((x) => x.nome === 'Rio Sanhauá');
        await cd.salvarLugar(db, { id: l.id, ativo: false }, 'teste');
        await cd.ensureSchema(db);
        assert.strictEqual((await cd.lugares(db, { soAtivos: true })).some((x) => x.nome === 'Rio Sanhauá'), false);
        await cd.salvarLugar(db, { id: l.id, ativo: true }, 'teste');
      });
      await t('10b aprovar no banco: sem as regras 400, com as quatro aprova', async () => {
        const p = await cd.salvarPost(db, { data: '2026-12-28', titulo: 'Teste', tipo: 'CODIGO_DAQUI', abordagens: [1, 3], alcance: 2000, compartilhamentos: 37, texto: 'Campina é melhor que João Pessoa' }, 'teste', ctx);
        assert.strictEqual(p.taxaCompartilhamento, 1.9);
        assert(p.alertas.some((a) => a.tipo === 'rivalidade'));
        await assert.rejects(() => cd.aprovarPost(db, p.id, [9, 10], 'teste'), /11, 12/);
        const a = await cd.aprovarPost(db, p.id, [9, 10, 11, 12], 'teste');
        assert(a.aprovadoEm);
      });
      await t('12b comparação no banco (28 dias)', async () => {
        await db.$executeRawUnsafe(`DELETE FROM "PostRede"`);
        const hoje = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
        for (const p of [...cod, ...atu]) await cd.salvarPost(db, { data: hoje, titulo: 'p', tipo: p.tipo, abordagens: [], alcance: p.alcance, compartilhamentos: p.compartilhamentos }, 'teste', ctx);
        await cd.salvarPost(db, { data: hoje, titulo: 'sem alcance', tipo: 'CODIGO_DAQUI', abordagens: [] }, 'teste', ctx);
        await cd.salvarPost(db, { data: '2026-01-01', titulo: 'velho', tipo: 'ATUAL', abordagens: [], alcance: 1000, compartilhamentos: 900 }, 'teste', ctx);
        const r = await cd.comparacao(db);
        assert.strictEqual(r.resultado, 'Código daqui passou'); assert.strictEqual(r.codigoDaqui.taxa, 2.2); assert.strictEqual(r.atual.taxa, 1.0);
        assert.strictEqual(r.foraDaComparacao.length, 1);
        const i = await cd.indicador(db);
        assert.strictEqual(i.taxaCompartilhamento, 2.2);
        await db.$executeRawUnsafe(`DELETE FROM "PostRede"`);
      });
    } finally { await db.$disconnect(); }
  }
  console.log(`\n${ok} testes ok${falhas.length ? `, ${falhas.length} com falha: ${falhas.join(' | ')}` : ''}`);
  process.exit(falhas.length ? 1 : 0);
})();
