const express = require('express');
const crypto = require('crypto');
const { sendCustomMessage, sendEvolutionRaw, isMetaWhatsAppConfigured, isEvolutionConfigured, formatPhoneBR, getMetaWhatsAppConfigSummary, setMetaWhatsAppCredentials } = require('../whatsapp');
const { authMiddleware, adminMiddleware, prisma } = require('../middleware');
const { saveMetaWhatsAppCredentials } = require('../services/whatsappCredentials');
const { getAttendantReply, isEnabled: attendantEnabled, isMainRoboOn, setRoboSwitch } = require('../services/aiAttendant');
const { CEO } = require('../config/lojasContato');
const { handleMetaWebhook, INSTANCE: METAFARD_INSTANCE } = require('../services/metaFardamentosAttendant');
const { handleBarataoWebhook, INSTANCE: BARATAO_INSTANCE } = require('../services/barataoAttendant');
const { handleMetaApsWebhook, INSTANCE: METAAPS_INSTANCE } = require('../services/metaApsAttendant');
const { captureEvolutionMessages } = require('../services/whatsappInbox');
const { STORE_ARCHIVE } = require('../services/whatsappStoreArchive');
const waFunctions = require('../services/whatsappFunctions');
const treino = require('../services/treinoAtendimento');
const crm = require('../services/crmContacts');
const { canalByInstance } = require('../config/canais');

// Anti-duplicata do webhook: id da mensagem -> quando foi processada (10 min).
const SEEN_TTL_MS = 10 * 60 * 1000;
const seenMsgIds = new Map();
function alreadyHandled(id) {
  const now = Date.now();
  if (seenMsgIds.size > 2000) {
    for (const [k, t] of seenMsgIds) if (now - t > SEEN_TTL_MS) seenMsgIds.delete(k);
  }
  const t = seenMsgIds.get(id);
  if (t && now - t < SEEN_TTL_MS) return true;
  seenMsgIds.set(id, now);
  return false;
}

// COMANDO DO DONO no número principal: liga/desliga o robô (menu + IA) com uma
// mensagem. Só vale vindo do número do dono (config/lojasContato CEO.whatsapp).
function isOwnerPhone(phone) {
  return waFunctions.phoneVariants(phone).includes(String(CEO.whatsapp).replace(/\D/g, ''));
}
// ---- Agentes dos vendedores: interruptor próprio (Config 'wa_agentes_vendedores'; padrão LIGADO) ----
const agentManager = require('../services/agentManager');
const sellerAgentRoute = require('./sellerAgent');
let _agSwitch = null, _agAt = 0;
async function agentesOn() {
  if (Date.now() - _agAt > 60000) {
    try { const row = await prisma.config.findUnique({ where: { key: 'wa_agentes_vendedores' } }); _agSwitch = row ? row.value === 'on' : null; _agAt = Date.now(); } catch (_) {}
  }
  return _agSwitch === null ? true : _agSwitch;
}
async function setAgentesSwitch(on) {
  const value = on ? 'on' : 'off';
  await prisma.config.upsert({ where: { key: 'wa_agentes_vendedores' }, update: { value }, create: { id: 'wa_agentes_vendedores', key: 'wa_agentes_vendedores', value } });
  _agSwitch = !!on; _agAt = Date.now();
}
// Só mídia que a pessoa mandou de propósito pede "manda por texto". Reação, figurinha, edição,
// apagar mensagem, enquete etc. ficam em silêncio.
function isMediaMessage(m) {
  return !!(m && (m.audioMessage || m.pttMessage || m.imageMessage || m.videoMessage || m.documentMessage || m.documentWithCaptionMessage));
}
function parseAgentesCmd(text) {
  const t = String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[!.]+$/, '').trim();
  if (/^agentes? ?(off|desligar|desliga)$/.test(t)) return 'off';
  if (/^agentes? ?(on|ligar|liga)$/.test(t)) return 'on';
  if (/^agentes? ?(status|\?)$|^perguntas$/.test(t)) return 'status';
  return null;
}
const _sellerByPhone = new Map();
async function findSellerByPhone(phone) {
  const hit = _sellerByPhone.get(phone);
  if (hit && Date.now() - hit.at < 5 * 60000) return hit.seller;
  const variants = waFunctions.phoneVariants(phone);
  const seller = variants.length ? await prisma.user.findFirst({ where: { role: 'seller', active: true, phone: { in: variants } }, select: { id: true, name: true, phone: true } }).catch(() => null) : null;
  _sellerByPhone.set(phone, { seller, at: Date.now() });
  return seller;
}
function parseRoboCmd(text) {
  const t = String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[!.]+$/, '').trim();
  if (/^(ia|robo) ?(off|desligar|desliga|desligada)$|^(desligar|desliga) (a )?(ia|robo)$/.test(t)) return 'off';
  if (/^(ia|robo) ?(on|ligar|liga|ligada)$|^(ligar|liga) (a )?(ia|robo)$/.test(t)) return 'on';
  if (/^(ia|robo) ?(status|\?)$/.test(t)) return 'status';
  return null;
}

