// Seção 21 — Fluxo e atendimento pelas câmeras: banco, recebimento dos eventos do contador e números do card.
// O deploy não roda prisma db push: as tabelas entram no boot, só de forma aditiva. Nada é apagado.
// Nenhuma imagem de pessoa chega aqui: só números, eventos e a foto de uma zona de produto vazia.
'use strict';

const crypto = require('crypto');
const R = require('./regras');

const TZ = `'America/Fortaleza'`;
const DIA = (col) => `((${col} AT TIME ZONE 'UTC') AT TIME ZONE ${TZ})::date`;
const HORA = (col) => `EXTRACT(HOUR FROM ((${col} AT TIME ZONE 'UTC') AT TIME ZONE ${TZ}))::int`;
const DOW = (col) => `EXTRACT(DOW FROM ((${col} AT TIME ZONE 'UTC') AT TIME ZONE ${TZ}))::int`;

const DDL = [
  `CREATE TABLE IF NOT EXISTS "FluxoConfig" ("id" TEXT NOT NULL DEFAULT 'main', "fpsPorta" INTEGER NOT NULL DEFAULT 5, "fpsSalao" INTEGER NOT NULL DEFAULT 3,
    "distanciaAtendimentoM" DOUBLE PRECISION NOT NULL DEFAULT 1.5, "tempoAtendimentoSeg" INTEGER NOT NULL DEFAULT 20,
    "janelaVendaAntesMin" INTEGER NOT NULL DEFAULT 15, "janelaVendaDepoisMin" INTEGER NOT NULL DEFAULT 2, "grupoSeg" INTEGER NOT NULL DEFAULT 3,
    "zonaForaMin" INTEGER NOT NULL DEFAULT 30, "erroMaximoPct" DOUBLE PRECISION NOT NULL DEFAULT 10, "sinalMaxMin" INTEGER NOT NULL DEFAULT 15,
    "updatedBy" TEXT, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "FluxoConfig_pkey" PRIMARY KEY ("id"))`,
  `INSERT INTO "FluxoConfig" ("id") VALUES ('main') ON CONFLICT DO NOTHING`,
  `CREATE TABLE IF NOT EXISTS "ContadorDispositivo" ("id" TEXT NOT NULL, "lojaId" TEXT NOT NULL, "nome" TEXT, "tokenHash" TEXT NOT NULL,
    "ultimoSinal" TIMESTAMP(3), "versao" TEXT, "cpu" JSONB, "ativo" BOOLEAN NOT NULL DEFAULT true, "criadoPor" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "ContadorDispositivo_pkey" PRIMARY KEY ("id"))`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "ContadorDispositivo_tokenHash_key" ON "ContadorDispositivo" ("tokenHash")`,
  `CREATE TABLE IF NOT EXISTS "Camera" ("id" TEXT NOT NULL, "lojaId" TEXT NOT NULL, "nome" TEXT NOT NULL, "papel" TEXT NOT NULL DEFAULT 'SALAO',
    "linhaPorta" JSONB, "escalaMetro" DOUBLE PRECISION, "fardamento" JSONB, "ativa" BOOLEAN NOT NULL DEFAULT true,
    "updatedBy" TEXT, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "Camera_pkey" PRIMARY KEY ("id"))`,
  `CREATE INDEX IF NOT EXISTS "Camera_lojaId_idx" ON "Camera" ("lojaId")`,
  `CREATE TABLE IF NOT EXISTS "EventoFluxo" ("id" TEXT NOT NULL, "lojaId" TEXT NOT NULL, "cameraId" TEXT NOT NULL, "tipo" TEXT NOT NULL,
    "grupoId" TEXT, "trackId" TEXT NOT NULL, "ts" TIMESTAMP(3) NOT NULL, CONSTRAINT "EventoFluxo_pkey" PRIMARY KEY ("id"))`,
  `CREATE INDEX IF NOT EXISTS "EventoFluxo_loja_ts_idx" ON "EventoFluxo" ("lojaId", "ts")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "EventoFluxo_unico" ON "EventoFluxo" ("cameraId", "tipo", "trackId", "ts")`,
  `CREATE TABLE IF NOT EXISTS "Atendimento" ("id" TEXT NOT NULL, "lojaId" TEXT NOT NULL, "cameraId" TEXT NOT NULL, "trackId" TEXT NOT NULL,
    "inicio" TIMESTAMP(3) NOT NULL, "fim" TIMESTAMP(3) NOT NULL, "duracaoSeg" INTEGER NOT NULL, "vendaId" TEXT, "vendedorId" TEXT,
    "origemVendedor" TEXT NOT NULL DEFAULT 'NENHUMA', CONSTRAINT "Atendimento_pkey" PRIMARY KEY ("id"))`,
  `CREATE INDEX IF NOT EXISTS "Atendimento_loja_fim_idx" ON "Atendimento" ("lojaId", "fim")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Atendimento_unico" ON "Atendimento" ("cameraId", "trackId", "inicio")`,
  `CREATE TABLE IF NOT EXISTS "Zona" ("id" TEXT NOT NULL, "cameraId" TEXT NOT NULL, "nome" TEXT NOT NULL, "poligono" JSONB,
    "fotoReferenciaUrl" TEXT, "limiteDiferenca" DOUBLE PRECISION, "ativa" BOOLEAN NOT NULL DEFAULT true,
    "updatedBy" TEXT, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "Zona_pkey" PRIMARY KEY ("id"))`,
  `CREATE TABLE IF NOT EXISTS "EventoZona" ("id" TEXT NOT NULL, "zonaId" TEXT NOT NULL, "ts" TIMESTAMP(3) NOT NULL, "tipo" TEXT NOT NULL,
    "diferenca" DOUBLE PRECISION, "fotoUrl" TEXT, CONSTRAINT "EventoZona_pkey" PRIMARY KEY ("id"))`,
  `CREATE INDEX IF NOT EXISTS "EventoZona_zona_ts_idx" ON "EventoZona" ("zonaId", "ts")`,
  `CREATE TABLE IF NOT EXISTS "ConferenciaContagem" ("id" TEXT NOT NULL, "lojaId" TEXT NOT NULL, "inicio" TIMESTAMP(3) NOT NULL, "fim" TIMESTAMP(3) NOT NULL,
    "manual" INTEGER, "sistema" INTEGER, "erroPct" DOUBLE PRECISION, "conferidoPor" TEXT, "conferidoEm" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "ConferenciaContagem_pkey" PRIMARY KEY ("id"))`,
  `CREATE INDEX IF NOT EXISTS "ConferenciaContagem_loja_idx" ON "ConferenciaContagem" ("lojaId", "inicio")`,
];

