// =====================================================================
// treinoAtendimento.js — TREINO DA IA DE ATENDIMENTO PELO WHATSAPP (dono 29/12/2026)
// "Eu quero que a IA monitore todas as mensagens que chegam e ela me mande para o meu WhatsApp...
//  o que o cliente quer e o que a IA responderia. E daí eu aprovo ou eu desaprovo... Se eu
//  desaprovar, eu vou dizer como é que tem que ser e ela refaz e eu aprovo... ela só pode
//  responder no WhatsApp com a minha autorização."
//
// Fluxo:
//   1. Cliente escreve no privado → nada vai pra ele. A IA escreve uma proposta (sem chamar
//      vendedor, sem enviar) e manda pro WhatsApp do dono: "#12 · o que quer · eu responderia".
//   2. Dono: "OK 12" (ou "ok" = o último) → a proposta vai pro cliente e vira EXEMPLO aprovado.
//      "NÃO 12 <como tem que ser>" → vira REGRA, a IA refaz e manda de novo (v2). "NÃO 12" sem
//      texto → ela pergunta como tem que ser e a próxima mensagem do dono é a correção.
//   3. Regras e exemplos entram em toda proposta seguinte: é assim que ela aprende.
// Histórico: as tabelas não aceitam DELETE (gatilho), como na Super Inteligência.
// Liga/desliga: "TREINO ON/OFF/STATUS" no WhatsApp do dono (Config wa_treino; padrão ligado).
// =====================================================================
const { prisma } = require('../middleware');
const { sendCustomMessage, sendEvolutionRaw } = require('../whatsapp');
const { CEO } = require('../config/lojasContato');

const CFG_KEY = 'wa_treino';
// Quem escreve a proposta (dono 29/12/2026: "sem gastar nada externo, nem saldo de nada"):
//   'agente' (padrão): o Claude do plano do dono, numa tarefa agendada no notebook dele, olha a fila
//                       de 15 em 15 min (scripts/treino-agente.js). Fila vazia = nada a fazer.
//   'ia': a API do modelo configurado no servidor (gasta saldo de API).
function motor() { return String(process.env.TREINO_MOTOR || 'agente').toLowerCase() === 'ia' ? 'ia' : 'agente'; }
const DEBOUNCE_MS = 8000;
const MAX_REGRAS = 40;
const MAX_EXEMPLOS = 15;

let schemaOk = false;
async function ensureSchema(db = prisma) {
  if (schemaOk) return;
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "TreinoAtendimento" (
    "id" SERIAL PRIMARY KEY, "phone" TEXT NOT NULL, "replyJid" TEXT, "pushName" TEXT,
    "clienteTexto" TEXT NOT NULL, "intencao" TEXT, "proposta" TEXT, "versao" INT NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'pendente', "correcoes" JSONB NOT NULL DEFAULT '[]'::jsonb,
    "enviadoEm" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT NOW(), "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT NOW())`);
  await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "TreinoAtendimento_phone_status" ON "TreinoAtendimento" ("phone","status")`);
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "TreinoLicao" (
    "id" SERIAL PRIMARY KEY, "treinoId" INT, "tipo" TEXT NOT NULL, "clienteTexto" TEXT, "resposta" TEXT,
    "regra" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT NOW())`);
  // Histórico não se apaga (mesmo padrão da Super Inteligência).
  await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION "treino_sem_delete"() RETURNS trigger AS $$
    BEGIN RAISE EXCEPTION 'Histórico do treino não se apaga'; END; $$ LANGUAGE plpgsql`);
  for (const t of ['TreinoAtendimento', 'TreinoLicao']) {
    await db.$executeRawUnsafe(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = '${t}_sem_delete') THEN
      CREATE TRIGGER "${t}_sem_delete" BEFORE DELETE ON "${t}" FOR EACH ROW EXECUTE FUNCTION "treino_sem_delete"(); END IF; END $$`);
  }
  // Propostas do motor próprio (lista de produtos "👟 *...") saíram antes do agente e estavam erradas:
  // voltam pra fila para o agente reescrever (dono 29/12/2026).
  await db.$executeRawUnsafe(`UPDATE "TreinoAtendimento" SET "status" = 'aguardando', "updatedAt" = NOW() WHERE "status" = 'pendente' AND ("proposta" LIKE '👟 *%' OR COALESCE(TRIM("proposta"),'') = '')`).catch(() => {});
  schemaOk = true;
}