// ---------------------------------------------------------------------
// ROBÔ RESPEITA O HUMANO (dono 2026-11-12: "a IA ficou mandando coisas sem
// ler... a pessoa não queria atendimento de IA" / "quando alguém responder a
// IA precisa parar automaticamente").
// 1) Se ALGUÉM DA LOJA respondeu esse contato pelo celular/app nos últimos 30
//    dias, a conversa é humana: o robô fica quieto (só atende pedido explícito
//    "2 via" / "menu"). Respostas do robô saem pela API e NÃO entram como
//    fromMe no monitor — fromMe = gente da equipe.
// 2) Cliente pede gente ("quero falar com atendente", "não quero robô") -> o
//    robô para nessa conversa por 24h.
// 3) A IA espera a pessoa terminar de escrever (8s sem msg nova) e responde
//    TUDO junto — não responde cada pedaço.
// ---------------------------------------------------------------------
const HUMAN_WINDOW_MS = 30 * 24 * 3600 * 1000;
async function humanTalkingRecently(instance, chatJids) {
  try {
    const row = await prisma.whatsappMessage.findFirst({
      where: { instance, chatJid: { in: chatJids.filter(Boolean) }, fromMe: true, ts: { gte: new Date(Date.now() - HUMAN_WINDOW_MS) } },
      select: { id: true },
    });
    return !!row;
  } catch (e) { return false; } // banco fora: não bloqueia
}
const OPT_OUT_MS = 24 * 3600 * 1000;
const optedOut = new Map(); // phone -> até quando o robô fica quieto
// Cliente pediu VENDEDOR pelo menu (Quero comprar -> 2): a IA para nessa conversa.
waFunctions.onHumanHandoff = (phone) => optedOut.set(phone, Date.now() + OPT_OUT_MS);
const OPT_OUT_RE = /(nao quero (falar com |atendimento (de|com) )?(robo|ia|bot|maquina|automatico)|quero falar com (uma |um )?(pessoa|humano|atendente|vendedor|vendedora|gente)|falar com (um |uma )?(atendente|humano|pessoa)|atendente humano|para de (me )?responder)/;
function normTxt(x) { return String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ª/g, 'a').replace(/\s+/g, ' ').trim(); }
function isExplicitRequest(t) { return /^(menu)[!?.]*$/.test(t) || /\b(2|segunda) ?a? ?via\b/.test(t); }

const AI_DEBOUNCE_MS = 8000;
const soMenuSent = new Map(); // phone -> último envio do menu no modo só menu
const SO_MENU_INTERVAL_MS = 10 * 60 * 1000;
const aiBuffers = new Map(); // phone -> { texts, timer }

// IA no privado (depois do debounce). Confere de novo se a equipe entrou na
// conversa enquanto a pessoa digitava.
async function runAi({ instance, phone, text, pushName, jid, sendToClient }) {
  if (optedOut.has(phone)) return;
  if (await treino.ligado()) return; // treino ligado: nada sai sem o OK do dono (resposta já enfileirada não vai)
  if (await humanTalkingRecently(instance, [jid])) return;
  console.log(`[whatsapp/evolution] priv ${phone} (${pushName}): "${text.slice(0, 160)}"`);
  const result = await getAttendantReply({ phone, text, pushName, isGroup: false, senderName: pushName, sessionKey: phone });
  if (result.ok && result.reply) {
    const r = await sendToClient(result.reply);
    console.log(`[whatsapp/evolution] resposta IA -> ${phone}: ${r.ok ? 'OK' : 'FAIL ' + r.error}`);
  } else if (!result.skip && !result.silent) {
    console.warn(`[whatsapp/evolution] sem resposta p/ ${phone}:`, result.error || 'desconhecido');
  }
}

const router = express.Router();
const DEFAULT_VERIFY_TOKEN = 'teniscash-whatsapp-webhook-2026';

function verifySignature(rawBody, signatureHeader, appSecret) {
  if (!rawBody || !signatureHeader || !appSecret) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const a = Buffer.from(signatureHeader);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

router.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const expectedToken = process.env.META_WHATSAPP_VERIFY_TOKEN || process.env.WHATSAPP_VERIFY_TOKEN || DEFAULT_VERIFY_TOKEN;

  if (mode === 'subscribe' && token && challenge && expectedToken && token === expectedToken) {
    return res.status(200).send(challenge);
  }

  return res.sendStatus(403);
});

router.post('/webhook', async (req, res) => {
  // Responde rápido (Meta exige < 3s, senão desabilita webhook)
  res.json({ received: true });

  try {
    const body = req.body || {};
    if (body.object !== 'whatsapp_business_account') return;

    for (const entry of (body.entry || [])) {
      for (const change of (entry.changes || [])) {
        if (change.field !== 'messages') continue;
        const value = change.value || {};
        const messages = value.messages || [];
        const contacts = value.contacts || [];

        for (const msg of messages) {
          const from = msg.from;
          const profileName = contacts.find((c) => c.wa_id === from)?.profile?.name || 'cliente';
          const text = msg.text?.body || msg.button?.text || msg.interactive?.button_reply?.title || '(mídia/outro tipo)';
          console.log(`[whatsapp/webhook] mensagem recebida | from=${from} (${profileName}) | type=${msg.type} | text="${text.slice(0, 120)}"`);

          if (msg.text && msg.text.body) require('../ai/rede/ganchos').whatsappMensagem({ empresa: 'meta-cloud', telefone: from, texto: msg.text.body });

          // Auto-resposta inicial
          try {
            const reply = `Olá ${profileName}! 👋\n\nRecebemos sua mensagem na Sports & Tennis. Em instantes um atendente vai te responder.\n\nEnquanto isso, dá uma olhada na nossa loja: https://www.sportsetennis.com.br`;
            const r = await sendCustomMessage(from, reply);
            console.log(`[whatsapp/webhook] auto-reply para ${from}: ${r.ok ? 'OK msgId=' + r.messageId : 'FAIL ' + r.error}`);
          } catch (err) {
            console.error(`[whatsapp/webhook] erro auto-reply ${from}:`, err.message);
          }
        }

        // Statuses (sent/delivered/read/failed)
        for (const st of (value.statuses || [])) {
          console.log(`[whatsapp/webhook] status | id=${st.id} | status=${st.status} | recipient=${st.recipient_id}`);
        }
      }
    }
  } catch (err) {
    console.error('[whatsapp/webhook] erro processando entry:', err);
  }
});