async function ensureSchema(db) { for (const q of DDL) await db.$executeRawUnsafe(q); }

const erro = (status, msg) => Object.assign(new Error(msg), { status });
const uid = () => crypto.randomUUID();
const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

// ------------------------------------------------------------- configuração
async function config(db) {
  const r = (await db.$queryRawUnsafe(`SELECT * FROM "FluxoConfig" WHERE id = 'main'`))[0] || {};
  const c = { ...R.CONFIG_PADRAO };
  for (const k of Object.keys(c)) if (r[k] != null) c[k] = Number(r[k]);
  return c;
}
async function salvarConfig(db, b, quem) {
  const c = await config(db);
  const novo = {};
  for (const k of Object.keys(c)) if (b[k] != null) {
    const v = Number(b[k]);
    if (!Number.isFinite(v) || v <= 0 || v > 1000) throw erro(400, `valor inválido: ${k}`);
    novo[k] = v;
  }
  const ks = Object.keys(novo);
  if (ks.length) await db.$executeRawUnsafe(`UPDATE "FluxoConfig" SET ${ks.map((k, i) => `"${k}" = $${i + 1}`).join(', ')}, "updatedBy" = $${ks.length + 1}, "updatedAt" = now() WHERE id = 'main'`, ...ks.map((k) => novo[k]), quem);
  return config(db);
}

async function lojas(db) {
  return (await db.$queryRawUnsafe(`SELECT id, code, name FROM "Store" WHERE active = true ORDER BY code`)).map((l) => ({ id: l.id, code: l.code, nome: l.name }));
}

// ------------------------------------------------------------- contador (dispositivo)
// token mostrado UMA vez ao admin; o banco guarda só o hash
async function criarDispositivo(db, lojaId, nome, quem) {
  const l = (await db.$queryRawUnsafe(`SELECT id FROM "Store" WHERE id = $1`, String(lojaId || '')))[0];
  if (!l) throw erro(404, 'loja não encontrada');
  const token = 'tcc_' + crypto.randomBytes(24).toString('hex');
  const id = uid();
  await db.$executeRawUnsafe(`INSERT INTO "ContadorDispositivo" (id, "lojaId", nome, "tokenHash", "criadoPor") VALUES ($1,$2,$3,$4,$5)`, id, l.id, nome || null, hash(token), quem);
  return { id, lojaId: l.id, token, aviso: 'Guarde este código agora: ele não aparece de novo. Ele vai no arquivo .env do computador da loja.' };
}
async function desativarDispositivo(db, id) {
  await db.$executeRawUnsafe(`UPDATE "ContadorDispositivo" SET ativo = false WHERE id = $1`, id);
  return { ok: true };
}
async function autenticar(db, token) {
  if (!token || typeof token !== 'string' || !token.startsWith('tcc_')) return null;
  return (await db.$queryRawUnsafe(`SELECT id, "lojaId", "ultimoSinal" FROM "ContadorDispositivo" WHERE "tokenHash" = $1 AND ativo = true`, hash(token)))[0] || null;
}

