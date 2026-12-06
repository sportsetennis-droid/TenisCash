// Acesso de RECRUTAMENTO ao painel do RH para pessoas da equipe (dono 2026-12-05:
// "Libere o acesso do vendedor Jonas para ver a parte do RH pq ele vai fazer as análises").
// Quem está na lista vê e analisa vagas e candidatos (currículo, triagem, notas de
// entrevista, mover de etapa) e contrata (dono 2026-12-06: "Coloque Jonas com acesso
// triagem entrevista proposta contratado reprovado"). Na contratação o salário é sempre o
// padrão do dono e o cargo é o da vaga: ver dadosContratacao. Salário, documentos, férias,
// exclusão e avaliação da equipe continuam só com dono/administração.
// Lista em Config 'rh_acesso_recrutamento' (JSON de userIds). Se a chave não existe,
// semeia uma vez com o vendedor ativo chamado Jonas — só se houver exatamente um.

const KEY = 'rh_acesso_recrutamento';
let estado = { pessoas: null, origem: null, aviso: null };

// Rotas do /api/rh/admin liberadas para o recrutamento (método + caminho).
const ROTAS = [
  ['GET', /^\/meta\/?$/],
  ['GET', /^\/dashboard\/?$/],
  ['GET', /^\/jobs\/?$/],
  ['GET', /^\/candidates\/?$/],
  ['GET', /^\/candidates\/[^/]+\/?$/],
  ['GET', /^\/candidates\/[^/]+\/resume\/?$/],
  ['POST', /^\/candidates\/[^/]+\/scorecard\/?$/],
  ['POST', /^\/candidates\/[^/]+\/move\/?$/],
  ['POST', /^\/candidates\/[^/]+\/hire\/?$/],
];
const rotaLiberada = (method, path) => ROTAS.some(([m, re]) => m === method && re.test(path));

// Recrutamento escolhe só loja e admissão; sem salaryCents/jobTitle o hire usa o salário padrão e o cargo da vaga.
const dadosContratacao = ({ storeId, admissionDate, confirmExisting } = {}) => ({ storeId, admissionDate, confirmExisting });

async function semear(prisma) {
  const jonas = await prisma.user.findMany({
    where: { active: true, role: 'seller', name: { startsWith: 'Jonas', mode: 'insensitive' } },
    select: { id: true },
  });
  if (jonas.length !== 1) {
    estado.aviso = jonas.length ? 'mais de um vendedor Jonas: escolher no banco' : 'vendedor Jonas não encontrado';
    console.warn('[rh-acesso]', estado.aviso);
    return [];
  }
  await prisma.config.upsert({ where: { key: KEY }, create: { id: KEY, key: KEY, value: JSON.stringify([jonas[0].id]) }, update: {} });
  estado.origem = 'semeado: Jonas';
  console.log('[rh-acesso] recrutamento liberado para o Jonas');
  return [jonas[0].id];
}

async function idsLiberados(prisma) {
  const row = await prisma.config.findUnique({ where: { key: KEY } });
  let ids;
  if (!row) ids = await semear(prisma);
  else {
    try { ids = JSON.parse(row.value); } catch (_) { ids = []; }
    if (!Array.isArray(ids)) ids = [];
    estado.origem = estado.origem || 'config';
  }
  estado.pessoas = ids.length;
  return ids;
}

async function temAcesso(prisma, userId) {
  if (!userId) return false;
  const ids = await idsLiberados(prisma);
  if (!ids.includes(userId)) return false;
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { active: true } });
  return !!(u && u.active);
}

const estadoAcessoRecrutamento = () => ({ ...estado });
function registrarErro(e) { estado.aviso = 'erro: ' + String((e && e.message) || e).slice(0, 200); console.error('[rh-acesso]', estado.aviso); }

module.exports = { registrarErro, KEY, rotaLiberada, dadosContratacao, temAcesso, idsLiberados, estadoAcessoRecrutamento };