// =====================================================================
// WEBHOOK DA EVOLUTION API — mensagens recebidas no numero da loja (9671)
// caem aqui e sao respondidas pelo atendente de IA (automatico).
// Interruptor: env AI_ATTENDANT_ENABLED='false' desliga a IA.
// =====================================================================
// Auditoria 18/11/2026: o webhook é público. Antes de qualquer poder (comando do dono, agente do
// vendedor), confirma que a mensagem é de verdade: apikey da Evolution no corpo OU a própria
// Evolution confirma que a mensagem existe (findMessages). Forjada = ignorada.
const webhookAuthStats = { apikey: 0, evolution: 0, rejeitada: 0, ultimaRejeicao: null };
function safeEq(a, b) {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && require('crypto').timingSafeEqual(x, y);
}
async function webhookGenuine(body, instance, data) {
  const k = String(body.apikey || '');
  const keys = [process.env.EVOLUTION_API_KEY, ...String(process.env.EVOLUTION_WEBHOOK_KEYS || '').split(',')].map((s) => String(s || '').trim()).filter(Boolean);
  if (k && keys.some((x) => safeEq(x, k))) { webhookAuthStats.apikey++; return true; }
  const key = (data && data.key) || {};
  const base = process.env.EVOLUTION_API_URL; const apikey = process.env.EVOLUTION_API_KEY;
  if (key.id && instance && base && apikey) {
    try {
      const r = await fetch(`${base}/chat/findMessages/${encodeURIComponent(instance)}`, {
        method: 'POST', headers: { apikey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ where: { key: { id: key.id } } }), signal: AbortSignal.timeout(8000),
      });
      if (r.ok) {
        const j = await r.json().catch(() => null);
        const recs = Array.isArray(j) ? j : (j && j.messages && (j.messages.records || j.messages)) || (j && j.records) || [];
        const hit = (Array.isArray(recs) ? recs : []).find((x) => x && x.key && x.key.id === key.id);
        if (hit && (!hit.key.remoteJid || !key.remoteJid || hit.key.remoteJid === key.remoteJid || hit.key.remoteJidAlt === key.remoteJid)) { webhookAuthStats.evolution++; return true; }
      }
    } catch (_) {}
  }
  webhookAuthStats.rejeitada++; webhookAuthStats.ultimaRejeicao = new Date().toISOString();
  console.warn('[whatsapp/evolution] mensagem NÃO confirmada (possível forjada) — sem comando/agente', instance, key.id || '?');
  return false;
}
router.webhookAuthStats = webhookAuthStats;
router.webhookGenuine = webhookGenuine;

