// Contador de pessoas na porta das lojas.
//
// Lê os quadros do vídeo ao vivo que as máquinas das lojas já mandam para o
// servidor (HLS em /data/camera-live), roda um detector de pessoas LOCAL
// (YOLOX-Nano, Apache-2.0, ONNX, CPU) e conta quem cruza a linha da porta.
// Custo por imagem: zero (nada sai do servidor).
//
// Privacidade: não há reconhecimento facial nem identificação. O detector só
// devolve caixas "pessoa"; o rastreio é por posição entre quadros vizinhos.
// Os quadros ficam numa pasta temporária e são apagados logo depois; o banco
// guarda só números por hora (entradas e saídas).
//
// Liga com PEOPLE_COUNTER_DOORS='LOJA05:loja05_camera1,LOJA02:loja02_camera1'.
// Vazio = desligado.

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const { prisma } = require('../middleware');
const { runFfmpeg, safeResourceName } = require('./cameraSecurityAI');

// Modelo oficial do YOLOX (Megvii, Apache-2.0), release 0.1.1rc0. Hash fixo:
// arquivo diferente não carrega.
const MODEL_URL = process.env.PEOPLE_COUNTER_MODEL_URL
  || 'https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_nano.onnx';
const MODEL_SHA256 = (process.env.PEOPLE_COUNTER_MODEL_SHA256
  || 'c789161ed43c8269fcd4e67c67eeeb4e80c622da2eb296a20bc6007bd18a0b7d').toLowerCase();
const INPUT_SIZE = 416;
const STRIDES = [8, 16, 32];
const PERSON_SCORE = Math.max(0.1, Math.min(0.9, Number(process.env.PEOPLE_COUNTER_SCORE || 0.35)));
const NMS_IOU = 0.45;
const FPS = Math.max(1, Math.min(5, Number(process.env.PEOPLE_COUNTER_FPS || 3)));
const POLL_MS = Math.max(2000, Number(process.env.PEOPLE_COUNTER_POLL_MS || 4000));
const FRESH_MS = 60000;
const TZ_OFFSET_MS = 3 * 3600000; // America/Fortaleza = UTC-3 fixo

const DATA_DIR = process.env.PEOPLE_COUNTER_DIR || (process.platform === 'win32'
  ? path.join(process.cwd(), 'data', 'people-counter')
  : '/data/people-counter');
const LIVE_DIR = process.env.CAMERA_LIVE_DIR || (process.platform === 'win32'
  ? path.join(process.cwd(), 'data', 'camera-live')
  : '/data/camera-live');

const DEFAULT_LINE = Object.freeze({ x1: 0.05, y1: 0.5, x2: 0.95, y2: 0.5, inSide: 1 });

// ---------------------------------------------------------------- config

function parseDoors(raw = process.env.PEOPLE_COUNTER_DOORS || '') {
  const doors = [];
  for (const part of String(raw).split(',')) {
    const m = /^\s*(LOJA\d{2})\s*:\s*(loja\d{2}_camera\d+)\s*$/i.exec(part);
    if (m) doors.push({ store: m[1].toUpperCase(), camera: m[2].toLowerCase() });
  }
  return doors;
}

function isDoor(store, camera) {
  return parseDoors().some((d) => d.store === store && d.camera === camera);
}

// ---------------------------------------------------------------- schema

