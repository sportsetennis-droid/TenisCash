// =====================================================================
// Calendário de eventos da cidade (João Pessoa e Campina Grande).
// ---------------------------------------------------------------------
// Uma fonte só para dois lugares:
//   - página pública do Club: /calendario (+ /calendario.ics)
//   - calendário dos vendedores: feed .ics pessoal e a tela "Escala e folgas"
// O vendedor vê os eventos da região da loja dele (João Pessoa ou Campina).
//
// Tabela "CityEvent" criada aqui no boot (o deploy não roda migração).
// A carga inicial vem de src/data/eventosCidade.json: só INSERE evento que
// ainda não existe (pela "key"); nunca sobrescreve o que foi editado depois.
// Campo que a fonte não traz fica NULL e a tela mostra "a confirmar".
// Fuso: America/Fortaleza. "date" é texto AAAA-MM-DD (dia de parede).
// =====================================================================

const crypto = require('crypto');
const ical = require('ical-generator');
const { paraParede } = require('./icsTz');

const TZ = 'America/Fortaleza';
const TZ_OFFSET_HOURS = 3;
const REGIONS = { JP: 'João Pessoa e região', CG: 'Campina Grande' };
const CATEGORIES = {
  corrida: 'Corrida',
  'beach-tennis': 'Beach tennis',
  futebol: 'Futebol',
  ciclismo: 'Ciclismo',
  triatlo: 'Triatlo',
  show: 'Show',
  outro: 'Evento',
};
const YMD = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

const VTIMEZONE = [
  'BEGIN:VTIMEZONE', 'TZID:America/Fortaleza', 'X-LIC-LOCATION:America/Fortaleza',
  'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:-0300', 'TZOFFSETTO:-0300', 'TZNAME:-03',
  'END:STANDARD', 'END:VTIMEZONE',
].join('\r\n');

function todayYmd(now = new Date()) { return now.toLocaleDateString('en-CA', { timeZone: TZ }); }
function addDays(ymd, n) { return new Date(new Date(ymd + 'T12:00:00Z').getTime() + n * 86400000).toISOString().slice(0, 10); }
function localToUtc(ymd, hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  const [y, mo, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, d, h + TZ_OFFSET_HOURS, m));
}

function clean(v, max) {
  if (v === undefined || v === null) return null;
  const s = String(v).replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, max) : null;
}