router.post('/evolution', async (req, res) => {
  res.json({ received: true }); // responde rapido (Evolution nao espera)

  try {
    const body = req.body || {};
    const event = body.event || body.type || '';
    const instance = (body.instance || body.instanceName || '').toString();
    const _d0 = Array.isArray(body.data) ? body.data[0] : (body.data || {});
    console.log(`[whatsapp/evolution] HIT instance="${instance}" event="${event}" jid="${(_d0 && _d0.key && _d0.key.remoteJid) || '?'}"`);
    // Loja 05 archives both new messages and history received during pairing.
    // It must return before every attendant: connecting it authorizes no replies.
    const isStoreArchive = instance === STORE_ARCHIVE.key;
    if (event && !/messages[._]upsert/i.test(event) &&
        !(isStoreArchive && /messages[._]set/i.test(event))) return;
    if (isStoreArchive) {
      const archiveData = Array.isArray(body.data?.messages) ? body.data.messages : body.data;
      await captureEvolutionMessages({ ...body, data: archiveData });
      // CRM: mensagem NOVA (não o histórico do pareamento) cadastra o contato e pergunta o nome.
      if (/messages[._]upsert/i.test(event) && !Array.isArray(body.data?.messages)) {
        await crm.handleEvolutionInbound({ instance, body }).catch((e) => console.error('[crm] loja:', e.message));
      }
      return;
    }

    // MONITOR: grava toda mensagem (todas as instancias) pro dono acompanhar no admin.
    // Fire-and-forget + try/catch interno: NUNCA atrapalha o atendente de IA.
    captureEvolutionMessages(body).catch(() => {});
    require('../ai/rede/ganchos').whatsappEvolution(instance, body);

    // NÚMEROS DAS LOJAS S&T (Bessa, Tambiá, Rainha, Manaíra...): a equipe atende pelo
    // celular. O sistema só cadastra quem chega no CRM da S&T e pergunta o nome.
    const canal = canalByInstance(instance);
    if (canal && canal.mode === 'loja') {
      await crm.handleEvolutionInbound({ instance, body }).catch((e) => console.error('[crm] loja:', e.message));
      return;
    }

    // BARATÃO e META FARDAMENTOS: cadastra no CRM DA PRÓPRIA EMPRESA e pergunta o nome
    // antes do atendente. Quando o nome chega, o atendente recebe a 1ª mensagem original.
    if (instance && (instance === METAFARD_INSTANCE || instance === BARATAO_INSTANCE)) {
      const g = await crm.handleEvolutionInbound({ instance, body }).catch((e) => { console.error('[crm]', e.message); return { action: 'continue' }; });
      if (g.action === 'stop') return;
      if (g.parsed && typeof g.text === 'string' && g.text && g.text !== g.parsed.text) crm.rewriteText(body, g.text);
    }

    // META FARDAMENTOS: instancia propria -> atendente proprio, isolado da S&T.
    if (instance && instance === METAFARD_INSTANCE) {
      await handleMetaWebhook(body);
      return;
    }

    // BARATAO DOS ESPORTES: instancia propria -> atendente proprio (perfil baratao,
    // mesmo catalogo da S&T filtrado pra loja Baratao / LOJA01).
    if (instance && instance === BARATAO_INSTANCE) {
      await handleBarataoWebhook(body);
      return;
    }

    // META APS (saude publica / APS): instancia propria -> atendente proprio,
    // assistente de saude que acolhe o cidadao e encaminha pra equipe da UBS.
    if (instance && instance === METAAPS_INSTANCE) {
      await handleMetaApsWebhook(body);
      return;
    }

    const data = Array.isArray(body.data) ? body.data[0] : (body.data || {});
    const key = data.key || {};

    if (key.fromMe) return; // nao responde as proprias mensagens
    const jid = key.remoteJid || '';
    if (!jid || jid === 'status@broadcast') return;

    // A Evolution às vezes entrega a MESMA mensagem 2x no webhook -> o cliente
    // recebia a resposta dobrada. Cada mensagem tem um id único (key.id):
    // já processado nos últimos 10 min = ignora.
    if (key.id && alreadyHandled(instance + ':' + key.id)) {
      console.log('[whatsapp/evolution] entrega repetida ignorada', key.id);
      return;
    }

    const VENDEDORES_GROUP = process.env.EVOLUTION_GRUPO_VENDEDORES || '120363418791122078@g.us';
    const isGroup = jid.endsWith('@g.us');
    // Atende SO o grupo de vendedores; qualquer outro grupo e ignorado
    if (isGroup && jid !== VENDEDORES_GROUP) return;

    // Em grupo quem mandou vem em key.participant; no privado e o proprio remoteJid
    const senderJid = isGroup ? (key.participant || '') : jid;
    // WhatsApp "@lid": o remoteJid traz um ID INTERNO, não o telefone. O número real
    // vem em remoteJidAlt / senderPn (Evolution v2). Sem ele, respondemos no próprio
    // JID (sendEvolutionRaw) — senão a resposta ia pra um "telefone" inexistente.
    const altJid = String(key.remoteJidAlt || key.senderPn || data.senderPn || (isGroup ? key.participantAlt : '') || '');
    const isLid = /@lid$/i.test(senderJid);
    const phone = ((isLid && altJid) ? altJid : (senderJid || jid)).replace(/[^0-9]/g, '');
    if (!phone) return;
    const replyJid = (!isGroup && isLid && !altJid) ? jid : null;
    const sendToClient = (msg) => (replyJid ? sendEvolutionRaw(replyJid, msg) : sendCustomMessage(phone, msg));
    const pushName = data.pushName || (isGroup ? 'colega' : 'cliente');

    const m = data.message || {};
    let text = (m.conversation || (m.extendedTextMessage && m.extendedTextMessage.text) || '').trim();

    // CRM: todo contato que escreve no privado entra no CRM da S&T (com ou sem robô).
    const crmReg = !isGroup ? await crm.registerFromEvolution(instance, body).catch(() => null) : null;

    // Número bloqueado pelo dono: a mensagem fica registrada, mas nada responde (agente, robô, funções).
    if (await require('../services/acessoBloqueado').isBlocked(prisma, { phone }).catch(() => false)) return;

    // DONO: "IA OFF" / "IA ON" / "IA STATUS" — funciona com o robô ligado ou desligado.
    // Só confere na Evolution quando a mensagem pediria um poder (dono ou vendedor) — cliente comum segue igual.
    let genuine = null;
    const isGenuine = async () => (genuine == null ? (genuine = await webhookGenuine(body, instance, data)) : genuine);
    const roboCmd = !isGroup && text && isOwnerPhone(phone) ? parseRoboCmd(text) : null;
    if (roboCmd && !(await isGenuine())) return;
    if (roboCmd) {
      if (roboCmd !== 'status') await setRoboSwitch(roboCmd === 'on');
      const on = await isMainRoboOn();
      console.log(`[whatsapp/evolution] dono: robo ${roboCmd} -> ${on ? 'LIGADO' : 'DESLIGADO'}`);
      await sendToClient(on
        ? '🤖 *IA LIGADA* no WhatsApp da Sports & Tennis 🧡\n' + (String(process.env.WA_SO_MENU || '1') !== '0' ? 'Ela responde só com o menu; quem quer comprar recebe o WhatsApp de cada loja.' : 'Ela responde todos os clientes (menu + vendas com o estoque) e passa pro vendedor de turno.') + '\n\nPra desligar: *IA OFF*'
        : '⏸️ *IA DESLIGADA* no WhatsApp da Sports & Tennis.\nNenhuma resposta automática: a equipe atende na mão.\n\nPra ligar de novo: *IA ON*').catch(() => {});
      return;
    }
    // ===== AGENTES DOS VENDEDORES (dono 17/11/2026) — separados da IA de cliente =====
    // Dono: "R12 resposta" responde a pergunta #12 que o agente gerente encaminhou; "AGENTES OFF/ON" liga/desliga.
    if (!isGroup && text && isOwnerPhone(phone) && (agentManager.parseOwnerAnswer(text) || parseAgentesCmd(text)) && !(await isGenuine())) return;
    if (!isGroup && text && isOwnerPhone(phone)) {
      const ans = agentManager.parseOwnerAnswer(text);
      if (ans) {
        const r = await agentManager.ownerAnswer(prisma, ans.id, ans.answer).catch((e) => ({ error: e.message }));
        await sendToClient(r.error ? '⚠️ ' + r.error : '✅ Resposta #' + ans.id + ' enviada pro ' + r.seller + (r.delivered ? '' : ' (não consegui entregar no WhatsApp dele)') + '. Ficou guardada: todos os agentes passam a saber.' + (r.alreadyAnswered ? ' (essa pergunta já tinha resposta; atualizei.)' : '')).catch(() => {});
        return;
      }
      const ag = parseAgentesCmd(text);
      if (ag) {
        if (ag !== 'status') await setAgentesSwitch(ag === 'on');
        const on = await agentesOn();
        const pend = await agentManager.pending(prisma).catch(() => []);
        await sendToClient((on ? '🤖 *AGENTES DOS VENDEDORES LIGADOS*' : '⏸️ *AGENTES DOS VENDEDORES DESLIGADOS*') + '\nPerguntas esperando sua resposta: ' + pend.length + (pend.length ? '\n' + pend.slice(0, 10).map((p) => '#' + p.id + ' ' + String(p.sellerName || '').split(' ')[0] + ': ' + String(p.question).slice(0, 80)).join('\n') : '')).catch(() => {});
        return;
      }
    }
    // TREINO DO ATENDIMENTO (dono 29/12/2026): "OK 12", "NÃO 12 como tem que ser", "TREINO ON/OFF".
    if (!isGroup && text && isOwnerPhone(phone) && await isGenuine() && await treino.tratarDono(text)) return;

    // Vendedor falando com o PRÓPRIO agente (reconhecido pelo telefone do cadastro).
    if (!isGroup && !isOwnerPhone(phone)) {
      const seller = await findSellerByPhone(phone);
      if (seller && await agentesOn() && await isGenuine()) {
        // Reação (❤️), figurinha, edição, mensagem apagada etc. NÃO pedem resposta (dono 18/11/2026:
        // o vendedor reagiu ❤️ e recebeu "me manda por texto"). Só áudio/foto/vídeo/documento.
        const first = String(seller.name || '').split(' ')[0];
        let input = text, heard = '';
        if (!input) {
          // Áudio → transcreve; foto → identifica o produto (dono 18/11/2026: "Faça tudo do 1 ao 8").
          const media = require('../services/waMediaReader');
          try {
            if (m.audioMessage || m.pttMessage) {
              const { base64, mimetype } = await media.downloadMedia(instance, data);
              // Sem API (dono 18/11/2026): Whisper rodando no próprio servidor. API só se o local falhar.
              if (base64) await sendToClient('🎧 Ouvindo seu áudio, ' + first + '…').catch(() => {});
              let r = base64 ? await require('../services/localTranscriber').transcribeBase64(base64) : { ok: false };
              if (!r.ok && base64 && r.reason !== 'curto' && r.reason !== 'vazio') r = await media.transcribeAudio(base64, mimetype).catch((e) => ({ ok: false, reason: e.message }));
              if (!r.ok || !r.text) { console.warn('[agente-vendedor] áudio', r.reason); await sendToClient('Não consegui entender o áudio, ' + first + '. Pode mandar de novo, mais perto do celular, ou escrever? 🙏').catch(() => {}); return; }
              input = '[Audio do vendedor] ' + r.text; heard = '🎙️ _Entendi: "' + r.text.slice(0, 200) + '"_\n\n';
            } else if (m.imageMessage) {
              const cap = String(m.imageMessage.caption || '').trim();
              const { base64, mimetype } = await media.downloadMedia(instance, data);
              const desc = base64 ? await require('../services/sellerPowers').identifyProductPhoto(base64, mimetype, cap).catch(() => null) : null;
              if (!desc) { await sendToClient('Não consegui ler a foto, ' + first + '. Tenta de novo mostrando a etiqueta ou o código de barras. 🙏').catch(() => {}); return; }
              input = '[Foto enviada pelo vendedor] Identificacao: ' + desc + '. Pergunta: ' + (cap || 'tem em estoque? em quais lojas e tamanhos?');
            } else if (isMediaMessage(m)) {
              await sendToClient('Me manda por *texto*, áudio ou foto, ' + first + ', que eu te respondo. 🧡').catch(() => {}); return;
            } else return; // reação, figurinha, edição: silêncio
          } catch (e) {
            console.error('[agente-vendedor] mídia', e.message);
            await sendToClient('Não consegui abrir essa mídia agora, ' + first + '. Me manda por texto? 🙏').catch(() => {}); return;
          }
        }
        try {
          const out = await sellerAgentRoute.runSellerAgentChat({ userId: seller.id, userRole: 'seller', query: {}, body: {}, headers: {} }, input.slice(0, 1500), { channel: 'whatsapp' });
          await sendToClient((heard + String(out.reply || '')).slice(0, 3500) || 'Não consegui responder agora. Tenta de novo em instantes.').catch(() => {});
          // Fotos oficiais pedidas pelo vendedor (foto_do_produto) vão logo depois da resposta.
          const { sendEvolutionImage } = require('../whatsapp');
          for (const f of (replyJid ? [] : (out.media || []).slice(0, 3))) {
            const img = String(f.image || '');
            const payload = img.startsWith('data:') ? img.replace(/^data:[^;]+;base64,/, '') : img;
            await sendEvolutionImage(phone, payload, f.caption || '').catch((e) => console.error('[agente-vendedor] foto', e.message));
          }
        } catch (e) {
          console.error('[agente-vendedor]', e.message);
          await sendToClient('Tive um problema pra responder agora. Tenta de novo em instantes. 🙏').catch(() => {});
        }
        return;
      }
    }

    // TREINO LIGADO: nada vai pro cliente sem o OK do dono. A IA escreve a proposta e manda pro dono.
    if (!isGroup && !isOwnerPhone(phone) && await treino.ligado()) {
      if (!text && !isMediaMessage(m)) return; // reação, figurinha, edição: nada a responder
      if (await findSellerByPhone(phone)) return; // vendedor não entra no treino do atendimento
      treino.receberCliente({ phone, text: text || '[o cliente mandou foto, áudio ou outra mídia]', pushName, replyJid });
      return;
    }

    const roboOn = await isMainRoboOn();

    if (!isGroup && roboOn) {
      const t = normTxt(text);
      const explicit = !!text && isExplicitRequest(t);
      const until = optedOut.get(phone);
      if (until && Date.now() > until) optedOut.delete(phone);
      if (text && OPT_OUT_RE.test(t)) {
        optedOut.set(phone, Date.now() + OPT_OUT_MS);
        const b = aiBuffers.get(phone); if (b) { clearTimeout(b.timer); aiBuffers.delete(phone); }
        console.log('[whatsapp/evolution] cliente pediu atendimento humano -> robo quieto 24h', phone);
        await sendToClient('Combinado! 🧡 Vou deixar com a nossa equipe — alguém da loja te responde por aqui.').catch(() => {});
        return;
      }
      if (!explicit && optedOut.has(phone)) { console.log('[whatsapp/evolution] robo quieto (cliente pediu humano)', phone); return; }
      if (!explicit && await humanTalkingRecently(instance, [jid, altJid])) {
        console.log('[whatsapp/evolution] conversa humana (equipe respondeu nos ultimos 30d) -> robo quieto', phone);
        return;
      }
    }

    // CRM: 1º contato sem nome -> pergunta o nome; a mensagem original é respondida depois.
    if (!isGroup && roboOn && crmReg && crmReg.contact && !isOwnerPhone(phone)) {
      const g = await crm.applyGate({ ...crmReg, text, send: sendToClient }).catch(() => ({ action: 'continue', text }));
      if (g.action === 'stop') return;
      text = (g.text || '').trim();
    }

    if (!text) {
      // Em grupo, ignora midia em silencio (nao poluir). No privado, pede texto.
      if (!isGroup && roboOn && isMediaMessage(m)) {
        await sendToClient('Oi! No momento consigo te atender por *texto*. Pode escrever o que voce procura? 🙂').catch(() => {});
      }
      return;
    }

    // FUNÇÕES PELO WHATSAPP (2ª via do cupom, menu...): o cliente pede, o sistema
    // roda e entrega aqui mesmo. Vem antes da IA e funciona mesmo com a IA desligada.
    if (!isGroup && roboOn && await waFunctions.tryHandle({ phone, text, pushName, replyJid })) return;

    // No grupo, o robô SÓ responde quando for MARCADO (@). Senão fica em silêncio (só escuta).
    // (dono 2026-06-19: a IA respondia conversa interna; agora só fala se chamarem ela com @)
    if (isGroup) {
      const ctx = (m.extendedTextMessage && m.extendedTextMessage.contextInfo) || {};
      const mentioned = Array.isArray(ctx.mentionedJid) ? ctx.mentionedJid : [];
      const BOT_NUM = String(process.env.EVOLUTION_BOT_NUMBER || '558396713153').replace(/\D/g, '');
      const marcado = mentioned.some((j) => String(j).replace(/\D/g, '').includes(BOT_NUM)) || text.includes('@' + BOT_NUM);
      if (!marcado) {
        console.log('[whatsapp/evolution] grupo: nao fui marcado -> so escuta');
        return;
      }
    }

    if (!roboOn) {
      console.log(`[whatsapp/evolution] IA desligada — ignorando msg de ${phone}`);
      return;
    }

    // Pre-filtro barato no grupo: nao gasta IA em mensagem trivial (risada, ok, emoji solto)
    if (isGroup) {
      const limpo = text.toLowerCase().replace(/[^a-z0-9]/gi, '');
      const trivial = limpo.length < 4 || /^(ok|sim|nao|blz|vlw|valeu|obg|kk+|rs+|haha+|aff|opa|eai|salve|bomdia|boatarde|boanoite)$/.test(limpo);
      if (trivial && !text.includes('?')) return;
    }

    // SÓ MENU (dono 29/12/2026: "não quero atender a pessoa por aqui"): no privado, a IA não vende.
    // Mensagem fora do menu recebe o menu de novo (no máximo 1 vez a cada 10 min por cliente).
    // Quem quer comprar vai pro WhatsApp da loja pela opção 1. WA_SO_MENU=0 volta a IA de vendas.
    if (!isGroup && String(process.env.WA_SO_MENU || '1') !== '0') {
      const last = soMenuSent.get(phone) || 0;
      if (Date.now() - last < SO_MENU_INTERVAL_MS) { console.log('[whatsapp/evolution] só menu: menu já enviado há pouco ->', phone); return; }
      soMenuSent.set(phone, Date.now());
      await waFunctions.tryHandle({ phone, text: 'menu', pushName, replyJid });
      return;
    }

    if (!isGroup) {
      // espera a pessoa terminar de escrever e responde tudo junto
      const prev = aiBuffers.get(phone);
      const buf = prev || { texts: [] };
      if (prev) clearTimeout(prev.timer);
      buf.texts.push(text);
      buf.timer = setTimeout(() => {
        aiBuffers.delete(phone);
        runAi({ instance, phone, text: buf.texts.join('\n'), pushName, jid, sendToClient }).catch((e) => console.error('[whatsapp/evolution] IA erro:', e.message));
      }, AI_DEBOUNCE_MS);
      aiBuffers.set(phone, buf);
      return;
    }

    console.log(`[whatsapp/evolution] ${isGroup ? 'GRUPO' : 'priv'} ${phone} (${pushName}): "${text.slice(0, 120)}"`);
    const result = await getAttendantReply({
      phone,
      text,
      pushName,
      isGroup,
      senderName: pushName,
      sessionKey: isGroup ? jid + ':' + phone : phone,
    });

    if (result.silent) {
      console.log('[whatsapp/evolution] IA em silencio (grupo, nao direcionado a ela)');
      return;
    }
    if (result.ok && result.reply) {
      const r = isGroup ? await sendEvolutionRaw(jid, result.reply) : await sendToClient(result.reply);
      console.log(`[whatsapp/evolution] resposta IA -> ${isGroup ? jid : phone}: ${r.ok ? 'OK' : 'FAIL ' + r.error}`);
    } else if (!result.skip) {
      console.warn(`[whatsapp/evolution] sem resposta p/ ${phone}:`, result.error || 'desconhecido');
    }
  } catch (err) {
    console.error('[whatsapp/evolution] erro:', err.message);
  }
});