let schemaReady = null;
function ensureSchema(db = prisma) {
  if (!schemaReady) {
    schemaReady = (async () => {
      await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PeopleCounterLine" (
        "store" TEXT NOT NULL,
        "camera" TEXT NOT NULL,
        "x1" DOUBLE PRECISION NOT NULL,
        "y1" DOUBLE PRECISION NOT NULL,
        "x2" DOUBLE PRECISION NOT NULL,
        "y2" DOUBLE PRECISION NOT NULL,
        "inSide" INTEGER NOT NULL DEFAULT 1,
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY ("store", "camera"))`);
      await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PeopleCountHourly" (
        "store" TEXT NOT NULL,
        "camera" TEXT NOT NULL,
        "hourStart" TIMESTAMPTZ NOT NULL,
        "entries" INTEGER NOT NULL DEFAULT 0,
        "exits" INTEGER NOT NULL DEFAULT 0,
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY ("store", "camera", "hourStart"))`);
      await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "PeopleCountHourly_hourStart_idx" ON "PeopleCountHourly" ("hourStart")`);
    })().catch((err) => { schemaReady = null; throw err; });
  }
  return schemaReady;
}

// ---------------------------------------------------------------- linha

function validLine(line) {
  if (!line) return null;
  const n = (v) => Number(v);
  const out = { x1: n(line.x1), y1: n(line.y1), x2: n(line.x2), y2: n(line.y2), inSide: Number(line.inSide) < 0 ? -1 : 1 };
  for (const k of ['x1', 'y1', 'x2', 'y2']) {
    if (!Number.isFinite(out[k]) || out[k] < 0 || out[k] > 1) return null;
  }
  if (Math.hypot(out.x2 - out.x1, out.y2 - out.y1) < 0.05) return null;
  return out;
}

async function getLine(store, camera) {
  await ensureSchema();
  const rows = await prisma.$queryRawUnsafe(
    'SELECT "x1","y1","x2","y2","inSide","updatedAt" FROM "PeopleCounterLine" WHERE "store"=$1 AND "camera"=$2',
    store, camera,
  );
  if (!rows.length) return { ...DEFAULT_LINE, configured: false };
  const r = rows[0];
  return { x1: r.x1, y1: r.y1, x2: r.x2, y2: r.y2, inSide: r.inSide, configured: true, updatedAt: r.updatedAt };
}

async function setLine(store, camera, line) {
  const v = validLine(line);
  if (!v) { const e = new Error('linha inválida (pontos de 0 a 1, linha com tamanho mínimo)'); e.statusCode = 400; throw e; }
  await ensureSchema();
  await prisma.$executeRawUnsafe(
    `INSERT INTO "PeopleCounterLine" ("store","camera","x1","y1","x2","y2","inSide","updatedAt")
     VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())
     ON CONFLICT ("store","camera") DO UPDATE SET "x1"=EXCLUDED."x1","y1"=EXCLUDED."y1","x2"=EXCLUDED."x2",
       "y2"=EXCLUDED."y2","inSide"=EXCLUDED."inSide","updatedAt"=NOW()`,
    store, camera, v.x1, v.y1, v.x2, v.y2, v.inSide,
  );
  const st = cameraState.get(`${store}:${camera}`);
  if (st) { st.line = { ...v, configured: true }; st.tracker = new CentroidTracker(); }
  return { ...v, configured: true };
}

// Distância com sinal do ponto à linha (em unidades normalizadas da imagem)
// e posição t da projeção ao longo do segmento (0 = ponto 1, 1 = ponto 2).
function lineSide(px, py, line) {
  const dx = line.x2 - line.x1;
  const dy = line.y2 - line.y1;
  const len = Math.hypot(dx, dy) || 1;
  const cross = (dx * (py - line.y1) - dy * (px - line.x1)) / len;
  const t = ((px - line.x1) * dx + (py - line.y1) * dy) / (len * len);
  return { d: cross, t };
}

// ---------------------------------------------------------------- rastreio

// Rastreio simples por centroide: liga cada detecção à trilha mais próxima do
// quadro anterior. Conta quando a trilha passa de um lado da linha para o
// outro, dentro do segmento da linha e com folga (histerese) para não contar
// tremida em cima da linha.
class CentroidTracker {
  constructor({ maxDistance = 0.18, maxMissed = 6, margin = 0.025, segmentSlack = 0.1 } = {}) {
    this.maxDistance = maxDistance;
    this.maxMissed = maxMissed;
    this.margin = margin;
    this.segmentSlack = segmentSlack;
    this.tracks = [];
    this.nextId = 1;
  }

  // detections: [{x1,y1,x2,y2,score}] normalizados 0..1. Usa o ponto do pé
  // (centro de baixo da caixa), que fica no chão, junto da linha da porta.
  update(detections, line) {
    const points = detections.map((d) => ({ x: (d.x1 + d.x2) / 2, y: d.y2 }));
    const pairs = [];
    for (let ti = 0; ti < this.tracks.length; ti++) {
      for (let di = 0; di < points.length; di++) {
        const t = this.tracks[ti];
        const dist = Math.hypot(t.x - points[di].x, t.y - points[di].y);
        if (dist <= this.maxDistance * (1 + Math.min(t.missed, 3) * 0.5)) pairs.push({ ti, di, dist });
      }
    }
    pairs.sort((a, b) => a.dist - b.dist);
    const usedT = new Set();
    const usedD = new Set();
    const events = [];
    for (const p of pairs) {
      if (usedT.has(p.ti) || usedD.has(p.di)) continue;
      usedT.add(p.ti); usedD.add(p.di);
      const t = this.tracks[p.ti];
      t.x = points[p.di].x; t.y = points[p.di].y; t.missed = 0;
      const ev = this._checkCross(t, line);
      if (ev) events.push(ev);
    }
    for (let ti = 0; ti < this.tracks.length; ti++) if (!usedT.has(ti)) this.tracks[ti].missed++;
    this.tracks = this.tracks.filter((t) => t.missed <= this.maxMissed);
    for (let di = 0; di < points.length; di++) {
      if (usedD.has(di)) continue;
      const t = { id: this.nextId++, x: points[di].x, y: points[di].y, missed: 0, side: 0 };
      this._checkCross(t, line);
      this.tracks.push(t);
    }
    return events;
  }

  _checkCross(track, line) {
    const { d, t } = lineSide(track.x, track.y, line);
    if (Math.abs(d) < this.margin) return null; // em cima da linha: espera
    const side = d > 0 ? 1 : -1;
    const prev = track.side;
    track.side = side;
    if (!prev || prev === side) return null;
    if (t < -this.segmentSlack || t > 1 + this.segmentSlack) return null; // cruzou fora da porta
    return { trackId: track.id, type: side === line.inSide ? 'in' : 'out' };
  }
}

// ---------------------------------------------------------------- detector

let sessionPromise = null;
let ortModule = null;

function modelPath() { return path.join(DATA_DIR, 'yolox_nano.onnx'); }

async function sha256File(file) {
  const hash = crypto.createHash('sha256');
  await new Promise((resolve, reject) => {
    fs.createReadStream(file).on('data', (c) => hash.update(c)).on('end', resolve).on('error', reject);
  });
  return hash.digest('hex');
}

async function ensureModel() {
  const file = modelPath();
  try {
    if (await sha256File(file) === MODEL_SHA256) return file;
  } catch (_) {}
  await fs.promises.mkdir(DATA_DIR, { recursive: true });
  const res = await fetch(MODEL_URL, { redirect: 'follow' });
  if (!res.ok) throw new Error(`MODEL_DOWNLOAD_${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > 50 * 1024 * 1024) throw new Error('MODEL_TOO_LARGE');
  const got = crypto.createHash('sha256').update(buf).digest('hex');
  if (got !== MODEL_SHA256) throw new Error('MODEL_SHA256_MISMATCH');
  const tmp = `${file}.${process.pid}.part`;
  await fs.promises.writeFile(tmp, buf);
  await fs.promises.rename(tmp, file);
  return file;
}

