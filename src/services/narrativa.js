'use strict';
// Narrativas das marcas (dono 26/12/2026). Cada marca tem a sua e elas não se misturam.
//  - Sports & Tennis (marca 'esportes-e-tenis'): docs/narrativa-da-marca.md. Sem lista de palavras
//    proibidas: o dono tirou a proibição em 26/12/2026.
//  - Meta Fardamentos (marca 'meta-fardamentos'): docs/narrativa-meta-fardamentos.md. Tem trocas
//    obrigatórias (item 3.6 do documento), conferidas por conferirMeta() ao salvar frase, mensagem,
//    roteiro ou legenda da Meta Fardamentos.
// As frases prontas ficam na tabela MarcaFrase. Chave no banco: a da Sports & Tennis é a própria
// ("convite"); a das outras marcas leva o prefixo ("meta-fardamentos.convite").

const ST = 'esportes-e-tenis';
const META = 'meta-fardamentos';

const FRASES = {
  // Chave antiga 'pergunta' mantida (linha no banco); desde 28/12/2026 a abertura é aviso, não pergunta.
  pergunta: 'Não deixe o esporte pra depois.',
  empatia: 'Normal, a vida empurra.',
  plano: 'Vem na Sports & Tennis: você conta o que quer começar, sai com o que precisa pra começar, e a gente te acompanha.',
  convite: 'Bora começar hoje?',
  chamada: 'Começa hoje. Não deixa pra depois.',
  fracasso: 'Depois vira o mês inteiro.',
  sucesso: 'Você se torna a sua própria prioridade.',
  chamada_sozinha: 'Não deixa o esporte pra depois.',
  texto_completo: 'Não deixe o esporte pra depois. Normal, a vida empurra. Vem na Sports & Tennis: você conta o que quer começar, sai com o que precisa pra começar, e a gente te acompanha. Começa hoje. Não deixa pra depois.',
  chamada_comercial: 'Não deixe o esporte pra depois. Normal, a vida empurra. Mas depois vira o mês inteiro. Vem na Sports & Tennis: você conta o que quer começar, sai com o que precisa pra começar, e a gente te acompanha. Você se torna a sua própria prioridade. Começa hoje. Não deixa pra depois.',
};

// Item 2.3 de docs/narrativa-meta-fardamentos.md
const FRASES_META = {
  heroi: 'O empresário ou a empresária que quer a empresa preparada para atender o cliente.',
  vilao: 'O propósito que não chega no cliente.',
  plano: 'O propósito da tua empresa vai pra camiseta. Tua equipe veste e é vista com ele. Sendo vista, assume a responsabilidade de representar.',
  convite: 'Faz tua equipe transpirar o teu propósito.',
  fracasso: 'O propósito fica só na cabeça de quem lidera a empresa.',
  sucesso: 'O propósito sai da cabeça de quem lidera e chega no cliente, pelo funcionário.',
  texto_completo: 'O propósito da tua empresa chega no teu cliente? Quando ele fica só na cabeça de quem lidera a empresa, o cliente nunca sente. Na Meta Fardamentos, o teu propósito vai pra camiseta. Tua equipe veste, é vista com ele e assume a responsabilidade de representar. Aí o propósito sai da cabeça de quem lidera e chega no cliente, pelo funcionário. Faz tua equipe transpirar o teu propósito.',
};
// Frase ainda não aprovada pelo dono: aparece com o selo "proposta".
const PROPOSTAS_META = new Set(['texto_completo']);

const MARCAS = {
  [ST]: { nome: 'Sports & Tennis', frases: FRASES, propostas: new Set() },
  [META]: { nome: 'Meta Fardamentos', frases: FRASES_META, propostas: PROPOSTAS_META },
};
const CHAVES = Object.keys(FRASES);

const chaveBanco = (marca, chave) => (marca === ST ? chave : `${marca}.${chave}`);
const chaveDaLinha = (marca, l) => (marca === ST ? l.chave : String(l.chave).slice(marca.length + 1));

function falha(status, msg, extra) { const e = new Error(msg); e.status = status; if (extra) Object.assign(e, extra); return e; }
function marcaValida(m) {
  const k = String(m || ST).trim().toLowerCase();
  if (!MARCAS[k]) throw falha(400, `Marca desconhecida. Use: ${Object.keys(MARCAS).join(', ')}.`);
  return k;
}