// AGENTE DO TREINO (tarefa agendada no notebook do dono, de 15 em 15 min). Sem login: guarda no
// cabeçalho x-guard (segredo em C:/Users/dougl/.teniscash/route-guards.env; aqui só o sha256).
const TREINO_AGENTE_SHA256 = 'dc9615a703720dba13fda113f3176b67bdd157ce531c6e6b2365a858902f835f';
function agenteOk(req, res) {
  if (require('../services/secretGuard').matchesSecretHash(req.get('x-guard'), TREINO_AGENTE_SHA256, 'ROUTE_GUARD_TREINO')) return true;
  res.status(403).json({ error: 'forbidden' }); return false;
}
router.get('/treino/agente/fila', async (req, res) => {
  if (!agenteOk(req, res)) return;
  try { res.json({ ligado: await treino.ligado(), ...(await treino.fila()) }); }
  catch (err) { console.error('[treino/agente/fila]', err.message); res.status(500).json({ error: err.message }); }
});
router.get('/treino/agente/produtos', async (req, res) => {
  if (!agenteOk(req, res)) return;
  try { res.json(await require('../services/aiAttendant').buscarProdutosParaAgente(req.query.q)); }
  catch (err) { console.error('[treino/agente/produtos]', err.message); res.status(500).json({ error: err.message }); }
});
router.post('/treino/agente/:id/proposta', async (req, res) => {
  if (!agenteOk(req, res)) return;
  try { const r = await treino.salvarProposta(req.params.id, req.body || {}); res.status(r.ok ? 200 : 409).json(r); }
  catch (err) { console.error('[treino/agente/proposta]', err.message); res.status(500).json({ error: err.message }); }
});

