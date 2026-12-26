'use strict';
// Testes da narrativa da marca (docs/narrativa-da-marca.md). Sem banco.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const n = require('../src/services/narrativa');

let ok = 0;
const fila = [];
const t = (nome, fn) => fila.push([nome, fn]);
const raiz = path.join(__dirname, '..');
const ler = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');

t('CLAUDE.md tem a seção "Narrativa da marca" apontando para o documento', () => {
  const c = ler('CLAUDE.md');
  assert(/## Narrativa da marca/.test(c) && c.includes('docs/narrativa-da-marca.md'));
});
t('frase plano', () => assert.strictEqual(n.FRASES.plano, 'Vem na Sports & Tennis: você conta o que quer começar, sai com o que precisa pra começar, e a gente te acompanha.'));
t('texto_completo termina certo', () => assert(n.FRASES.texto_completo.endsWith('e a gente te acompanha. Começa hoje. Não deixa pra depois.')));
t('convite e chamada_sozinha', () => {
  assert.strictEqual(n.FRASES.convite, 'Bora começar hoje?');
  assert.strictEqual(n.FRASES.chamada_sozinha, 'Não deixa o esporte pra depois.');
});
t('nome da marca escrito Sports & Tennis em todas as frases', () => {
  for (const v of Object.values(n.FRASES)) assert(!/Esportes e T[eê]nis/i.test(v));
});
t('sem lista de palavras proibidas (dono 26/12)', () => {
  assert(!('PROIBIDAS' in n) && !('exigirNarrativa' in n));
  assert(!/exigirNarrativa/.test(ler('src/services/criacao.js')));
  assert(!/Palavras e frases proibidas/.test(ler('docs/narrativa-da-marca.md')));
});
t('etiquetas com as frases originais', () => assert(ler('src/routes/labels.js').includes("'MOVIMENTO, CONFIANÇA E ATITUDE.'")));
t('auditoria existe', () => assert(fs.existsSync(path.join(raiz, 'docs/auditoria-narrativa.md'))));
// ---------- Narrativa da Meta Fardamentos (docs/narrativa-meta-fardamentos.md, item 4) ----------
const erroMeta = (texto) => { try { n.exigirMeta(texto); return null; } catch (e) { assert.strictEqual(e.status, 400); return e.message; } };
t('M1 CLAUDE.md tem a seção "Narrativa da Meta Fardamentos" com a regra de não misturar', () => {
  const c = ler('CLAUDE.md');
  assert(/## Narrativa da Meta Fardamentos/.test(c) && c.includes('docs/narrativa-meta-fardamentos.md') && /não se misturam/.test(c));
  assert(fs.existsSync(path.join(raiz, 'docs/narrativa-meta-fardamentos.md')));
});
t('M2 sete frases da Meta com marca meta-fardamentos; texto_completo é proposta', async () => {
  assert.deepStrictEqual(Object.keys(n.FRASES_META), ['heroi', 'vilao', 'plano', 'convite', 'fracasso', 'sucesso', 'texto_completo']);
  assert.strictEqual(n.FRASES_META.convite, 'Faz tua equipe transpirar o teu propósito.');
  assert(n.PROPOSTAS_META.has('texto_completo') && n.PROPOSTAS_META.size === 1);
  const doc = ler('docs/narrativa-meta-fardamentos.md');
  for (const v of Object.values(n.FRASES_META)) assert(doc.includes(v), v);
  for (const v of Object.values(n.FRASES_META)) assert(n.conferirMeta(v).ok, `frase da marca reprovada: ${v}`);
});
t('M2b selo "proposta" no texto_completo (sem banco: cai no padrão)', () => {
  const fake = { marcaFrase: { findMany: async () => [] } };
  return n.detalharFrases(fake, 'meta-fardamentos').then((d) => {
    const tc = d.find((x) => x.chave === 'texto_completo');
    assert.strictEqual(tc.aprovada, false); assert.strictEqual(tc.selo, 'proposta');
    assert(d.filter((x) => x.chave !== 'texto_completo').every((x) => x.aprovada && x.marca === 'meta-fardamentos'));
  });
});
t('M3 frases da Sports & Tennis ficam esportes-e-tenis e não mudaram de texto', () => {
  assert.strictEqual(n.ST, 'esportes-e-tenis');
  assert.strictEqual(n.MARCAS['esportes-e-tenis'].frases, n.FRASES);
  assert.strictEqual(n.FRASES.pergunta, 'Você tá deixando o esporte pra depois?');
  const sql = require('../src/services/ensureApexSchema').STATEMENTS.join('\n');
  assert(/ADD COLUMN IF NOT EXISTS "marca" TEXT NOT NULL DEFAULT 'esportes-e-tenis'/.test(sql));
  assert(!/\bDROP\b/i.test(sql), 'nada destrutivo no boot');
  assert.strictEqual(n.chaveBanco('esportes-e-tenis', 'convite'), 'convite');
  assert.strictEqual(n.chaveBanco('meta-fardamentos', 'convite'), 'meta-fardamentos.convite');
});
t('M4 "Fale com o dono da empresa" → troca "quem lidera a empresa"', () => assert(/quem lidera a empresa/.test(erroMeta('Fale com o dono da empresa'))));
t('M5 "Veste o teu propósito" → troca "transpirar o teu propósito"', () => assert(/transpirar o teu propósito/.test(erroMeta('Veste o teu propósito'))));
t('M6 "A gente descobre o teu propósito" → "A empresa já tem propósito."', () => assert(/A empresa já tem propósito\./.test(erroMeta('A gente descobre o teu propósito'))));
t('M7 "O empresário que quer..." → troca "o empresário ou a empresária"', () => {
  assert(/o empresário ou a empresária/.test(erroMeta('O empresário que quer a equipe pronta')));
  assert.strictEqual(erroMeta('O empresário ou a empresária que quer a equipe pronta'), null);
});
t('M8 "Deixa o esporte pra depois?" na Meta → narrativa da Sports & Tennis', () => assert(/narrativa da Sports & Tennis/.test(erroMeta('Deixa o esporte pra depois?'))));
t('M8b Sports & Tennis continua sem lista: conferir só vale para a Meta', () => {
  assert.strictEqual(n.conferirMeta('Faz tua equipe transpirar o teu propósito.').ok, true);
  assert.strictEqual(n.conferirMeta('Redondo, abandono, donativo').ok, true); // "dono" só como palavra inteira
});
t('M8c peça da Meta no registro de criação mostra a troca', () => assert(/conferirMeta/.test(ler('src/services/criacao.js'))));
t('M9 auditoria da Meta existe', () => assert(fs.existsSync(path.join(raiz, 'docs/auditoria-narrativa-meta.md'))));
(async () => {
  for (const [nome, fn] of fila) { await fn(); ok += 1; console.log('ok -', nome); }
  console.log(`\n${ok} testes ok`);
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
