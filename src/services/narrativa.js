'use strict';
// Narrativa da Sports & Tennis (dono 26/12/2026) — regra completa em docs/narrativa-da-marca.md.
// As frases prontas da marca ficam na tabela MarcaFrase.
// Sem lista de palavras proibidas: o dono tirou a proibição em 26/12/2026.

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
  return prisma.marcaFrase.upsert({
    where: { chave },
    update: { texto: t, atualizadoPor: quem || null },
    create: { chave, texto: t, atualizadoPor: quem || null },
  });
}

module.exports = { FRASES, CHAVES, garantirFrases, listarFrases, salvarFrase };