// Treino do atendimento: histórico das propostas e o que o dono ensinou.
router.get('/treino', authMiddleware, adminMiddleware, async (req, res) => {
  try { res.json({ ligado: await treino.ligado(), itens: await treino.listar(req.query.limit), licoes: await treino.licoes() }); }
  catch (err) { console.error('[whatsapp/treino]', err.message); res.status(500).json({ error: err.message }); }
});

// Chave da resposta automática da S&T pelo admin (a mesma do "IA ON/OFF" do dono no WhatsApp).
router.get('/robo', authMiddleware, adminMiddleware, async (_req, res) => {
  res.json({ ligada: await isMainRoboOn(), soMenu: String(process.env.WA_SO_MENU || '1') !== '0' });
});
router.post('/robo', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const on = (req.body || {}).ligada;
    if (typeof on !== 'boolean') return res.status(400).json({ error: 'Informe ligada: true ou false.' });
    await setRoboSwitch(on);
    console.log('[whatsapp/robo] resposta automática', on ? 'LIGADA' : 'DESLIGADA', 'por', req.userId);
    res.json({ ligada: await isMainRoboOn(), soMenu: String(process.env.WA_SO_MENU || '1') !== '0' });
  } catch (err) { console.error('[whatsapp/robo]', err.message); res.status(500).json({ error: err.message }); }
});