// configuração que o contador baixa: câmeras e zonas da loja dele (sem senha: a senha fica só no .env da loja)
async function configDoContador(db, disp) {
  const cfg = await config(db);
  const cams = await db.$queryRawUnsafe(`SELECT id, nome, papel, "linhaPorta", "escalaMetro", fardamento FROM "Camera" WHERE "lojaId" = $1 AND ativa = true ORDER BY nome`, disp.lojaId);
  const zonas = cams.length ? await db.$queryRawUnsafe(`SELECT id, "cameraId", nome, poligono, "limiteDiferenca", ("fotoReferenciaUrl" IS NOT NULL) "temReferencia" FROM "Zona" WHERE ativa = true AND "cameraId" = ANY($1::text[])`, cams.map((c) => c.id)) : [];
  return { config: cfg, cameras: cams, zonas };
}

// item 6: POST /api/contador/eventos. Um evento errado recusa o lote inteiro (nada de imagem de pessoa passar junto).
async function receberEventos(db, disp, eventos, { guardarFoto } = {}) {
  if (!Array.isArray(eventos) || !eventos.length) throw erro(400, 'nenhum evento');
  if (eventos.length > 2000) throw erro(400, 'lote grande demais (máximo 2000)');
  const erros = [];
  eventos.forEach((e, i) => { const m = R.validarEvento(e); if (m) erros.push(`#${i}: ${m}`); });
  if (erros.length) throw erro(400, 'Eventos recusados: ' + erros.slice(0, 5).join('; '));
  const cams = new Set((await db.$queryRawUnsafe(`SELECT id FROM "Camera" WHERE "lojaId" = $1`, disp.lojaId)).map((c) => c.id));
  const zonasDaLoja = new Set((await db.$queryRawUnsafe(`SELECT z.id FROM "Zona" z JOIN "Camera" c ON c.id = z."cameraId" WHERE c."lojaId" = $1`, disp.lojaId)).map((z) => z.id));
  const n = { entradas: 0, saidas: 0, atendimentos: 0, zonas: 0, sinais: 0 };
  for (const e of eventos) {
    if (e.cameraId && !cams.has(e.cameraId)) throw erro(400, `câmera de outra loja ou desconhecida: ${e.cameraId}`);
    if (e.zonaId && !zonasDaLoja.has(e.zonaId)) throw erro(400, `zona de outra loja ou desconhecida: ${e.zonaId}`);
  }
  for (const e of eventos) {
    const ts = new Date(e.ts);
    if (e.tipo === 'ENTRADA' || e.tipo === 'SAIDA') {
      await db.$executeRawUnsafe(`INSERT INTO "EventoFluxo" (id, "lojaId", "cameraId", tipo, "grupoId", "trackId", ts) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
        uid(), disp.lojaId, e.cameraId, e.tipo, e.grupoId == null ? null : String(e.grupoId), String(e.trackId), ts);
      n[e.tipo === 'ENTRADA' ? 'entradas' : 'saidas']++;
    } else if (e.tipo === 'ATENDIMENTO') {
      await db.$executeRawUnsafe(`INSERT INTO "Atendimento" (id, "lojaId", "cameraId", "trackId", inicio, fim, "duracaoSeg") VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
        uid(), disp.lojaId, e.cameraId, String(e.trackId), new Date(e.inicio || e.ts), new Date(e.fim || e.ts), Math.round(Number(e.duracaoSeg)));
      n.atendimentos++;
    } else if (['MUDOU', 'VOLTOU', 'FORA_DA_REGUA'].includes(e.tipo)) {
      const url = e.foto && guardarFoto ? await guardarFoto(e.foto) : null;
      await db.$executeRawUnsafe(`INSERT INTO "EventoZona" (id, "zonaId", ts, tipo, diferenca, "fotoUrl") VALUES ($1,$2,$3,$4,$5,$6)`,
        uid(), e.zonaId, ts, e.tipo, e.diferenca == null ? null : Number(e.diferenca), url);
      n.zonas++;
    } else if (e.tipo === 'REFERENCIA') {
      const url = guardarFoto ? await guardarFoto(e.foto) : null;
      if (url) await db.$executeRawUnsafe(`UPDATE "Zona" SET "fotoReferenciaUrl" = $2, "updatedAt" = now(), "updatedBy" = 'contador' WHERE id = $1`, e.zonaId, url);
      n.zonas++;
    } else if (e.tipo === 'SINAL') {
      await db.$executeRawUnsafe(`UPDATE "ContadorDispositivo" SET "ultimoSinal" = now(), versao = $2 WHERE id = $1`, disp.id, e.versao == null ? null : String(e.versao));
      n.sinais++;
    } else if (e.tipo === 'CPU') {
      await db.$executeRawUnsafe(`UPDATE "ContadorDispositivo" SET cpu = $2::jsonb, "ultimoSinal" = now() WHERE id = $1`, disp.id,
        JSON.stringify({ ts: e.ts, cpuPct: e.cpuPct, fpsPorta: e.fpsPorta, fpsSalao: e.fpsSalao, aguenta: e.aguenta }));
      n.sinais++;
    }
  }
  if (n.atendimentos) await ligar(db, disp.lojaId, eventos.filter((e) => e.tipo === 'ATENDIMENTO').map((e) => new Date(e.fim || e.ts)));
  return { ok: true, recebidos: n };
}

