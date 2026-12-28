'use strict';
// Resultado DIGITAL: a cada 3 h guarda uma foto dos números de cada post/story das contas da Sports & Tennis.
// Só acrescenta linha (SiMetrica é imutável): dá para ver como cada post cresceu em 3 h, 24 h, 48 h, 7 dias.
const B = require('./banco');

const IDADE_MAX_DIAS = 8; // depois disso o número quase não muda
const num = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Math.trunc(Number(v)));
const tipoDe = (m) => (m.media_product_type === 'STORY' ? 'STORY' : m.media_product_type === 'REELS' ? 'REEL' : m.media_type === 'CAROUSEL_ALBUM' ? 'CARROSSEL' : 'FOTO');

function ig() { return require('../../routes/igPublish'); } // carregado na hora: evita ciclo no boot

async function pecasDosPosts(db) {
  const rows = await db.$queryRawUnsafe(`SELECT "pecaId", "dados"->>'mediaId' m FROM "CriacaoRegistro"
    WHERE "tipo" = 'publicacao' AND "pecaId" IS NOT NULL AND "dados"->>'mediaId' IS NOT NULL AND "quando" > NOW() - INTERVAL '40 days'`).catch(() => []);
  return new Map(rows.map((r) => [String(r.m), r.pecaId]));
}

async function coletar(db, { agora = new Date(), graph = null } = {}) {
  await B.ensureSchema(db);
  const g = graph || ig();
  const pecas = await pecasDosPosts(db);
  const resumo = { quando: agora.toISOString(), contas: {}, linhas: 0, erros: [] };
  for (const c of B.CONTAS) {
    let acc;
    try { acc = await g.resolveAccount(c.conta); } catch (e) { resumo.erros.push(`${c.conta}: ${e.message.slice(0, 160)}`); continue; }
    let midias = [];
    try {
      const feed = await g.graphGet(`${acc.id}/media`, { fields: 'id,caption,media_type,media_product_type,timestamp,permalink,like_count,comments_count', limit: '25' });
      midias = (feed.data || []).filter((m) => agora - new Date(m.timestamp) < IDADE_MAX_DIAS * 86400000);
    } catch (e) { resumo.erros.push(`${c.conta} feed: ${e.message.slice(0, 160)}`); }
    try {
      const st = await g.graphGet(`${acc.id}/stories`, { fields: 'id,media_type,media_product_type,timestamp,permalink' });
      midias.push(...(st.data || []).map((m) => ({ ...m, media_product_type: 'STORY' })));
    } catch { /* sem story no ar */ }
    let n = 0;
    for (const m of midias) {
      let ins = {};
      try { ins = await g.mediaInsights(m); } catch { ins = {}; }
      const postado = m.timestamp ? new Date(m.timestamp) : null;
      await db.$executeRawUnsafe(`INSERT INTO "SiMetrica" ("mediaId", "conta", "tipo", "postadoEm", "coletadoEm", "horas", "alcance", "views", "curtidas", "comentarios",
        "salvos", "compartilhamentos", "interacoes", "respostas", "pecaId", "link", "legenda", "bruto")
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb)`,
      String(m.id), c.conta, tipoDe(m), postado, agora, postado ? Math.round((agora - postado) / 36000) / 100 : null,
      num(ins.reach), num(ins.views), num(ins.likes ?? m.like_count), num(ins.comments ?? m.comments_count), num(ins.saved),
      num(ins.shares), num(ins.total_interactions), num(ins.replies), pecas.get(String(m.id)) || null, m.permalink || null,
      String(m.caption || '').replace(/\s+/g, ' ').slice(0, 300) || null, JSON.stringify(ins));
      n += 1;
    }
    resumo.contas[c.conta] = n; resumo.linhas += n;
  }
  return resumo;
}

// Última foto de cada post (o número mais maduro), com filtro de período.
async function ultimas(db, { desde, ate = new Date(), conta = null } = {}) {
  await B.ensureSchema(db);
  return db.$queryRawUnsafe(`SELECT DISTINCT ON ("mediaId") * FROM "SiMetrica"
    WHERE "postadoEm" >= $1 AND "postadoEm" < $2 AND ($3::text IS NULL OR "conta" = $3)
    ORDER BY "mediaId", "coletadoEm" DESC`, desde, ate, conta);
}

// A foto mais próxima de 24 h / 48 h / 7 dias de cada post: compara posts na mesma idade.
async function marcos(db, mediaIds) {
  if (!mediaIds.length) return new Map();
  const rows = await db.$queryRawUnsafe(`SELECT x.* FROM unnest(ARRAY[24, 48, 168]::numeric[]) h(alvo)
    CROSS JOIN LATERAL (SELECT DISTINCT ON ("mediaId") "mediaId", h.alvo, "horas", "alcance", "views", "curtidas", "comentarios", "salvos", "compartilhamentos", "interacoes"
      FROM "SiMetrica" WHERE "mediaId" = ANY($1::text[]) AND "horas" BETWEEN h.alvo * 0.75 AND h.alvo * 1.5
      ORDER BY "mediaId", abs("horas" - h.alvo)) x`, mediaIds);
  const out = new Map();
  for (const r of rows) { if (!out.has(r.mediaId)) out.set(r.mediaId, {}); out.get(r.mediaId)[`h${Number(r.alvo)}`] = r; }
  return out;
}

module.exports = { coletar, ultimas, marcos, tipoDe };