router.get('/status', authMiddleware, adminMiddleware, async (_req, res) => {
  const metaConnection = await getMetaWhatsAppConfigSummary();
  const metaConfigured = metaConnection.configured || isMetaWhatsAppConfigured();
  const evolutionConfigured = isEvolutionConfigured();
  const providerSetting = (process.env.WHATSAPP_PROVIDER || 'auto').toLowerCase();
  const provider = providerSetting === 'evolution' && evolutionConfigured
    ? 'evolution'
    : providerSetting === 'meta' && metaConfigured
      ? 'meta'
      : providerSetting === 'auto' && metaConnection.source === 'embedded-signup' && metaConfigured
        ? 'meta'
        : evolutionConfigured
          ? 'evolution'
          : 'meta';

  res.json({
    provider,
    ready: metaConfigured || evolutionConfigured,
    metaConfigured,
    evolutionConfigured,
    metaConnectionSource: metaConnection.source,
    evolutionInstance: process.env.EVOLUTION_INSTANCE || 'teniscash',
    phoneNumberId: metaConnection.phoneNumberId || process.env.META_WHATSAPP_PHONE_NUMBER_ID || process.env.META_WHATSAPP_PHONE_ID || process.env.WHATSAPP_PHONE_NUMBER_ID || null,
    businessId: metaConnection.businessId || process.env.META_WHATSAPP_BUSINESS_ID || process.env.WHATSAPP_BUSINESS_ID || null,
    displayPhoneNumber: metaConnection.displayPhoneNumber || null,
    webhookUrl: '/api/whatsapp/webhook',
  });
});

router.post('/send-test', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const phone = formatPhoneBR(req.body?.phone);
    if (!phone) return res.status(400).json({ error: 'Telefone invalido' });

    const message = req.body?.message || 'Teste TenisCash via WhatsApp.';
    const result = await sendCustomMessage(phone, message);
    if (!result.ok) return res.status(400).json({ error: result.error || 'Falha no envio' });
    return res.json({ success: true, result });
  } catch (err) {
    console.error('[whatsapp/send-test]', err);
    return res.status(500).json({ error: 'Erro ao enviar teste' });
  }
});

// =====================================================================
// EMBEDDED SIGNUP COEXISTENCE
// O SDK da Meta devolve o código OAuth e os IDs da conta/telefone em sinais separados.
// O callback valida o número esperado, troca o código, inscreve o webhook e guarda
// as credenciais cifradas no banco. A versão do fluxo vem da configuração Meta.
// =====================================================================

router.get('/embedded-signup-config', authMiddleware, adminMiddleware, (_req, res) => {
  const appId = process.env.META_APP_ID || '2450210998825590';
  const configId = process.env.META_LOGIN_CONFIG_ID || null;
  const graphVersion = process.env.META_WHATSAPP_API_VERSION || 'v22.0';
  const appSecretReady = !!process.env.META_APP_SECRET;
  res.json({
    appId,
    configId,
    graphVersion,
    callbackPath: '/api/whatsapp/embedded-signup-callback',
    appSecretReady,
    configReady: !!configId,
    ready: !!(appSecretReady && configId),
  });
});