// ---------- chave ----------
let cache = { v: null, at: 0 };
async function ligado() {
  if (String(process.env.WA_TREINO || '') === '0') return false;
  if (Date.now() - cache.at < 30000 && cache.v !== null) return cache.v;
  const row = await prisma.config.findUnique({ where: { key: CFG_KEY } }).catch(() => null);
  cache = { v: row ? row.value !== 'off' : true, at: Date.now() };
  return cache.v;
}
async function setLigado(on) {
  const value = on ? 'on' : 'off';
  await prisma.config.upsert({ where: { key: CFG_KEY }, update: { value }, create: { id: CFG_KEY, key: CFG_KEY, value } });
  cache = { v: !!on, at: Date.now() };
}

// ---------- comandos do dono ----------
// "OK 12", "ok12", "aprovado 12", "sim 12", "ok" | "NÃO 12 texto", "nao 12", "refaz 12 texto" | "TREINO ON/OFF/STATUS"
function norm(t) { return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim(); }
function parseComando(text) {
  const raw = String(text || '').trim();
  const t = norm(raw).toLowerCase();
  let m = t.match(/^treino\s+(on|off|status|ligar|desligar|ligado|desligado)$/);
  if (m) return { tipo: 'chave', v: /^(on|ligar|ligado)$/.test(m[1]) ? 'on' : /^(off|desligar|desligado)$/.test(m[1]) ? 'off' : 'status' };
  m = t.match(/^(ok|okay|aprovado|aprovo|aprova|sim|pode|envia|manda)\s*#?\s*(\d+)[.!]*$/);
  if (m) return { tipo: 'ok', id: Number(m[2]) };
  if (/^(ok|okay|aprovado)[.!]*$/.test(t)) return { tipo: 'ok', id: null }; // só vale se houver UM treino esperando
  m = raw.match(/^\s*responde\s*#?\s*(\d+)\s*[:.,-]?\s*([\s\S]+)$/i);
  if (m) return { tipo: 'responde', id: Number(m[1]), texto: m[2].trim() };
  m = raw.match(/^\s*(n[aã]o|nao|reprovado|reprovo|refaz|refazer|errado)\s*#?\s*(\d+)\s*[:.,-]?\s*([\s\S]*)$/i);
  if (m) return { tipo: 'nao', id: Number(m[2]), fala: m[3].trim() };
  if (/^(n[aã]o|nao|reprovado|reprovo|refaz)[.!]*$/i.test(raw)) return { tipo: 'nao', id: null, fala: '' };
  return null;
}

// ---------- envio ----------
function ownerPhone() { return String(CEO.whatsapp).replace(/\D/g, ''); }
async function paraDono(msg) {
  const r = await sendCustomMessage(ownerPhone(), msg, { linkPreview: false }).catch((e) => ({ ok: false, error: e.message }));
  if (!r || !r.ok) console.warn('[treino] falha ao avisar o dono:', r && r.error);
  return r;
}
async function paraCliente(item, msg) {
  const r = await (item.replyJid ? sendEvolutionRaw(item.replyJid, msg) : sendCustomMessage(item.phone, msg))
    .catch((e) => ({ ok: false, error: e.message }));
  return r || { ok: false, error: 'sem resposta' };
}
function fmtTel(p) {
  const d = String(p || '').replace(/\D/g, '').replace(/^55/, '');
  return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : (d || 'sem número');
}

// ---------- aprendizado ----------
async function licoes() {
  await ensureSchema();
  const regras = await prisma.$queryRawUnsafe(`SELECT "regra" FROM "TreinoLicao" WHERE "tipo" = 'regra' AND "regra" <> '' ORDER BY "id" DESC LIMIT ${MAX_REGRAS}`);
  const exemplos = await prisma.$queryRawUnsafe(`SELECT "clienteTexto", "resposta" FROM "TreinoLicao" WHERE "tipo" = 'exemplo' ORDER BY "id" DESC LIMIT ${MAX_EXEMPLOS}`);
  return { regras: regras.map((r) => r.regra).reverse(), exemplos: exemplos.reverse() };
}

async function instrucoes(item, correcaoAgora) {
  const { regras, exemplos } = await licoes();
  let lojas = '';
  try { lojas = await require('./whatsappFunctions')._comprarText(item.pushName); } catch (e) { /* sem lista */ }
  const L = [
    'TREINO DO ATENDIMENTO (o dono aprova cada resposta antes de ir pro cliente):',
    '- Política da Sports & Tennis neste WhatsApp: NÃO vender por aqui. Quem quer comprar recebe a lista das lojas com o WhatsApp de cada uma, para comprar direto com a loja. NÃO use chamar_vendedor.',
    '- Troca, garantia, 2ª via do cupom, endereço das lojas, site ou falar com o Founder & CEO: diga que é só escrever *menu*.',
    '- Escreva a resposta como ela vai chegar no WhatsApp do cliente, pronta para enviar.',
    '',
    'FORMATO OBRIGATÓRIO da sua saída (duas partes):',
    'QUER: <em uma linha, o que o cliente quer>',
    'RESPOSTA:',
    '<a mensagem exata para o cliente>',
  ];
  if (lojas) L.push('', 'LISTA DAS LOJAS (use quando o cliente quiser comprar; copie os links exatamente):', lojas);
  if (regras.length) L.push('', 'REGRAS QUE O DONO JÁ ENSINOU (valem sempre, a mais nova vence):', ...regras.map((r, i) => `${i + 1}. ${r}`));
  if (exemplos.length) {
    L.push('', 'RESPOSTAS QUE O DONO JÁ APROVOU (siga o jeito):');
    for (const e of exemplos) L.push(`Cliente: ${String(e.clienteTexto).slice(0, 300)}\nResposta aprovada: ${String(e.resposta).slice(0, 600)}\n`);
  }
  if (item.proposta && correcaoAgora) {
    L.push('', 'ESTA RESPOSTA FOI REPROVADA. Sua proposta anterior foi:', item.proposta,
      '', 'O dono disse como tem que ser (siga à risca):', correcaoAgora);
  }
  return L.join('\n');
}

function separar(saida) {
  const s = String(saida || '').trim();
  const m = s.match(/QUER:\s*([^\n]*)\n+\s*RESPOSTA:\s*([\s\S]+)/i);
  if (m) return { intencao: m[1].trim(), proposta: m[2].trim() };
  return { intencao: '', proposta: s.replace(/^RESPOSTA:\s*/i, '').trim() };
}

// Sem o modelo: só reaproveita uma resposta que o dono já aprovou para mensagem parecida (nada inventado).
function palavras(t) { return new Set(norm(t).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2)); }
function parecida(a, b) {
  const A = palavras(a), B = palavras(b);
  if (!A.size || !B.size) return 0;
  let comum = 0; for (const w of A) if (B.has(w)) comum++;
  return comum / Math.max(A.size, B.size);
}
async function respostaAprovadaParecida(texto) {
  const { exemplos } = await licoes();
  let melhor = null;
  for (const e of exemplos) { const p = parecida(texto, e.clienteTexto); if (p >= 0.6 && (!melhor || p > melhor.p)) melhor = { p, resposta: e.resposta }; }
  return melhor ? melhor.resposta : '';
}

async function proporResposta(item, correcaoAgora = '') {
  const { getAttendantReply } = require('./aiAttendant');
  const extraSystem = await instrucoes(item, correcaoAgora);
  const r = await getAttendantReply({ phone: item.phone, text: item.clienteTexto, pushName: item.pushName, sessionKey: item.phone, draft: true, extraSystem });
  if (r && r.reply) return { ...separar(r.reply), origem: 'ia' };
  const aprovada = correcaoAgora ? '' : await respostaAprovadaParecida(item.clienteTexto);
  return aprovada ? { intencao: '', proposta: aprovada, origem: 'aprovada' } : { intencao: '', proposta: '', origem: 'sem-modelo' };
}

function cartao(item, origem = 'ia') {
  const v = item.versao > 1 ? ` (v${item.versao})` : '';
  const topo = `🎓 *Treino #${item.id}*${v} · ${item.pushName || 'Cliente'} · ${fmtTel(item.phone)}\n\n` +
    `💬 *Cliente:* "${String(item.clienteTexto).slice(0, 700)}"\n` +
    (item.intencao ? `🎯 *Quer:* ${item.intencao}\n` : '');
  if (!item.proposta) {
    return topo + `\n🤖 Não consegui escrever a resposta: a chave da API da Anthropic no servidor está sem crédito.\n\n` +
      `Para responder do seu jeito: *RESPONDE ${item.id}* + o texto exato que vai para o cliente.`;
  }
  return topo + `\n🤖 *Eu responderia*${origem === 'aprovada' ? ' (resposta que você já aprovou para mensagem parecida)' : ''}:\n${item.proposta}\n\n` +
    `Responda *OK ${item.id}* para enviar, *NÃO ${item.id}* + como tem que ser, ou *RESPONDE ${item.id}* + o texto exato.`;
}

// ---------- entrada do cliente ----------
const buffers = new Map(); // phone -> { texts, timer, pushName, replyJid }
function receberCliente({ phone, text, pushName, replyJid }) {
  const prev = buffers.get(phone);
  const b = prev || { texts: [] };
  if (prev) clearTimeout(prev.timer);
  b.texts.push(text); b.pushName = pushName; b.replyJid = replyJid || null;
  b.timer = setTimeout(() => {
    buffers.delete(phone);
    processarCliente({ phone, text: b.texts.join('\n'), pushName: b.pushName, replyJid: b.replyJid })
      .catch((e) => console.error('[treino] erro:', e.message));
  }, DEBOUNCE_MS);
  buffers.set(phone, b);
}

async function processarCliente({ phone, text, pushName, replyJid }) {
  await ensureSchema();
  // Cliente escreveu de novo com proposta ainda esperando o dono: junta e refaz a proposta.
  const [aberto] = await prisma.$queryRawUnsafe(`SELECT * FROM "TreinoAtendimento" WHERE "phone" = $1 AND "status" IN ('pendente','aguardando') ORDER BY "id" DESC LIMIT 1`, phone);
  let item;
  if (aberto) {
    const junto = aberto.clienteTexto + '\n' + text;
    [item] = await prisma.$queryRawUnsafe(`UPDATE "TreinoAtendimento" SET "clienteTexto" = $2, "pushName" = COALESCE($3, "pushName"), "replyJid" = COALESCE($4, "replyJid"), "versao" = "versao" + 1, "updatedAt" = NOW() WHERE "id" = $1 RETURNING *`, aberto.id, junto, pushName || null, replyJid || null);
  } else {
    [item] = await prisma.$queryRawUnsafe(`INSERT INTO "TreinoAtendimento" ("phone","replyJid","pushName","clienteTexto") VALUES ($1,$2,$3,$4) RETURNING *`, phone, replyJid || null, pushName || null, text);
  }
  if (motor() === 'agente') {
    // Vai pra fila: o agente escreve no próximo ciclo (até 15 min) e só então o cartão chega ao dono.
    await prisma.$executeRawUnsafe(`UPDATE "TreinoAtendimento" SET "status" = 'aguardando', "updatedAt" = NOW() WHERE "id" = $1`, item.id);
    console.log(`[treino] #${item.id} v${item.versao} de ${phone} na fila do agente`);
    return;
  }
  const p = await proporResposta(item).catch((e) => { console.error('[treino] proposta:', e.message); return { intencao: '', proposta: '' }; });
  [item] = await prisma.$queryRawUnsafe(`UPDATE "TreinoAtendimento" SET "intencao" = $2, "proposta" = $3, "updatedAt" = NOW() WHERE "id" = $1 RETURNING *`, item.id, p.intencao, p.proposta);
  await paraDono(cartao(item, p.origem));
  console.log(`[treino] #${item.id} v${item.versao} de ${phone} enviado ao dono`);
}

// ---------- resposta do dono ----------
// "ok"/"NÃO" sem número só valem quando há UM único treino esperando (auditoria 29/12: um cartão novo
// chegando no meio fazia o "ok" aprovar o cliente errado).
let aguardandoCorrecao = null; // { id, ate } — reprovou sem dizer como; a próxima fala dele (em 10 min) é a correção
async function unicoPendente() {
  const rows = await prisma.$queryRawUnsafe(`SELECT "id" FROM "TreinoAtendimento" WHERE "status" = 'pendente' ORDER BY "id" DESC LIMIT 2`);
  return rows.length === 1 ? rows[0].id : null;
}

async function buscar(id) {
  const [item] = await prisma.$queryRawUnsafe(`SELECT * FROM "TreinoAtendimento" WHERE "id" = $1`, id);
  return item || null;
}

async function aprovar(id, textoDoDono = null) {
  const item = await buscar(id);
  if (!item) return paraDono(`Não achei o treino #${id}.`);
  if (item.status === 'enviado') return paraDono(`O #${id} já foi enviado para ${item.pushName || 'o cliente'}.`);
  if (item.status === 'refazendo' || item.status === 'aguardando') return paraDono(`O #${id} ainda está sendo escrito/refeito. Espere o cartão chegar para aprovar.`);
  if (!textoDoDono && !item.proposta) return paraDono(`O #${id} está sem proposta. Responda *RESPONDE ${id}* + o texto exato.`);
  if (textoDoDono) await prisma.$executeRawUnsafe(`UPDATE "TreinoAtendimento" SET "proposta" = $2, "updatedAt" = NOW() WHERE "id" = $1 AND "status" = 'pendente'`, id, textoDoDono);
  // Trava: só um "OK" envia (dois OK seguidos não mandam em dobro).
  const [preso] = await prisma.$queryRawUnsafe(`UPDATE "TreinoAtendimento" SET "status" = 'enviando', "updatedAt" = NOW() WHERE "id" = $1 AND "status" = 'pendente' RETURNING *`, id);
  if (!preso) return paraDono(`O #${id} já está sendo enviado ou não está mais esperando.`);
  const r = await paraCliente(preso, preso.proposta);
  if (!r.ok) {
    await prisma.$executeRawUnsafe(`UPDATE "TreinoAtendimento" SET "status" = 'pendente', "updatedAt" = NOW() WHERE "id" = $1`, id);
    return paraDono(`⚠️ Não consegui enviar o #${id}: ${r.error || 'erro'}. Tente *OK ${id}* de novo.`);
  }
  item.proposta = preso.proposta; item.clienteTexto = preso.clienteTexto;
  await prisma.$executeRawUnsafe(`UPDATE "TreinoAtendimento" SET "status" = 'enviado', "enviadoEm" = NOW(), "updatedAt" = NOW() WHERE "id" = $1`, id);
  await prisma.$executeRawUnsafe(`INSERT INTO "TreinoLicao" ("treinoId","tipo","clienteTexto","resposta") VALUES ($1,'exemplo',$2,$3)`, id, item.clienteTexto, item.proposta);
  try { require('./aiAttendant').pushHistory(item.phone, 'user', item.clienteTexto); require('./aiAttendant').pushHistory(item.phone, 'assistant', item.proposta); } catch (e) { /* histórico em memória */ }
  if (aguardandoCorrecao && aguardandoCorrecao.id === id) aguardandoCorrecao = null;
  return paraDono(`✅ #${id} enviado para ${item.pushName || 'o cliente'}. Guardei como resposta aprovada.`);
}

async function reprovar(id, fala) {
  const item = await buscar(id);
  if (!item) return paraDono(`Não achei o treino #${id}.`);
  if (item.status === 'enviado') return paraDono(`O #${id} já foi enviado. A correção vale para as próximas: mande *NÃO ${id}* + a regra, que eu guardo.`).then(async () => {
    if (fala) await prisma.$executeRawUnsafe(`INSERT INTO "TreinoLicao" ("treinoId","tipo","clienteTexto","resposta","regra") VALUES ($1,'regra',$2,$3,$4)`, id, item.clienteTexto, item.proposta, fala);
  });
  if (!fala) {
    aguardandoCorrecao = { id, ate: Date.now() + 10 * 60 * 1000 };
    return paraDono(`Certo, #${id} reprovado. Como tem que ser? Escreva aqui que eu refaço.`);
  }
  aguardandoCorrecao = null;
  // Trava enquanto refaz: um "OK" no meio não manda a versão reprovada.
  const [refazendo] = await prisma.$queryRawUnsafe(`UPDATE "TreinoAtendimento" SET "status" = 'refazendo', "updatedAt" = NOW() WHERE "id" = $1 AND "status" = 'pendente' RETURNING "id"`, id);
  if (!refazendo) return paraDono(`O #${id} já está sendo refeito ou enviado.`);
  await prisma.$executeRawUnsafe(`INSERT INTO "TreinoLicao" ("treinoId","tipo","clienteTexto","resposta","regra") VALUES ($1,'regra',$2,$3,$4)`, id, item.clienteTexto, item.proposta, fala);
  const correcoes = Array.isArray(item.correcoes) ? item.correcoes : [];
  correcoes.push({ fala, proposta: item.proposta, ts: new Date().toISOString() });
  if (motor() === 'agente') {
    await prisma.$executeRawUnsafe(`UPDATE "TreinoAtendimento" SET "status" = 'aguardando', "versao" = "versao" + 1, "correcoes" = $2::jsonb, "updatedAt" = NOW() WHERE "id" = $1`, id, JSON.stringify(correcoes));
    return paraDono(`Anotado e guardado como regra. Refaço o #${id} no próximo ciclo (até 15 min).`);
  }
  const p = await proporResposta(item, fala).catch((e) => { console.error('[treino] refazer:', e.message); return { intencao: item.intencao, proposta: '' }; });
  const [novo] = await prisma.$queryRawUnsafe(`UPDATE "TreinoAtendimento" SET "status" = 'pendente', "intencao" = COALESCE(NULLIF($2,''), "intencao"), "proposta" = $3, "versao" = "versao" + 1, "correcoes" = $4::jsonb, "updatedAt" = NOW() WHERE "id" = $1 RETURNING *`,
    id, p.intencao, p.proposta, JSON.stringify(correcoes));
  return paraDono(cartao(novo, p.origem));
}

// Devolve true se a mensagem do dono era do treino (aí nada mais roda com ela).
async function tratarDono(text) {
  const c = parseComando(text);
  if (!c && aguardandoCorrecao && Date.now() > aguardandoCorrecao.ate) aguardandoCorrecao = null;
  if (!c && aguardandoCorrecao && String(text || '').trim()) { const id = aguardandoCorrecao.id; await reprovar(id, String(text).trim()); return true; }
  if (!c) return false;
  await ensureSchema();
  if (c.tipo === 'chave') {
    if (c.v !== 'status') await setLigado(c.v === 'on');
    const on = await ligado();
    const [p] = await prisma.$queryRawUnsafe(`SELECT COUNT(*)::int n FROM "TreinoAtendimento" WHERE "status" = 'pendente'`);
    const [l] = await prisma.$queryRawUnsafe(`SELECT COUNT(*) FILTER (WHERE "tipo"='regra')::int r, COUNT(*) FILTER (WHERE "tipo"='exemplo')::int e FROM "TreinoLicao"`);
    await paraDono((on ? '🎓 *TREINO LIGADO*: nenhuma resposta vai pro cliente sem o seu OK.' : '⏸️ *TREINO DESLIGADO*: o WhatsApp volta ao modo de antes (IA ON/OFF).') +
      `\nEsperando você: ${p.n} · Regras aprendidas: ${l.r} · Respostas aprovadas: ${l.e}`);
    return true;
  }
  if (c.tipo === 'ok') {
    const id = c.id || await unicoPendente();
    if (!id) { await paraDono('Qual treino? Responda *OK* + o número (ex.: OK 12).'); return true; }
    await aprovar(id); return true;
  }
  if (c.tipo === 'responde') { await aprovar(c.id, c.texto); return true; }
  if (c.tipo === 'nao') {
    const id = c.id || await unicoPendente();
    if (!id) { await paraDono('Qual treino? Responda *NÃO* + o número + como tem que ser.'); return true; }
    await reprovar(id, c.fala); return true;
  }
  return false;
}

// ---------- agente (tarefa agendada no notebook do dono) ----------
async function instrucoesBase() {
  const { regras, exemplos } = await licoes();
  let lojas = '';
  try { lojas = await require('./whatsappFunctions')._comprarText(''); } catch (e) { /* sem lista */ }
  return {
    politica: [
      'Você escreve a resposta que vai para o cliente no WhatsApp da Sports & Tennis. O dono aprova antes de enviar.',
      'Não vender por aqui: quem quer comprar recebe a lista das lojas com o WhatsApp de cada uma (campo lojas), para comprar direto com a loja.',
      'Troca, garantia, 2ª via do cupom, endereço das lojas, site ou falar com o Founder & CEO: diga que é só escrever *menu*.',
      'Nunca invente preço, tamanho, estoque, prazo ou condição. Produto: consulte o estoque (produtos) e só afirme o que veio de lá; tamanho só vale se estiver em tamanhos_em_loja.',
      'Funcionário de loja é Vendedor (nunca consultor). Nunca cite o Baratão.',
      'WhatsApp: mensagem curta (2 a 5 linhas), PT-BR informal, *negrito* do WhatsApp, no máximo 1 ou 2 emojis, sem tabela.',
    ],
    lojas,
    regras,
    exemplos,
  };
}

async function fila() {
  await ensureSchema();
  const itens = await prisma.$queryRawUnsafe(`SELECT "id","pushName","clienteTexto","intencao","proposta","versao","correcoes","createdAt" FROM "TreinoAtendimento" WHERE "status" = 'aguardando' ORDER BY "id" LIMIT 20`);
  if (!itens.length) return { itens: [] };
  return {
    itens: itens.map((i) => {
      const corr = Array.isArray(i.correcoes) ? i.correcoes : [];
      const ultima = corr.length ? corr[corr.length - 1] : null;
      // refazer = a última ação foi uma reprovação dessa proposta
      const refazer = ultima && ultima.proposta === i.proposta ? { propostaReprovada: ultima.proposta, comoTemQueSer: ultima.fala } : null;
      return { id: i.id, cliente: i.pushName || 'Cliente', mensagens: i.clienteTexto, versao: i.versao, refazer };
    }),
    instrucoes: await instrucoesBase(),
  };
}

async function salvarProposta(id, { intencao, proposta }) {
  await ensureSchema();
  const texto = String(proposta || '').trim();
  if (!texto) return { ok: false, error: 'proposta vazia' };
  const [item] = await prisma.$queryRawUnsafe(`UPDATE "TreinoAtendimento" SET "status" = 'pendente', "intencao" = $2, "proposta" = $3, "updatedAt" = NOW() WHERE "id" = $1 AND "status" = 'aguardando' RETURNING *`,
    Number(id), String(intencao || '').slice(0, 300), texto.slice(0, 3500));
  if (!item) return { ok: false, error: 'não está na fila (já escrita, enviada ou inexistente)' };
  await paraDono(cartao(item, 'ia'));
  console.log(`[treino] #${item.id} v${item.versao} proposta do agente enviada ao dono`);
  return { ok: true, id: item.id };
}

async function listar(limit = 50) {
  await ensureSchema();
  return prisma.$queryRawUnsafe(`SELECT "id","pushName","clienteTexto","intencao","proposta","versao","status","correcoes","enviadoEm","createdAt" FROM "TreinoAtendimento" ORDER BY "id" DESC LIMIT ${Math.min(Number(limit) || 50, 200)}`);
}

module.exports = { motor, fila, salvarProposta, ensureSchema, ligado, setLigado, parseComando, receberCliente, processarCliente, tratarDono, listar, licoes, _separar: separar, _cartao: cartao };