function loadSession() {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      ortModule = require('onnxruntime-node');
      const file = await ensureModel();
      return ortModule.InferenceSession.create(file, {
        executionProviders: ['cpu'],
        intraOpNumThreads: Math.max(1, Math.min(2, Number(process.env.PEOPLE_COUNTER_THREADS || 1))),
      });
    })().catch((err) => { sessionPromise = null; throw err; });
  }
  return sessionPromise;
}

// Imagem → tensor BGR 1x3x416x416 sem normalização (formato do YOLOX >= 0.1.1),
// redimensionada mantendo proporção no canto superior esquerdo, fundo 114.
async function preprocess(input) {
  const meta = await sharp(input).metadata();
  const w = meta.width; const h = meta.height;
  if (!w || !h) throw new Error('IMAGE_INVALID');
  const ratio = Math.min(INPUT_SIZE / w, INPUT_SIZE / h);
  const rw = Math.max(1, Math.round(w * ratio));
  const rh = Math.max(1, Math.round(h * ratio));
  const { data } = await sharp(input)
    .removeAlpha()
    .resize(rw, rh, { fit: 'fill' })
    .extend({ top: 0, left: 0, right: INPUT_SIZE - rw, bottom: INPUT_SIZE - rh, background: { r: 114, g: 114, b: 114 } })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const plane = INPUT_SIZE * INPUT_SIZE;
  const out = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    out[i] = data[i * 3 + 2]; // B
    out[plane + i] = data[i * 3 + 1]; // G
    out[2 * plane + i] = data[i * 3]; // R
  }
  return { tensorData: out, ratio, width: w, height: h };
}