// ------------------------------------------------------------- item 2: ligar venda e atendimento
// quem estava no turno quando o atendimento terminou. O horário fica no SQL (sem ida e volta de Date pelo driver).
async function vendedoresNoTurno(db, lojaId, atendimentoId) {
  // ponto: quem bateu entrada (ou volta do intervalo) e ainda não saiu naquele horário
  const pontos = await db.$queryRawUnsafe(
    `WITH a AS (SELECT fim FROM "Atendimento" WHERE id = $2)
     SELECT DISTINCT ON (c."userId") c."userId", c.type FROM "ClockIn" c, a WHERE c."storeId" = $1 AND c.timestamp <= a.fim
       AND c.timestamp >= a.fim - interval '14 hours' ORDER BY c."userId", c.timestamp DESC`, lojaId, atendimentoId).catch(() => []);
  if (pontos.length) return pontos.filter((p) => p.type === 'entry' || p.type === 'break_end').map((p) => p.userId);
  // sem ponto naquele dia: a escala do mês
  const esc = await db.$queryRawUnsafe(
    `WITH a AS (SELECT fim FROM "Atendimento" WHERE id = $2)
     SELECT s."sellerId" FROM "SellerMonthlyShift" s, a WHERE s."storeId" = $1 AND ${DIA('s."workDate"')} = ${DIA('a.fim')}
       AND s."startTime" <= to_char(((a.fim AT TIME ZONE 'UTC') AT TIME ZONE ${TZ}), 'HH24:MI')
       AND s."endTime" >= to_char(((a.fim AT TIME ZONE 'UTC') AT TIME ZONE ${TZ}), 'HH24:MI')`, lojaId, atendimentoId).catch(() => []);
  return esc.map((e) => e.sellerId);
}

async function ligar(db, lojaId, horarios = null) {
  const cfg = await config(db);
  const ts = (horarios && horarios.length ? horarios : [new Date()]).map((d) => d.getTime());
  const de = new Date(Math.min(...ts) - (cfg.janelaVendaDepoisMin + 60) * 60000);
  const ate = new Date(Math.max(...ts) + (cfg.janelaVendaAntesMin + 60) * 60000);
  const vendas = (await db.$queryRawUnsafe(`SELECT id, "createdAt" ts, "sellerId" "vendedorId" FROM "Sale" WHERE "storeId" = $1 AND status = 'completed' AND "createdAt" BETWEEN $2 AND $3`, lojaId, de, ate));
  const ats = (await db.$queryRawUnsafe(`SELECT id, fim, "duracaoSeg", "vendaId" FROM "Atendimento" WHERE "lojaId" = $1 AND fim BETWEEN $2 AND $3`, lojaId,
    new Date(de.getTime() - cfg.janelaVendaAntesMin * 60000), new Date(ate.getTime() + cfg.janelaVendaDepoisMin * 60000)));
  const ligadas = R.ligarVendas(vendas, ats, cfg);
  for (const l of ligadas) {
    await db.$executeRawUnsafe(`UPDATE "Atendimento" SET "vendaId" = $2, "vendedorId" = $3, "origemVendedor" = 'VENDA' WHERE id = $1 AND "vendaId" IS NULL`, l.atendimentoId, l.vendaId, l.vendedorId);
  }
  const ligados = new Set(ligadas.map((l) => l.atendimentoId));
  for (const a of ats.filter((x) => !x.vendaId && !ligados.has(x.id))) {
    const r = R.atribuirEscala(await vendedoresNoTurno(db, lojaId, a.id));
    await db.$executeRawUnsafe(`UPDATE "Atendimento" SET "vendedorId" = $2, "origemVendedor" = $3 WHERE id = $1 AND "vendaId" IS NULL`, a.id, r.vendedorId, r.origemVendedor);
  }
  return { ligadas: ligadas.length };
}