// Valida e normaliza um evento. Devolve { data } ou { error }.
function normalize(body) {
  const b = body || {};
  const date = clean(b.date, 10);
  if (!date || !YMD.test(date)) return { error: 'Informe o dia do evento (AAAA-MM-DD).' };
  const endDate = clean(b.endDate, 10);
  if (endDate && (!YMD.test(endDate) || endDate < date)) return { error: 'Data final inválida.' };
  const title = clean(b.title, 160);
  if (!title) return { error: 'Informe o nome do evento.' };
  const startTime = clean(b.startTime, 5);
  if (startTime && !HHMM.test(startTime)) return { error: 'Horário inválido (HH:MM).' };
  const region = clean(b.region, 4) || 'JP';
  if (!REGIONS[region]) return { error: 'Região inválida (JP ou CG).' };
  const category = clean(b.category, 30) || 'outro';
  if (!CATEGORIES[category]) return { error: 'Tipo de evento inválido.' };
  const sourceUrl = clean(b.sourceUrl, 500);
  if (sourceUrl && !/^https?:\/\//i.test(sourceUrl)) return { error: 'O link da fonte precisa começar com http.' };
  return {
    data: {
      date, endDate: endDate && endDate !== date ? endDate : null, title, category, region,
      city: clean(b.city, 80), place: clean(b.place, 160), startTime,
      distances: clean(b.distances, 80), sourceUrl, note: clean(b.note, 400),
    },
  };
}

let schemaReady = null;
function ensureSchema(prisma) {
  if (!schemaReady) {
    schemaReady = (async () => {
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "CityEvent" (
        "id" TEXT PRIMARY KEY,
        "key" TEXT UNIQUE,
        "date" TEXT NOT NULL,
        "endDate" TEXT,
        "title" TEXT NOT NULL,
        "category" TEXT NOT NULL DEFAULT 'outro',
        "region" TEXT NOT NULL DEFAULT 'JP',
        "city" TEXT,
        "place" TEXT,
        "startTime" TEXT,
        "distances" TEXT,
        "sourceUrl" TEXT,
        "note" TEXT,
        "active" BOOLEAN NOT NULL DEFAULT TRUE,
        "createdById" TEXT,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT NOW(),
        "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT NOW()
      )`);
      await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "CityEvent_date_idx" ON "CityEvent" ("date")');
    })().catch((e) => { schemaReady = null; throw e; });
  }
  return schemaReady;
}

// Carga inicial: insere só o que ainda não existe. Evento apagado/editado não volta.
async function seed(prisma, file = require('../data/eventosCidade.json')) {
  await ensureSchema(prisma);
  let inserted = 0;
  for (const raw of file.eventos || []) {
    const n = normalize(raw);
    if (n.error || !raw.key) continue;
    const d = n.data;
    inserted += await prisma.$executeRaw`INSERT INTO "CityEvent"
      ("id","key","date","endDate","title","category","region","city","place","startTime","distances","sourceUrl","note")
      VALUES (${crypto.randomUUID()}, ${String(raw.key)}, ${d.date}, ${d.endDate}, ${d.title}, ${d.category}, ${d.region},
              ${d.city}, ${d.place}, ${d.startTime}, ${d.distances}, ${d.sourceUrl}, ${d.note})
      ON CONFLICT ("key") DO NOTHING`;
  }
  return { inserted };
}

const COLS = ['id', 'date', 'endDate', 'title', 'category', 'region', 'city', 'place', 'startTime', 'distances', 'sourceUrl', 'note'];
function publicRow(r) {
  const o = {};
  for (const c of COLS) o[c] = r[c] === undefined ? null : r[c];
  o.categoryLabel = CATEGORIES[o.category] || CATEGORIES.outro;
  return o;
}

// Eventos ativos que ainda não terminaram (ou do período pedido).
async function list(prisma, { fromYmd = todayYmd(), toYmd = null, region = null } = {}) {
  await ensureSchema(prisma);
  const reg = region && REGIONS[region] ? region : null;
  const rows = await prisma.$queryRaw`SELECT * FROM "CityEvent"
    WHERE "active" = TRUE
      AND COALESCE("endDate","date") >= ${fromYmd}
      AND (${toYmd}::text IS NULL OR "date" <= ${toYmd})
      AND (${reg}::text IS NULL OR "region" = ${reg})
    ORDER BY "date" ASC, COALESCE("startTime",'99:99') ASC, "title" ASC
    LIMIT 500`;
  return rows.map(publicRow);
}

async function create(prisma, body, actorId) {
  await ensureSchema(prisma);
  const n = normalize(body);
  if (n.error) return n;
  const d = n.data;
  const id = crypto.randomUUID();
  await prisma.$executeRaw`INSERT INTO "CityEvent"
    ("id","date","endDate","title","category","region","city","place","startTime","distances","sourceUrl","note","createdById")
    VALUES (${id}, ${d.date}, ${d.endDate}, ${d.title}, ${d.category}, ${d.region}, ${d.city}, ${d.place}, ${d.startTime},
            ${d.distances}, ${d.sourceUrl}, ${d.note}, ${actorId || null})`;
  return { event: publicRow({ id, ...d }) };
}

async function update(prisma, id, body) {
  await ensureSchema(prisma);
  const n = normalize(body);
  if (n.error) return n;
  const d = n.data;
  const changed = await prisma.$executeRaw`UPDATE "CityEvent" SET
    "date"=${d.date}, "endDate"=${d.endDate}, "title"=${d.title}, "category"=${d.category}, "region"=${d.region},
    "city"=${d.city}, "place"=${d.place}, "startTime"=${d.startTime}, "distances"=${d.distances},
    "sourceUrl"=${d.sourceUrl}, "note"=${d.note}, "updatedAt"=NOW()
    WHERE "id"=${String(id)} AND "active"=TRUE`;
  if (!changed) return { error: 'Evento não encontrado.', status: 404 };
  return { event: publicRow({ id: String(id), ...d }) };
}

// Tirar do calendário = desativar (a "key" fica, então a carga inicial não recria).
async function remove(prisma, id) {
  await ensureSchema(prisma);
  const changed = await prisma.$executeRaw`UPDATE "CityEvent" SET "active"=FALSE, "updatedAt"=NOW() WHERE "id"=${String(id)} AND "active"=TRUE`;
  return changed > 0;
}

// Região do vendedor pela loja: Campina Grande (Rainha da Borborema) ou João Pessoa.
function regionOfStore(store) {
  const text = `${(store && store.city) || ''} ${(store && store.name) || ''}`.toLowerCase();
  return /campina|borborema/.test(text) ? 'CG' : 'JP';
}

function describe(e) {
  const where = [e.place, e.city].filter(Boolean).join(' · ');
  return [
    e.categoryLabel,
    e.distances ? `Distâncias: ${e.distances}` : null,
    e.startTime ? null : 'Horário a confirmar',
    where ? null : 'Local a confirmar',
    e.note,
    e.sourceUrl ? `Fonte: ${e.sourceUrl}` : null,
  ].filter(Boolean).join('\n');
}

// Formato comum de evento de calendário (o feed do vendedor usa o mesmo).
function toCalendarEvent(e) {
  const last = e.endDate || e.date;
  const timed = !!e.startTime && !e.endDate;
  const start = timed ? localToUtc(e.date, e.startTime) : new Date(e.date + 'T12:00:00Z');
  return {
    id: `cidade-${e.id}`, kind: 'evento-cidade', allDay: !timed,
    start,
    // A fonte não traz hora de término: bloco de 2 horas só para aparecer na agenda.
    end: timed ? new Date(start.getTime() + 2 * 3600000) : new Date(addDays(last, 1) + 'T12:00:00Z'),
    summary: `${e.categoryLabel} · ${e.title}`,
    location: [e.place, e.city].filter(Boolean).join(', ') || null,
    description: describe(e),
  };
}

function utcStamp(date) { return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z'); }

function buildIcs(events, { now = new Date(), host = 'clubsportsetennis.com.br', region = null } = {}) {
  const make = ical.default || ical;
  const cal = make({
    name: `Eventos · ${region && REGIONS[region] ? REGIONS[region] : 'João Pessoa e Campina Grande'}`,
    prodId: { company: 'Sports & Tennis', product: 'Club Calendario', language: 'PT' },
    ttl: 6 * 60 * 60,
  });
  cal.timezone({ name: TZ, generator: () => VTIMEZONE });
  for (const ev of events.map(toCalendarEvent)) {
    cal.createEvent({
      id: `${ev.id}@${host}`,
      start: ev.allDay ? ev.start : paraParede(ev.start),
      end: ev.allDay ? ev.end : paraParede(ev.end),
      allDay: ev.allDay,
      timezone: ev.allDay ? undefined : TZ,
      stamp: now,
      summary: ev.summary,
      location: ev.location || undefined,
      description: ev.description || undefined,
    });
  }
  const out = cal.toString().replace(/^DTSTAMP:.*$/gm, 'DTSTAMP:' + utcStamp(now));
  return out.endsWith('\r\n') ? out : out + '\r\n';
}

module.exports = {
  REGIONS, CATEGORIES, todayYmd, addDays, normalize, ensureSchema, seed, list, create, update, remove,
  regionOfStore, toCalendarEvent, buildIcs,
};
