'use strict';
// Confere se a fala do dono vazou para a peça (regra do dono, 11/12/2026).
// Mesma regra do conferidor da skill criar-do-contexto: mudou aqui, mudar lá.
// Pega expressão repetida; a mesma ideia com sinônimos só a leitura humana pega.

const VAZIAS = new Set(('a o as os um uma uns umas e ou de do da dos das no na nos nas em por pelo pela pelos pelas para pra pro pras pros ' +
  'com sem que se ao aos eu tu ele ela eles elas voce voces vc vcs gente me te lhe seu sua seus suas meu minha meus minhas nosso nossa nossos nossas ' +
  'isso isto esse essa esses essas este esta estes estas aquele aquela aquilo dele dela ser estar ter foi era sao sou tem tinha ha so mais mas tambem ja ' +
  'nao sim como quando onde qual quais quem porque pq ate entre depois antes muito bem la aqui ai agora entao todo toda todos todas cada vai vem dia').split(' '));
// Palavras do nosso assunto: sozinhas não provam cópia.
const NEUTRAS = ['tenis', 'cliente', 'loja', 'vendedor', 'pessoa', 'pe', 'par', 'esporte'];
// Nomes e assinatura: sempre liberados.
const SEMPRE_LIBERADO = ['meu presente de natal e na sports & tennis', 'sports & tennis', 'praia do bessa', 'praia de tambau', 'praia de manaira',
  'rainha da borborema', 'campina grande', 'tambia'];
// Princípios de dentro: não aparecem em peça, mesmo que não estejam na mensagem do dia.
const PROIBIDO = [/principal produto/, /super produto/, /\bconsultor/];

const limpa = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[ \t]+/g, ' ');
// O trecho liberado só vale como palavra inteira: liberar "e" não apaga a letra do meio das outras.
const inteira = (l) => new RegExp('(?<![a-z0-9])' + l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![a-z0-9])', 'g');
const singular = (t) => {
  if (t.length < 4 || !t.endsWith('s') || t === 'tenis') return t;
  if (t.endsWith('oes') || t.endsWith('aes')) return t.slice(0, -3) + 'ao';
  if (/[rz]es$/.test(t)) return t.slice(0, -2);
  return t.slice(0, -1);
};
const tokens = (s) => (s.match(/[a-z0-9]+/g) || []).filter((t) => !VAZIAS.has(t) && (t.length > 2 || t === 'pe' || /\d/.test(t))).map(singular);
// Mesma família: fecha/fechar, apoio/apoia. Não junta conforto/conforme nem lança/lançamento.
const igual = (a, b) => {
  if (a === b) return true;
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n += 1;
  return n >= 4 && n / Math.max(a.length, b.length) >= 0.78;
};
const tem = (lista, t) => lista.some((x) => igual(x, t));
const frases = (s) => s.split(/[.!?\n:;]+/).map(tokens).filter((f) => f.length);

function conferir(ctxBruto, pecaBruta, liberadas = []) {
  const ctx = frases(limpa(ctxBruto));
  let peca = limpa(pecaBruta);
  for (const l of [...liberadas.map((x) => limpa(x).replace(/[.!?\s]+$/, '')), ...SEMPRE_LIBERADO]) if (l) peca = peca.replace(inteira(l), '\n');
  const doDono = [...new Set(ctx.flat())];
  const pares = ctx.flatMap((f) => f.slice(1).map((t, i) => [f[i], t]));
  const motivos = new Set();
  const comuns = new Set();
  for (const p of PROIBIDO) { const m = peca.match(p); if (m) motivos.add(`"${m[0]}" não entra em peça`); }
  for (const f of frases(peca)) {
    const fortes = [...new Set(f.filter((t) => !tem(NEUTRAS, t) && tem(doDono, t)))];
    fortes.forEach((t) => comuns.add(t));
    if (fortes.length >= 2) motivos.add('na mesma frase: ' + fortes.join(', '));
    if (fortes.length && f.length >= 3 && f.every((t) => tem(doDono, t))) motivos.add('frase feita só com palavras dele: ' + f.join(' '));
    f.slice(1).forEach((t, i) => {
      if (tem(NEUTRAS, f[i]) && tem(NEUTRAS, t)) return;
      if (pares.some(([a, b]) => igual(a, f[i]) && igual(b, t))) motivos.add(`expressão: ${f[i]} ${t}`);
    });
  }
  const distintas = [];
  for (const t of comuns) if (!tem(distintas, t)) distintas.push(t);
  if (distintas.length >= 3) motivos.add('palavras dele espalhadas pela peça: ' + distintas.join(', '));
  return { motivos: [...motivos], comuns: distintas, lidas: [ctx.flat().length, tokens(limpa(pecaBruta)).length] };
}

module.exports = { conferir, limpa };