// ------------------------------------------------------------- item 3: números
async function contadorDaLoja(db, lojaId) {
  return (await db.$queryRawUnsafe(`SELECT id, nome, "ultimoSinal", versao, cpu FROM "ContadorDispositivo" WHERE "lojaId" = $1 AND ativo = true ORDER BY "ultimoSinal" DESC NULLS LAST`, lojaId));
}
// o contador esteve ligado naquele dia? (sinal no dia, ou evento no dia) — senão "falta dado", nunca zero
async function ligadoNoDia(db, lojaId, dia) {
  const r = await db.$queryRawUnsafe(
    `SELECT (EXISTS (SELECT 1 FROM "EventoFluxo" WHERE "lojaId" = $1 AND ${DIA('ts')} = $2::date)
       OR EXISTS (SELECT 1 FROM "ContadorDispositivo" WHERE "lojaId" = $1 AND ativo AND "ultimoSinal" IS NOT NULL AND ${DIA('"ultimoSinal"')} >= $2::date
         AND "criadoEm" <= ($2::date + 1)::timestamp + interval '3 hours')) ok`, lojaId, dia);
  return !!(r[0] && r[0].ok);
}

async function resumoDia(db, lojaId, dia) {
  await ligar(db, lojaId, [new Date(dia + 'T12:00:00-03:00'), new Date(dia + 'T23:00:00-03:00'), new Date(dia + 'T08:00:00-03:00')]).catch(() => null);
  const ligado = await ligadoNoDia(db, lojaId, dia);
  const porHora = new Map();
  const h = (k) => { if (!porHora.has(k)) porHora.set(k, { hora: k, entradas: 0, grupos: 0, atendidas: 0, vendas: 0, vendasLigadas: 0 }); return porHora.get(k); };
  if (ligado) {
    for (const r of await db.$queryRawUnsafe(`SELECT ${HORA('ts')} h, COUNT(*)::int n, COUNT(DISTINCT COALESCE("grupoId", "trackId"))::int g FROM "EventoFluxo" WHERE "lojaId" = $1 AND tipo = 'ENTRADA' AND ${DIA('ts')} = $2::date GROUP BY 1`, lojaId, dia)) { h(r.h).entradas = r.n; h(r.h).grupos = r.g; }
    for (const r of await db.$queryRawUnsafe(`SELECT ${HORA('fim')} h, COUNT(DISTINCT "trackId" || "cameraId")::int n, COUNT("vendaId")::int l FROM "Atendimento" WHERE "lojaId" = $1 AND ${DIA('fim')} = $2::date GROUP BY 1`, lojaId, dia)) { h(r.h).atendidas = r.n; h(r.h).vendasLigadas = r.l; }
  }
  const vendas = await db.$queryRawUnsafe(`SELECT ${HORA('"createdAt"')} h, COUNT(*)::int n, COUNT("erpReference")::int erp FROM "Sale" WHERE "storeId" = $1 AND status = 'completed' AND ${DIA('"createdAt"')} = $2::date GROUP BY 1`, lojaId, dia);
  let importadas = 0;
  for (const r of vendas) { h(r.h).vendas = r.n; importadas += r.erp; }
  const horas = [...porHora.values()].sort((a, b) => a.hora - b.hora).map((x) => ({ hora: x.hora, ...R.taxas(ligado ? x : { ...x, entradas: null }) }));
  const soma = (k) => [...porHora.values()].reduce((s, x) => s + x[k], 0);
  const total = R.taxas({ entradas: ligado ? soma('entradas') : null, grupos: ligado ? soma('grupos') : null, atendidas: ligado ? soma('atendidas') : null, vendas: soma('vendas'), vendasLigadas: ligado ? soma('vendasLigadas') : null });
  const aviso = await avisoConferencia(db, lojaId);
  return { lojaId, dia, ligado, total, horas, aviso, vendasImportadas: importadas,
    avisoImportadas: importadas ? `${importadas} venda(s) do dia vieram por importação: o horário usado é o da venda (createdAt).` : null };
}