function iou(a, b) {
  const ix = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1));
  const iy = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
  const inter = ix * iy;
  const union = (a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - inter;
  return union > 0 ? inter / union : 0;
}

// Saída do YOLOX: [1, 3549, 85] = (dx, dy, log w, log h, obj, 80 classes).
// Só a classe 0 (pessoa) interessa.
function decodePersons(output, dims, { ratio, width, height }, scoreMin = PERSON_SCORE) {
  const stride = dims[2];
  const boxes = [];
  let row = 0;
  for (const s of STRIDES) {
    const g = INPUT_SIZE / s;
    for (let gy = 0; gy < g; gy++) {
      for (let gx = 0; gx < g; gx++, row++) {
        const o = row * stride;
        const score = output[o + 4] * output[o + 5];
        if (score < scoreMin) continue;
        const cx = (output[o] + gx) * s;
        const cy = (output[o + 1] + gy) * s;
        const bw = Math.exp(output[o + 2]) * s;
        const bh = Math.exp(output[o + 3]) * s;
        const clamp = (v) => Math.max(0, Math.min(1, v));
        boxes.push({
          x1: clamp((cx - bw / 2) / ratio / width),
          y1: clamp((cy - bh / 2) / ratio / height),
          x2: clamp((cx + bw / 2) / ratio / width),
          y2: clamp((cy + bh / 2) / ratio / height),
          score,
        });
      }
    }
  }
  boxes.sort((a, b) => b.score - a.score);
  const keep = [];
  for (const b of boxes) if (keep.every((k) => iou(k, b) < NMS_IOU)) keep.push(b);
  return keep;
}

async function detectPeople(input, opts = {}) {
  const session = await loadSession();
  const pre = await preprocess(input);
  const tensor = new ortModule.Tensor('float32', pre.tensorData, [1, 3, INPUT_SIZE, INPUT_SIZE]);
  const result = await session.run({ [session.inputNames[0]]: tensor });
  const out = result[session.outputNames[0]];
  return decodePersons(out.data, out.dims, pre, opts.scoreMin);
}

// ---------------------------------------------------------------- vídeo

function parsePlaylist(text) {
  let init = null;
  const segments = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('#EXT-X-MAP:')) {
      init = safeResourceName(/URI="([^"]+)"/.exec(line)?.[1]);
    } else if (line && !line.startsWith('#')) {
      const name = safeResourceName(line);
      if (name) segments.push(name);
    }
  }
  return { init, segments };
}

