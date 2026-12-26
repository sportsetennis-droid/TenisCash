'use strict';
// Narrativa da Sports & Tennis (dono 26/12/2026) — regra completa em docs/narrativa-da-marca.md.
// 1) As frases prontas da marca (tabela MarcaFrase).
// 2) A trava das palavras proibidas em texto para consumidor e cliente: vale ao salvar frase da marca,
//    mensagem, roteiro e legenda. NÃO vale para nome de produto do catálogo ("Camiseta Básica" passa).

const PROIBIDAS = [
  { termo: 'movimento', re: /\bmovimentos?\b/, troca: 'esporte, ou o nome do esporte' },
  { termo: 'o básico certo', re: /\bo basico certo\b/, troca: 'o que precisa pra começar' },
  { termo: 'básico', re: /\bbasicos?\b/, troca: 'o que precisa pra começar' },
  { termo: 'cabe no bolso', re: /\bcabe no bolso\b/, troca: 'o que precisa pra começar' },
  { termo: 'cabendo no bolso', re: /\bcabendo no bolso\b/, troca: 'o que precisa pra começar' },
  { termo: 'pro teu bolso', re: /\bpro teu bolso\b/, troca: 'o que precisa pra começar' },
  { termo: 'custo-benefício', re: /\bcusto[\s-]*beneficio\b/, troca: 'o que precisa pra começar' },
  { termo: 'tuas primeiras semanas', re: /\btuas primeiras semanas\b/, troca: 'a gente te acompanha' },
  { termo: 'preguiça', re: /\bpreguic(a|as|oso|osa|osos|osas)\b/, troca: 'tirar: o vilão é o "depois", nunca a pessoa' },
  { termo: 'não faça isso', re: /\bnao faca isso\b/, troca: 'tirar e reescrever como pergunta' },
  { termo: 'você precisa praticar', re: /\b(voce|vc) precisa praticar\b/, troca: 'você quer começar' },
];
// Regra 7: texto da narrativa não fala de comissão nem de porcentagem.
const SO_NARRATIVA = [
  { termo: 'comissão', re: /\bcomiss(ao|oes)\b/, troca: 'tirar: a narrativa não fala de comissão' },
  { termo: 'porcentagem', re: /%|\bpor ?cento\b|\bporcentage(m|ns)\b|\bpercentua(l|is)\b/, troca: 'tirar: a narrativa não fala de porcentagem' },
];

const normal = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Devolve as palavras proibidas achadas no texto, sem repetir, com a troca de cada uma.
function conferirTexto(texto, { narrativa = false } = {}) {
  const t = normal(texto);
  const achados = [];
  for (const p of narrativa ? [...PROIBIDAS, ...SO_NARRATIVA] : PROIBIDAS) {
    // "o básico certo" já achado cobre o "básico" solto: não repete.
    if (p.re.test(t) && !achados.some((a) => normal(a.termo).includes(normal(p.termo)))) achados.push({ termo: p.termo, troca: p.troca });
  }
  return achados;
}

function mensagemDeErro(achados) {
  return 'Texto fora da narrativa da marca: ' + achados.map((a) => `"${a.termo}" → use: ${a.troca}`).join('; ') + '.';
}

// Para usar ao salvar: lança erro 400 com a troca sugerida.
function exigirNarrativa(texto, opcoes) {
  const achados = conferirTexto(texto, opcoes);
  if (achados.length) {
    const e = new Error(mensagemDeErro(achados));
    e.status = 400;
    e.achados = achados;
    throw e;
  }
}

const FRASES = {
  pergunta: 'Você tá deixando o esporte pra depois?',
  empatia: 'Normal, a vida empurra.',
  plano: 'Vem na Sports & Tennis: você conta o que quer começar, sai com o que precisa pra começar, e a gente te acompanha.',
  convite: 'Bora começar hoje?',
  chamada: 'Começa hoje. Não deixa pra depois.',
  fracasso: 'Depois vira o mês inteiro.',
  sucesso: 'Você se torna a sua própria prioridade.',
  chamada_sozinha: 'Não deixa o esporte pra depois.',
  texto_completo: 'Você tá deixando o esporte pra depois? Normal, a vida empurra. Vem na Sports & Tennis: você conta o que quer começar, sai com o que precisa pra começar, e a gente te acompanha. Começa hoje. Não deixa pra depois.',
  chamada_comercial: 'Você tá deixando o esporte pra depois? Normal, a vida empurra. Mas depois vira o mês inteiro. Vem na Sports & Tennis: você conta o que quer começar, sai com o que precisa pra começar, e a gente te acompanha. Você se torna a sua própria prioridade. Começa hoje. Não deixa pra depois.',
};
const CHAVES = Object.keys(FRASES);

// Grava as frases que ainda não existem no banco. Frase que o dono já editou não é sobrescrita.
async function garantirFrases(prisma) {
  let novas = 0;
  for (const [chave, texto] of Object.entries(FRASES)) {
    const r = await prisma.$executeRawUnsafe(
      'INSERT INTO "MarcaFrase" ("chave", "texto", "atualizadoPor", "createdAt", "updatedAt") VALUES ($1, $2, $3, NOW(), NOW()) ON CONFLICT ("chave") DO NOTHING',
      chave, texto, 'seed-narrativa-2026-12-26');
    novas += Number(r) || 0;
  }
  return novas;
}

async function listarFrases(prisma) {
  let linhas = [];
  try { linhas = await prisma.marcaFrase.findMany({ orderBy: { chave: 'asc' } }); }
  catch (e) { console.error('[narrativa] tabela MarcaFrase:', e.message); }
  const porChave = Object.fromEntries(linhas.map((l) => [l.chave, l.texto]));
  // Banco sem a tabela ainda (deploy recém-feito): cai no texto padrão.
  return Object.fromEntries(CHAVES.map((c) => [c, porChave[c] || FRASES[c]]));
}

async function salvarFrase(prisma, chave, texto, quem) {
  if (!CHAVES.includes(chave)) {
    const e = new Error(`Chave desconhecida. Use: ${CHAVES.join(', ')}.`); e.status = 400; throw e;
  }
  const t = String(texto || '').trim();
  if (!t || t.length > 1000) { const e = new Error('Frase vazia ou longa demais (máx. 1000 letras).'); e.status = 400; throw e; }
  exigirNarrativa(t, { narrativa: true });
  return prisma.marcaFrase.upsert({
    where: { chave },
    update: { texto: t, atualizadoPor: quem || null },
    create: { chave, texto: t, atualizadoPor: quem || null },
  });
}

module.exports = { PROIBIDAS, FRASES, CHAVES, conferirTexto, exigirNarrativa, mensagemDeErro, garantirFrases, listarFrases, salvarFrase };
