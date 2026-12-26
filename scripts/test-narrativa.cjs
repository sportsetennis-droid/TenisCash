'use strict';
// Testes da narrativa da marca (docs/narrativa-da-marca.md). Sem banco.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const n = require('../src/services/narrativa');

let ok = 0;
const t = (nome, fn) => { fn(); ok += 1; console.log('ok -', nome); };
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
console.log(`\n${ok} testes ok`);