// Item 3.6 de docs/narrativa-meta-fardamentos.md: o que não entra em texto da Meta Fardamentos e a troca.
const PROP = 'prop[oó]sito';
const B = '(?<![\\p{L}\\p{N}])'; // início de palavra (com acento)
const E = '(?![\\p{L}\\p{N}])';  // fim de palavra
const rx = (s) => new RegExp(s, 'giu');
function conferirMeta(texto) {
  const t = String(texto || '');
  const achados = [];
  const add = (trecho, troca, motivo) => achados.push({ trecho: trecho.trim(), troca, motivo });
  for (const m of t.matchAll(rx(`${B}(?:(?:o|a|do|da|ao|à|pro|pra|pela|pelo)\\s+)?don[oa]s?${E}(?:\\s+da\\s+empresa)?`))) add(m[0], 'quem lidera a empresa', 'Para quem comanda, use "quem lidera a empresa".');
  for (const m of t.matchAll(rx(`${B}empres[aá]rios?${E}`))) {
    const depois = t.slice(m.index + m[0].length, m.index + m[0].length + 30);
    if (!/^\s+(ou|e)\s+(a\s+|as\s+)?empres[aá]rias?/iu.test(depois)) add(m[0], 'o empresário ou a empresária', 'O herói é sempre "o empresário ou a empresária".');
  }
  for (const m of t.matchAll(rx(`${B}(?:vest\\p{L}*|vista)\\s+(?:o\\s+|a\\s+)?(?:teu|seu|tua|sua|o|nosso)?\\s*${PROP}`))) add(m[0], 'transpirar o teu propósito', 'A palavra da marca é transpirar.');
  for (const m of t.matchAll(rx(`${B}(?:descobr\\p{L}*|cri[aeo]\\p{L}*|defin\\p{L}*)\\s+(?:o\\s+|a\\s+)?(?:teu|seu|tua|sua|o|um)?\\s*${PROP}`))) add(m[0], '(tirar)', 'A empresa já tem propósito.');
  for (const m of t.matchAll(rx(`esporte\\s+pra\\s+depois|n[aã]o\\s+deixa\\s+pra\\s+depois`))) add(m[0], '(tirar)', 'Essa é a narrativa da Sports & Tennis.');
  return { ok: achados.length === 0, achados };
}
function exigirMeta(texto) {
  const r = conferirMeta(texto);
  if (r.ok) return r;
  const lista = r.achados.map((a) => (a.troca === '(tirar)' ? `"${a.trecho}": ${a.motivo}` : `"${a.trecho}" → "${a.troca}". ${a.motivo}`));
  throw falha(400, `Fora da narrativa da Meta Fardamentos: ${lista.join(' ')}`, { achados: r.achados });
}

// Grava as frases que ainda não existem no banco. Frase que o dono já editou não é sobrescrita.
async function garantirFrases(prisma) {
  let novas = 0;
  for (const [marca, cfg] of Object.entries(MARCAS)) {
    for (const [chave, texto] of Object.entries(cfg.frases)) {
      const r = await prisma.$executeRawUnsafe(
        'INSERT INTO "MarcaFrase" ("marca", "chave", "texto", "aprovada", "atualizadoPor", "createdAt", "updatedAt") VALUES ($1, $2, $3, $4, $5, NOW(), NOW()) ON CONFLICT ("chave") DO NOTHING',
        marca, chaveBanco(marca, chave), texto, !cfg.propostas.has(chave), 'seed-narrativa-2026-12-26');
      novas += Number(r) || 0;
    }
  }
  return novas;
}

async function lerLinhas(prisma, marca) {
  try { return await prisma.marcaFrase.findMany({ where: { marca }, orderBy: { chave: 'asc' } }); }
  catch (e) { console.error('[narrativa] tabela MarcaFrase:', e.message); return []; }
}

// { chave: texto } da marca. Banco sem a tabela ainda (deploy recém-feito): cai no texto padrão.
async function listarFrases(prisma, marca = ST) {
  const k = marcaValida(marca); const cfg = MARCAS[k];
  const porChave = Object.fromEntries((await lerLinhas(prisma, k)).map((l) => [chaveDaLinha(k, l), l.texto]));
  return Object.fromEntries(Object.keys(cfg.frases).map((c) => [c, porChave[c] || cfg.frases[c]]));
}

// Lista com aprovação e selo "proposta" para o que o dono ainda não aprovou.
async function detalharFrases(prisma, marca = ST) {
  const k = marcaValida(marca); const cfg = MARCAS[k];
  const linhas = Object.fromEntries((await lerLinhas(prisma, k)).map((l) => [chaveDaLinha(k, l), l]));
  return Object.keys(cfg.frases).map((c) => {
    const l = linhas[c];
    const aprovada = l ? l.aprovada !== false : !cfg.propostas.has(c);
    return { marca: k, chave: c, texto: (l && l.texto) || cfg.frases[c], aprovada, selo: aprovada ? null : 'proposta' };
  });
}

async function salvarFrase(prisma, chave, texto, quem, marca = ST) {
  const k = marcaValida(marca); const cfg = MARCAS[k];
  const chaves = Object.keys(cfg.frases);
  if (!chaves.includes(chave)) throw falha(400, `Chave desconhecida. Use: ${chaves.join(', ')}.`);
  const t = String(texto || '').trim();
  if (!t || t.length > 1000) throw falha(400, 'Frase vazia ou longa demais (máx. 1000 letras).');
  if (k === META) exigirMeta(t);
  const f = await prisma.marcaFrase.upsert({
    where: { chave: chaveBanco(k, chave) },
    update: { texto: t, atualizadoPor: quem || null },
    create: { marca: k, chave: chaveBanco(k, chave), texto: t, aprovada: !cfg.propostas.has(chave), atualizadoPor: quem || null },
  });
  return { ...f, chave };
}

module.exports = { ST, META, chaveBanco, MARCAS, FRASES, FRASES_META, PROPOSTAS_META, CHAVES, marcaValida, conferirMeta, exigirMeta, garantirFrases, listarFrases, detalharFrases, salvarFrase };