async function porVendedor(db, lojaId, de, ate) {
  const vend = await db.$queryRawUnsafe(
    `SELECT s."sellerId" id, COALESCE(u.name, u.email) nome, COUNT(*)::int vendas FROM "Sale" s LEFT JOIN "User" u ON u.id = s."sellerId"
     WHERE s."storeId" = $1 AND s.status = 'completed' AND ${DIA('s."createdAt"')} BETWEEN $2::date AND $3::date GROUP BY 1, 2`, lojaId, de, ate);
  const ats = await db.$queryRawUnsafe(
    `SELECT a."vendedorId" id, COALESCE(u.name, u.email) nome, a."origemVendedor" o, COUNT(*)::int n FROM "Atendimento" a LEFT JOIN "User" u ON u.id = a."vendedorId"
     WHERE a."lojaId" = $1 AND ${DIA('a.fim')} BETWEEN $2::date AND $3::date GROUP BY 1, 2, 3`, lojaId, de, ate);
  const m = new Map();
  const g = (id, nome) => { const k = id || '__loja'; if (!m.has(k)) m.set(k, { vendedorId: id || null, nome: id ? (nome || 'sem nome') : 'Da loja', vendas: 0, atendimentosVenda: 0, atendimentosEscala: 0, atendimentosLoja: 0 }); return m.get(k); };
  for (const v of vend) g(v.id, v.nome).vendas = v.vendas;
  for (const a of ats) {
    const x = g(a.o === 'NENHUMA' ? null : a.id, a.nome);
    if (a.o === 'VENDA') x.atendimentosVenda += a.n; else if (a.o === 'ESCALA') x.atendimentosEscala += a.n; else x.atendimentosLoja += a.n;
  }
  const lista = [...m.values()];
  return { lojaId, de, ate, vendedores: lista.filter((x) => x.vendedorId).sort((a, b) => b.vendas - a.vendas), daLoja: lista.find((x) => !x.vendedorId) || null };
}

async function mapaHoras(db, lojaId, semanas = 4) {
  const n = Math.min(26, Math.max(1, Number(semanas) || 4));
  const ent = await db.$queryRawUnsafe(`SELECT ${DOW('ts')} d, ${HORA('ts')} h, COUNT(*)::int n FROM "EventoFluxo" WHERE "lojaId" = $1 AND tipo = 'ENTRADA' AND ts >= now() - ($2 || ' weeks')::interval GROUP BY 1, 2`, lojaId, String(n));
  const ven = await db.$queryRawUnsafe(`SELECT ${DOW('"createdAt"')} d, ${HORA('"createdAt"')} h, COUNT(*)::int n FROM "Sale" WHERE "storeId" = $1 AND status = 'completed' AND "createdAt" >= now() - ($2 || ' weeks')::interval GROUP BY 1, 2`, lojaId, String(n));
  if (!ent.length) return { lojaId, semanas: n, celulas: [], aviso: R.FALTA };
  const vm = new Map(ven.map((v) => [`${v.d}-${v.h}`, v.n]));
  return { lojaId, semanas: n, celulas: ent.map((e) => ({ dia: e.d, hora: e.h, entradas: e.n, vendas: vm.get(`${e.d}-${e.h}`) || 0, conversao: R.pct(vm.get(`${e.d}-${e.h}`) || 0, e.n) })) };
}