// Junta só os segmentos ainda não lidos e tira quadros a FPS por segundo.
async function framesFromSegments(dir, init, segments, fps = FPS) {
  const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'people-counter-'));
  try {
    const lines = ['#EXTM3U', '#EXT-X-VERSION:7', '#EXT-X-TARGETDURATION:10', '#EXT-X-MEDIA-SEQUENCE:0'];
    if (init) {
      await fs.promises.copyFile(path.join(dir, init), path.join(tempDir, init));
      lines.push(`#EXT-X-MAP:URI="${init}"`);
    }
    for (const seg of segments) {
      await fs.promises.copyFile(path.join(dir, seg), path.join(tempDir, seg));
      lines.push('#EXTINF:4.0,', seg);
    }
    lines.push('#EXT-X-ENDLIST');
    const playlist = path.join(tempDir, 'index.m3u8');
    await fs.promises.writeFile(playlist, `${lines.join('\n')}\n`);
    const ok = await runFfmpeg([
      '-hide_banner', '-loglevel', 'error',
      '-protocol_whitelist', 'file,crypto,data', '-allowed_extensions', 'ALL',
      '-i', playlist,
      '-vf', `fps=${fps},scale=640:-2`,
      '-q:v', '5', '-y', path.join(tempDir, 'f-%05d.jpg'),
    ], 30000);
    if (!ok) throw new Error('FRAME_EXTRACTION_FAILED');
    const frames = (await fs.promises.readdir(tempDir))
      .filter((n) => /^f-\d+\.jpg$/.test(n)).sort().map((n) => path.join(tempDir, n));
    return { tempDir, frames };
  } catch (err) {
    await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

// ---------------------------------------------------------------- contagem

function hourStartUtc(date = new Date()) {
  const local = date.getTime() - TZ_OFFSET_MS;
  return new Date(Math.floor(local / 3600000) * 3600000 + TZ_OFFSET_MS);
}

async function addCounts(store, camera, entries, exits, when = new Date()) {
  if (!entries && !exits) return;
  await ensureSchema();
  await prisma.$executeRawUnsafe(
    `INSERT INTO "PeopleCountHourly" ("store","camera","hourStart","entries","exits","updatedAt")
     VALUES ($1,$2,$3,$4,$5,NOW())
     ON CONFLICT ("store","camera","hourStart") DO UPDATE SET
       "entries" = "PeopleCountHourly"."entries" + EXCLUDED."entries",
       "exits" = "PeopleCountHourly"."exits" + EXCLUDED."exits",
       "updatedAt" = NOW()`,
    store, camera, hourStartUtc(when), entries, exits,
  );
}

const cameraState = new Map();
let pollTimer = null;
let busy = false;
let lastError = null;

function stateFor(store, camera) {
  const key = `${store}:${camera}`;
  if (!cameraState.has(key)) {
    cameraState.set(key, {
      store, camera, line: null, tracker: new CentroidTracker(), seen: new Set(),
      lastRunAt: null, lastFrames: 0, lastPeople: 0, entriesSinceBoot: 0, exitsSinceBoot: 0, lastError: null,
    });
  }
  return cameraState.get(key);
}

async function processDoor({ store, camera }) {
  const st = stateFor(store, camera);
  const dir = path.join(LIVE_DIR, store, camera);
  const playlistPath = path.join(dir, 'index.m3u8');
  let stat;
  try { stat = await fs.promises.stat(playlistPath); } catch (_) { st.lastError = 'SEM_VIDEO_AO_VIVO'; return; }
  if (Date.now() - stat.mtimeMs > FRESH_MS) { st.lastError = 'VIDEO_PARADO'; return; }
  const { init, segments } = parsePlaylist(await fs.promises.readFile(playlistPath, 'utf8'));
  // O último segmento pode estar sendo escrito: só lê os anteriores a ele.
  const ready = segments.slice(0, -1);
  let fresh = ready.filter((s) => !st.seen.has(s));
  if (!st.seen.size) fresh = fresh.slice(-1); // ao ligar, não reconta o histórico
  if (!fresh.length) return;
  if (!st.line) st.line = await getLine(store, camera);
  const { tempDir, frames } = await framesFromSegments(dir, init, fresh);
  let entries = 0; let exits = 0; let people = 0;
  try {
    for (const frame of frames) {
      const dets = await detectPeople(frame);
      people = Math.max(people, dets.length);
      for (const ev of st.tracker.update(dets, st.line)) {
        if (ev.type === 'in') entries++; else exits++;
      }
    }
  } finally {
    await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
  for (const s of fresh) st.seen.add(s);
  if (st.seen.size > 200) st.seen = new Set([...st.seen].slice(-100));
  await addCounts(store, camera, entries, exits);
  Object.assign(st, {
    lastRunAt: new Date().toISOString(), lastFrames: frames.length, lastPeople: people, lastError: null,
    entriesSinceBoot: st.entriesSinceBoot + entries, exitsSinceBoot: st.exitsSinceBoot + exits,
  });
}

async function tick() {
  if (busy) return;
  busy = true;
  try {
    for (const door of parseDoors()) {
      try { await processDoor(door); } catch (err) {
        stateFor(door.store, door.camera).lastError = err.message;
        lastError = err.message;
        console.error('[peopleCounter]', door.store, door.camera, err.message);
      }
    }
  } finally { busy = false; }
}

function start() {
  if (pollTimer || !parseDoors().length) return false;
  ensureSchema().catch((err) => console.error('[peopleCounter] schema:', err.message));
  loadSession().catch((err) => { lastError = err.message; console.error('[peopleCounter] modelo:', err.message); });
  pollTimer = setInterval(() => { tick().catch(() => {}); }, POLL_MS);
  pollTimer.unref?.();
  return true;
}

// ---------------------------------------------------------------- consultas

function dayRange(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
  let startLocal;
  if (m) startLocal = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  else startLocal = Math.floor((Date.now() - TZ_OFFSET_MS) / 86400000) * 86400000;
  const start = new Date(startLocal + TZ_OFFSET_MS);
  const end = new Date(start.getTime() + 86400000);
  return { start, end, date: new Date(startLocal).toISOString().slice(0, 10) };
}

async function getCounts({ date, store } = {}) {
  await ensureSchema();
  const { start, end, date: day } = dayRange(date);
  const params = [start, end];
  let filter = '';
  if (store) { params.push(store); filter = ' AND "store" = $3'; }
  const rows = await prisma.$queryRawUnsafe(
    `SELECT "store","camera","hourStart","entries","exits" FROM "PeopleCountHourly"
     WHERE "hourStart" >= $1 AND "hourStart" < $2${filter} ORDER BY "hourStart"`,
    ...params,
  );
  let sales = [];
  try {
    sales = await prisma.$queryRawUnsafe(
      `SELECT st."code" AS store, COUNT(*)::int AS n FROM "Sale" s JOIN "Store" st ON st."id" = s."storeId"
       WHERE s."createdAt" >= $1 AND s."createdAt" < $2 AND s."status" = 'completed' GROUP BY st."code"`,
      start, end,
    );
  } catch (_) {}
  const byStore = new Map();
  const doors = parseDoors();
  for (const d of doors) if (!store || d.store === store) byStore.set(d.store, { store: d.store, entries: 0, exits: 0, hours: Array.from({ length: 24 }, (_, h) => ({ hour: h, entries: 0, exits: 0 })) });
  for (const r of rows) {
    if (!byStore.has(r.store)) byStore.set(r.store, { store: r.store, entries: 0, exits: 0, hours: Array.from({ length: 24 }, (_, h) => ({ hour: h, entries: 0, exits: 0 })) });
    const s = byStore.get(r.store);
    const hour = new Date(new Date(r.hourStart).getTime() - TZ_OFFSET_MS).getUTCHours();
    s.entries += r.entries; s.exits += r.exits;
    s.hours[hour].entries += r.entries; s.hours[hour].exits += r.exits;
  }
  const salesBy = new Map(sales.map((s) => [s.store, Number(s.n)]));
  const stores = [...byStore.values()].map((s) => {
    const n = salesBy.get(s.store) || 0;
    return { ...s, sales: n, conversion: s.entries > 0 ? Math.round((n / s.entries) * 1000) / 10 : null };
  });
  return { date: day, timezone: 'America/Fortaleza', stores };
}

async function getStatus() {
  const doors = parseDoors();
  const cams = [];
  for (const d of doors) {
    const st = stateFor(d.store, d.camera);
    let line = st.line;
    try { line = await getLine(d.store, d.camera); } catch (_) {}
    cams.push({
      store: d.store, camera: d.camera, line,
      lastRunAt: st.lastRunAt, lastFrames: st.lastFrames, lastPeople: st.lastPeople,
      entriesSinceBoot: st.entriesSinceBoot, exitsSinceBoot: st.exitsSinceBoot, lastError: st.lastError,
    });
  }
  return { enabled: doors.length > 0, running: !!pollTimer, model: 'yolox-nano', fps: FPS, lastError, cameras: cams };
}

// Quadro atual da câmera para desenhar a linha (não fica salvo).
async function snapshot(store, camera) {
  const dir = path.join(LIVE_DIR, store, camera);
  const { init, segments } = parsePlaylist(await fs.promises.readFile(path.join(dir, 'index.m3u8'), 'utf8'));
  const ready = segments.slice(0, -1);
  if (!ready.length) throw new Error('SEM_VIDEO_AO_VIVO');
  const { tempDir, frames } = await framesFromSegments(dir, init, ready.slice(-1), 1);
  try {
    if (!frames.length) throw new Error('SEM_QUADRO');
    return await fs.promises.readFile(frames[frames.length - 1]);
  } finally {
    await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = {
  CentroidTracker,
  DEFAULT_LINE,
  addCounts,
  decodePersons,
  detectPeople,
  ensureSchema,
  getCounts,
  getLine,
  getStatus,
  hourStartUtc,
  isDoor,
  lineSide,
  parseDoors,
  parsePlaylist,
  setLine,
  snapshot,
  start,
  tick,
  validLine,
};