router.post('/embedded-signup-callback', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { code, phone_number_id, waba_id, business_id } = req.body || {};
    if (!code) return res.status(400).json({ error: 'code ausente' });
    let phoneNumberId = String(phone_number_id || '').trim();
    const wabaId = String(waba_id || '').trim();
    const businessId = String(business_id || '').trim();
    if ((phoneNumberId && !/^\d{5,30}$/.test(phoneNumberId)) || !/^\d{5,30}$/.test(wabaId) || (businessId && !/^\d{5,30}$/.test(businessId))) {
      return res.status(400).json({ error: 'A Meta não retornou os IDs da conta e do telefone. Nenhuma conexão foi salva.' });
    }

    const appId = process.env.META_APP_ID || '2450210998825590';
    const appSecret = process.env.META_APP_SECRET;
    const graphVersion = process.env.META_WHATSAPP_API_VERSION || 'v22.0';
    if (!appSecret) {
      return res.status(500).json({ error: 'META_APP_SECRET nao configurado no servidor (admin precisa setar no Railway)' });
    }

    // 1. Troca code por access_token (System User Token)
    const tokenUrl = `https://graph.facebook.com/${graphVersion}/oauth/access_token?client_id=${appId}&client_secret=${appSecret}&code=${encodeURIComponent(code)}`;
    const tokenResp = await fetch(tokenUrl);
    const tokenData = await tokenResp.json();
    if (!tokenResp.ok || tokenData.error || !tokenData.access_token) {
      return res.status(400).json({
        error: 'Falha ao trocar code por token',
        details: tokenData.error?.message || JSON.stringify(tokenData),
      });
    }

    const accessToken = tokenData.access_token;

    // A conclusão de coexistência pode retornar apenas waba_id. Resolve o telefone
    // pela conta autorizada e pelo número esperado, sem escolher o primeiro ativo.
    const expectedPhone = String(process.env.META_WHATSAPP_EXPECTED_PHONE || '558396713153').replace(/\D/g, '');
    const numbersResp = await fetch(`https://graph.facebook.com/${graphVersion}/${wabaId}/phone_numbers?fields=id,display_phone_number&limit=100`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const numbersData = await numbersResp.json().catch(() => ({}));
    const matches = Array.isArray(numbersData.data) ? numbersData.data.filter((phone) =>
      String(phone.display_phone_number || '').replace(/\D/g, '') === expectedPhone &&
      (!phoneNumberId || String(phone.id) === phoneNumberId)
    ) : [];
    if (!numbersResp.ok || numbersData.error || matches.length !== 1 || !/^\d{5,30}$/.test(String(matches[0]?.id || ''))) {
      return res.status(409).json({ error: 'A conta autorizada não confirmou um único telefone da Sports & Tennis esperado. Nenhuma conexão foi salva.' });
    }
    phoneNumberId = String(matches[0].id);

    // Confirma que o token trocado realmente acessa o telefone escolhido no Embedded Signup.
    const phoneResp = await fetch(`https://graph.facebook.com/${graphVersion}/${phoneNumberId}?fields=id,display_phone_number,verified_name`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const phoneData = await phoneResp.json().catch(() => ({}));
    if (!phoneResp.ok || phoneData.error || String(phoneData.id || '') !== phoneNumberId) {
      return res.status(400).json({
        error: 'A Meta não confirmou acesso ao telefone selecionado. Nenhuma conexão foi salva.',
        details: phoneData.error?.message || 'Telefone não acessível pelo token recebido.',
      });
    }
    const selectedPhone = String(phoneData.display_phone_number || '').replace(/\D/g, '');
    if (expectedPhone && selectedPhone !== expectedPhone) {
      return res.status(409).json({
        error: 'O número selecionado na Meta não é o WhatsApp da Sports & Tennis esperado. Nenhuma conexão foi salva.',
      });
    }

    // 2. Subscribe webhook field `messages` na WABA com este token (idempotente)
    let subscribed = false;
    try {
      const subUrl = `https://graph.facebook.com/${graphVersion}/${wabaId}/subscribed_apps`;
      const subResp = await fetch(subUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const subData = await subResp.json().catch(() => ({}));
      subscribed = !!subData.success;
    } catch (err) {
      console.error('[whatsapp/embedded-signup] falha ao inscrever webhook:', err.message);
    }
    if (!subscribed) {
      return res.status(502).json({ error: 'A Meta não concluiu a inscrição do webhook para a conta. Nenhuma conexão foi salva.' });
    }

    // 3. Configura webhook URL no phone_number (importante pra Coexistence)
    let webhookSet = false;
    if (phoneNumberId) {
      try {
        const cbUrl = process.env.META_WHATSAPP_WEBHOOK_URL || 'https://teniscash.com.br/api/whatsapp/webhook';
        const verifyToken = process.env.META_WHATSAPP_VERIFY_TOKEN || DEFAULT_VERIFY_TOKEN;
        const webhookResp = await fetch(`https://graph.facebook.com/${graphVersion}/${phoneNumberId}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            webhook_configuration: { override_callback_uri: cbUrl, verify_token: verifyToken },
          }),
        });
        const webhookData = await webhookResp.json().catch(() => ({}));
        webhookSet = !!webhookData.success;
      } catch (err) {
        console.error('[whatsapp/embedded-signup] erro webhook config:', err.message);
      }
    }

    const credentials = {
      accessToken,
      phoneNumberId,
      wabaId,
      businessId: businessId || null,
      displayPhoneNumber: phoneData.display_phone_number || null,
      verifiedName: phoneData.verified_name || null,
      connectedAt: new Date().toISOString(),
    };
    await saveMetaWhatsAppCredentials(credentials);
    setMetaWhatsAppCredentials(credentials);
    console.log(`[whatsapp/embedded-signup] conexão salva | waba=${wabaId} | phone=${phoneNumberId} | webhook=${webhookSet}`);

    // 4. Nunca devolve o token Meta ao navegador; ele fica cifrado no banco.
    return res.json({
      success: true,
      connected: true,
      tokenStored: true,
      wabaId,
      phoneNumberId,
      businessId: businessId || null,
      displayPhoneNumber: credentials.displayPhoneNumber,
      subscribed,
      webhookSet,
      warning: webhookSet ? null : 'O telefone foi conectado, mas a configuração específica do webhook não foi confirmada.',
    });
  } catch (err) {
    console.error('[whatsapp/embedded-signup-callback]', err.message || 'falha');
    return res.status(500).json({ error: 'Falha ao finalizar a conexão com o WhatsApp. Nenhum token foi mostrado no navegador.' });
  }
});

module.exports = router;