// ------------------------------------------------------------- câmeras e zonas (item 1.2 e 4)
async function cameras(db, lojaId) {
  const cfg = await config(db);
  const cams = await db.$queryRawUnsafe(`SELECT * FROM "Camera" WHERE "lojaId" = $1 ORDER BY nome`, lojaId);
  const zonas = cams.length ? await db.$queryRawUnsafe(`SELECT * FROM "Zona" WHERE "cameraId" = ANY($1::text[]) ORDER BY nome`, cams.map((c) => c.id)) : [];
  const contadores = (await contadorDaLoja(db, lojaId)).map((d) => ({ id: d.id, nome: d.nome, versao: d.versao, cpu: d.cpu, ultimoSinal: d.ultimoSinal, status: R.statusContador(d.ultimoSinal, new Date(), cfg) }));
  return { lojaId, contadores, cameras: cams.map((c) => ({ ...c, zonas: zonas.filter((z) => z.cameraId === c.id) })) };
}
async function salvarCamera(db, b, quem) {
  if (!b.lojaId || !b.nome) throw erro(400, 'loja e nome são obrigatórios');
  if (b.papel && !['PORTA', 'SALAO'].includes(b.papel)) throw erro(400, 'papel deve ser PORTA ou SALAO');
  if (b.linhaPorta != null && !(b.linhaPorta && Array.isArray(b.linhaPorta.pontos) && b.linhaPorta.pontos.length === 2 && ['esquerda', 'direita'].includes(b.linhaPorta.dentro))) throw erro(400, 'linha da porta: 2 pontos e o lado de dentro (esquerda ou direita)');
  let escala = b.escalaMetro == null ? null : Number(b.escalaMetro);
  if (b.metro && Array.isArray(b.metro) && b.metro.length === 2) escala = Math.hypot(b.metro[0][0] - b.metro[1][0], b.metro[0][1] - b.metro[1][1]);
  const id = b.id || uid();
  await db.$executeRawUnsafe(
    `INSERT INTO "Camera" (id, "lojaId", nome, papel, "linhaPorta", "escalaMetro", fardamento, ativa, "updatedBy") VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7::jsonb,$8,$9)
     ON CONFLICT (id) DO UPDATE SET nome = EXCLUDED.nome, papel = EXCLUDED.papel, "linhaPorta" = COALESCE(EXCLUDED."linhaPorta", "Camera"."linhaPorta"),
       "escalaMetro" = COALESCE(EXCLUDED."escalaMetro", "Camera"."escalaMetro"), fardamento = COALESCE(EXCLUDED.fardamento, "Camera".fardamento),
       ativa = EXCLUDED.ativa, "updatedBy" = EXCLUDED."updatedBy", "updatedAt" = now()`,
    id, b.lojaId, String(b.nome).slice(0, 60), b.papel || 'SALAO', b.linhaPorta ? JSON.stringify(b.linhaPorta) : null, escala,
    b.fardamento ? JSON.stringify(b.fardamento) : null, b.ativa !== false, quem);
  return { id };
}
async function salvarZona(db, b, quem) {
  if (!b.cameraId || !b.nome) throw erro(400, 'câmera e nome são obrigatórios');
  if (b.poligono != null && !(Array.isArray(b.poligono) && b.poligono.length >= 3)) throw erro(400, 'zona: desenhe pelo menos 3 pontos');
  const id = b.id || uid();
  await db.$executeRawUnsafe(
    `INSERT INTO "Zona" (id, "cameraId", nome, poligono, "limiteDiferenca", ativa, "updatedBy") VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7)
     ON CONFLICT (id) DO UPDATE SET nome = EXCLUDED.nome, poligono = COALESCE(EXCLUDED.poligono, "Zona".poligono),
       "limiteDiferenca" = COALESCE(EXCLUDED."limiteDiferenca", "Zona"."limiteDiferenca"), ativa = EXCLUDED.ativa, "updatedBy" = EXCLUDED."updatedBy", "updatedAt" = now()`,
    id, b.cameraId, String(b.nome).slice(0, 60), b.poligono ? JSON.stringify(b.poligono) : null, b.limiteDiferenca == null ? null : Number(b.limiteDiferenca), b.ativa !== false, quem);
  return { id };
}
async function historicoZonas(db, lojaId, dias = 7) {
  return db.$queryRawUnsafe(
    `SELECT e.id, e."zonaId", z.nome zona, c.nome camera, e.ts, e.tipo, e.diferenca, e."fotoUrl" FROM "EventoZona" e JOIN "Zona" z ON z.id = e."zonaId" JOIN "Camera" c ON c.id = z."cameraId"
     WHERE c."lojaId" = $1 AND e.ts >= now() - ($2 || ' days')::interval ORDER BY e.ts DESC LIMIT 500`, lojaId, String(Math.min(60, Number(dias) || 7)));
}

// calibração feita no computador da loja (linha da porta, metro, fardamento, zonas). Só coordenadas e cores: nenhuma imagem.
async function calibrar(db, disp, b, quem = 'contador') {
  const out = { cameras: [], zonas: [] };
  const daLoja = new Set((await db.$queryRawUnsafe(`SELECT id FROM "Camera" WHERE "lojaId" = $1`, disp.lojaId)).map((c) => c.id));
  for (const c of Array.isArray(b.cameras) ? b.cameras : []) {
    if (c.id && !daLoja.has(c.id)) throw erro(400, 'câmera de outra loja');
    if (c.fardamento != null && (typeof c.fardamento !== 'object' || JSON.stringify(c.fardamento).length > 4000 || /data:|base64/i.test(JSON.stringify(c.fardamento)))) throw erro(400, 'fardamento: só a faixa de cor');
    const r = await salvarCamera(db, { ...c, lojaId: disp.lojaId }, quem);
    daLoja.add(r.id); out.cameras.push(r.id);
  }
  for (const z of Array.isArray(b.zonas) ? b.zonas : []) {
    if (!daLoja.has(z.cameraId)) throw erro(400, 'zona em câmera de outra loja');
    if (z.id) {
      const ok = (await db.$queryRawUnsafe(`SELECT 1 FROM "Zona" z JOIN "Camera" c ON c.id = z."cameraId" WHERE z.id = $1 AND c."lojaId" = $2`, z.id, disp.lojaId))[0];
      const existe = (await db.$queryRawUnsafe(`SELECT 1 FROM "Zona" WHERE id = $1`, z.id))[0];
      if (existe && !ok) throw erro(400, 'zona de outra loja');
    }
    out.zonas.push((await salvarZona(db, z, quem)).id);
  }
  return out;
}

