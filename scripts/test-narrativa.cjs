'use strict';
// Testes da narrativa da marca (docs/narrativa-da-marca.md, item 4). Sem banco.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const n = require('../src/services/narrativa');

let ok = 0;
const t = (nome, fn) => { fn(); ok += 1; console.log('ok -', nome); };
const raiz = path.join(__dirname, '..');

t('1. CLAUDE.md aponta para docs/narrativa-da-marca.md', () => {
  const c = fs.readFileSync(path.join(raiz, 'CLAUDE.md'), 'utf8');
  assert(/Narrativa da marca/.test(c) && c.includes('docs/narrativa-da-marca.md'));
  assert(fs.existsSync(path.join(raiz, 'docs/narrativa-da-marca.md')));
});
t('2. frase plano', () => assert.strictEqual(n.FRASES.plano, 'Vem na Sports & Tennis: você conta o que quer começar, sai com o que precisa pra começar, e a gente te acompanha.'));
t('3. texto_completo termina certo', () => assert(n.FRASES.texto_completo.endsWith('e a gente te acompanha. Começa hoje. Não deixa pra depois.')));
t('4. convite e chamada_sozinha', () => {
  assert.strictEqual(n.FRASES.convite, 'Bora começar hoje?');
  assert.strictEqual(n.FRASES.chamada_sozinha, 'Não deixa o esporte pra depois.');
});
const erro = (texto) => { try { n.exigirNarrativa(texto); return null; } catch (e) { assert.strictEqual(e.status, 400); return e.message; } };
t('5. "Sai com o básico" bloqueia com a troca', () => assert(/o que precisa pra começar/.test(erro('Sai com o básico'))));
t('6. "Bom custo-benefício" bloqueia com a troca', () => assert(/o que precisa pra começar/.test(erro('Bom custo-benefício'))));
t('7. "Você precisa praticar" bloqueia com a troca', () => assert(/você quer começar/.test(erro('Você precisa praticar'))));
t('8. nome de produto "Camiseta Básica" não é bloqueado', () => assert.strictEqual(erro('Camiseta Básica'), null));
t('extra: as frases prontas passam na própria trava (com comissão/porcentagem)', () => {
  for (const [k, v] of Object.entries(n.FRASES)) assert.deepStrictEqual(n.conferirTexto(v, { narrativa: true }), [], k);
});
t('extra: movimento, preguiça, não faça isso, bolso, primeiras semanas', () => {
  for (const s of ['Bora pro movimento', 'Sem preguiça', 'Não faça isso', 'cabe no bolso', 'pro teu bolso', 'nas tuas primeiras semanas']) assert(erro(s), s);
});
t('extra: comissão e % só na frase da narrativa', () => {
  assert.strictEqual(erro('50% de desconto'), null);
  assert.strictEqual(n.conferirTexto('Ganhe 2% de comissão', { narrativa: true }).length, 2);
});
t('extra: "o básico certo" aparece uma vez só', () => assert.strictEqual(n.conferirTexto('o básico certo').length, 1));
t('10. docs/auditoria-narrativa.md existe', () => assert(fs.existsSync(path.join(raiz, 'docs/auditoria-narrativa.md'))));
console.log(`\n${ok} testes ok`);