// ------------------------------------------------------------- item 5: conferência
async function sortearConferencia(db, lojaId, semente) {
  const s = R.sortearHora(semente);
  const hoje = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  const d = new Date(hoje + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - s.diasAtras);
  const dia = d.toISOString().slice(0, 10);
  const inicio = new Date(`${dia}T${String(s.hora).padStart(2, '0')}:00:00-03:00`);
  const fim = new Date(inicio.getTime() + 3600000);
  const id = uid();
  await db.$executeRawUnsafe(`INSERT INTO "ConferenciaContagem" (id, "lojaId", inicio, fim) VALUES ($1,$2,$3,$4)`, id, lojaId, inicio, fim);
  return { id, lojaId, inicio, fim, instrucao: `Abra a gravação da câmera da porta de ${dia} das ${s.hora}h às ${s.hora + 1}h, conte as entradas na mão e digite o número.` };
}
async function registrarConferencia(db, id, manual, quem) {
  const c = (await db.$queryRawUnsafe(`SELECT * FROM "ConferenciaContagem" WHERE id = $1`, id))[0];
  if (!c) throw erro(404, 'conferência não encontrada');
  const m = Number(manual);
  if (!Number.isInteger(m) || m < 0) throw erro(400, 'digite quantas entradas você contou');
  const sis = Number((await db.$queryRawUnsafe(`SELECT COUNT(*)::int n FROM "EventoFluxo" e JOIN "ConferenciaContagem" c ON c.id = $1
    WHERE e."lojaId" = c."lojaId" AND e.tipo = 'ENTRADA' AND e.ts >= c.inicio AND e.ts < c.fim`, id))[0].n);
  const r = R.conferencia(m, sis, await config(db));
  await db.$executeRawUnsafe(`UPDATE "ConferenciaContagem" SET manual = $2, sistema = $3, "erroPct" = $4, "conferidoPor" = $5, "conferidoEm" = now() WHERE id = $1`, id, m, sis, r.erroPct, quem);
  return { id, manual: m, sistema: sis, ...r };
}
async function conferencias(db, lojaId) {
  return db.$queryRawUnsafe(`SELECT * FROM "ConferenciaContagem" WHERE "lojaId" = $1 ORDER BY inicio DESC LIMIT 30`, lojaId);
}
// a última conferência feita manda: erro alto → aviso, e o número fica fora do Mecanismo da intenção
async function avisoConferencia(db, lojaId) {
  const c = (await db.$queryRawUnsafe(`SELECT "erroPct", manual FROM "ConferenciaContagem" WHERE "lojaId" = $1 AND "conferidoEm" IS NOT NULL ORDER BY "conferidoEm" DESC LIMIT 1`, lojaId))[0];
  if (!c) return 'sem conferência ainda';
  const cfg = await config(db);
  return c.erroPct == null || Number(c.erroPct) > cfg.erroMaximoPct ? 'contagem com erro alto' : null;
}

// item 3.5: indicadores automáticos para o Mecanismo da intenção (seção 20)
async function indicadores(db, lojaId, de, ate) {
  const aviso = await avisoConferencia(db, lojaId);
  if (aviso === 'contagem com erro alto') return { lojaId, de, ate, aviso, conversao: null, taxaAtendimento: null, entradas: null };
  const e = (await db.$queryRawUnsafe(`SELECT COUNT(*)::int n FROM "EventoFluxo" WHERE "lojaId" = $1 AND tipo = 'ENTRADA' AND ${DIA('ts')} BETWEEN $2::date AND $3::date`, lojaId, de, ate))[0].n;
  const a = (await db.$queryRawUnsafe(`SELECT COUNT(*)::int n FROM "Atendimento" WHERE "lojaId" = $1 AND ${DIA('fim')} BETWEEN $2::date AND $3::date`, lojaId, de, ate))[0].n;
  const v = (await db.$queryRawUnsafe(`SELECT COUNT(*)::int n FROM "Sale" WHERE "storeId" = $1 AND status = 'completed' AND ${DIA('"createdAt"')} BETWEEN $2::date AND $3::date`, lojaId, de, ate))[0].n;
  if (!e) return { lojaId, de, ate, aviso: R.FALTA, conversao: null, taxaAtendimento: null, entradas: null };
  return { lojaId, de, ate, aviso, entradas: e, taxaAtendimento: R.pct(a, e), conversao: R.pct(v, e) };
}

module.exports = {
  calibrar, ensureSchema, config, salvarConfig, lojas, criarDispositivo, desativarDispositivo, autenticar, configDoContador, receberEventos,
  ligar, vendedoresNoTurno, resumoDia, porVendedor, mapaHoras, cameras, salvarCamera, salvarZona, historicoZonas,
  sortearConferencia, registrarConferencia, conferencias, avisoConferencia, indicadores, hash,
};
