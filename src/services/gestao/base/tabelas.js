// Gestão (seção 16) — tabelas de registro. Cada mecanismo descreve as tabelas dele
// (nome, campos, tipo de cada campo) e esta camada cria a tabela, valida e grava.
// Toda tabela tem lojaId, createdBy/updatedBy (quem registrou), createdAt e updatedAt.
// Vazio é null. Resultado calculado nunca é gravado aqui: só o dado que a loja registra.
'use strict';

const REDE = 'REDE'; // registros que valem para a rede toda (escritório, parâmetros fiscais)

class Invalido extends Error { constructor(m) { super(m); this.status = 400; } }

// tipo → coluna no Postgres, cast no INSERT e tipo no Prisma
const TIPOS = {
  text: { sql: 'TEXT', cast: '', prisma: 'String' },
  longtext: { sql: 'TEXT', cast: '', prisma: 'String' },
  enum: { sql: 'TEXT', cast: '', prisma: 'String' },
  foto: { sql: 'TEXT', cast: '', prisma: 'String' },
  vendedor: { sql: 'TEXT', cast: '', prisma: 'String' },
  month: { sql: 'TEXT', cast: '', prisma: 'String' },
  time: { sql: 'TEXT', cast: '', prisma: 'String' },
  int: { sql: 'INTEGER', cast: '::int', prisma: 'Int' },
  brl: { sql: 'DECIMAL(14,2)', cast: '::numeric', prisma: 'Decimal', db: '@db.Decimal(14, 2)' },
  num: { sql: 'DECIMAL(14,4)', cast: '::numeric', prisma: 'Decimal', db: '@db.Decimal(14, 4)' },
  pct: { sql: 'DECIMAL(9,4)', cast: '::numeric', prisma: 'Decimal', db: '@db.Decimal(9, 4)' },
  date: { sql: 'DATE', cast: '::date', prisma: 'DateTime', db: '@db.Date' },
  datetime: { sql: 'TIMESTAMP(3)', cast: '::timestamp', prisma: 'DateTime', db: '@db.Timestamp(3)' },
  bool: { sql: 'BOOLEAN', cast: '::boolean', prisma: 'Boolean' },
  list: { sql: 'TEXT[]', cast: '::text[]', prisma: 'String[]' },
};

function validarSpec(spec) {
  if (!/^Gestao[A-Za-z]+$/.test(spec.nome)) throw new Error('nome de tabela inválido: ' + spec.nome);
  for (const c of spec.campos) {
    if (!/^[a-z][A-Za-z0-9]*$/.test(c.k) || !TIPOS[c.t]) throw new Error(spec.nome + ': campo inválido ' + c.k);
    if (c.t === 'enum' && !(c.ops && c.ops.length)) throw new Error(spec.nome + '.' + c.k + ': enum sem opções');
  }
  return spec;
}

// ---------------------------------------------------------------- DDL (CREATE TABLE IF NOT EXISTS, aditivo)
function ddl(spec) {
  validarSpec(spec);
  const cols = spec.campos.map((c) => {
    const t = TIPOS[c.t];
    if (c.t === 'list') return `"${c.k}" TEXT[] NOT NULL DEFAULT '{}'`;
    return `"${c.k}" ${t.sql}${c.obrig ? ' NOT NULL' : ''}`;
  });
  const out = [
    `CREATE TABLE IF NOT EXISTS "${spec.nome}" (
      "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text, "lojaId" TEXT NOT NULL,
      ${cols.join(', ')},
      "createdBy" TEXT, "updatedBy" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "${spec.nome}_pkey" PRIMARY KEY ("id"))`,
    `CREATE INDEX IF NOT EXISTS "${spec.nome}_lojaId_idx" ON "${spec.nome}" ("lojaId")`,
  ];
  // campo novo numa tabela que já existe entra sozinho (aditivo)
  for (const c of spec.campos) {
    const t = TIPOS[c.t];
    out.push(c.t === 'list'
      ? `ALTER TABLE "${spec.nome}" ADD COLUMN IF NOT EXISTS "${c.k}" TEXT[] NOT NULL DEFAULT '{}'`
      : `ALTER TABLE "${spec.nome}" ADD COLUMN IF NOT EXISTS "${c.k}" ${t.sql}`);
  }
  if (spec.unico) {
    out.push(`CREATE UNIQUE INDEX IF NOT EXISTS "${spec.nome}_lojaId_${spec.unico.join('_')}_key" ON "${spec.nome}" ("lojaId", ${spec.unico.map((k) => `"${k}"`).join(', ')})`);
  }
  return out;
}

// model do Prisma equivalente (o schema.prisma tem que bater; o teste confere)
function prismaModel(spec) {
  validarSpec(spec);
  const pad = (s, w) => s + ' '.repeat(Math.max(1, w - s.length));
  const lin = [`model ${spec.nome} {`, `  id        String   @id @default(dbgenerated("(gen_random_uuid())::text"))`, `  lojaId    String`];
  for (const c of spec.campos) {
    const t = TIPOS[c.t];
    if (c.t === 'list') { lin.push(`  ${pad(c.k, 9)} String[] @default([])`); continue; }
    const tipo = t.prisma + (c.obrig ? '' : '?');
    lin.push(`  ${pad(c.k, 9)} ${pad(tipo, 8)}${t.db ? ' ' + t.db : ''}`.trimEnd());
  }
  lin.push('  createdBy String?', '  updatedBy String?', '  createdAt DateTime @default(now())', '  updatedAt DateTime @default(now()) @updatedAt', '');
  lin.push('  @@index([lojaId])');
  if (spec.unico) lin.push(`  @@unique([lojaId, ${spec.unico.join(', ')}])`);
  lin.push('}');
  return lin.join('\n');
}

// ---------------------------------------------------------------- leitura do formulário
const vazio = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

function parseNumero(v, rot) {
  const s = String(v).trim().replace(/\s/g, '');
  // aceita 1.234,56 e 1234.56
  const norm = /,/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s;
  if (!/^-?\d+(\.\d+)?$/.test(norm)) throw new Invalido(rot + ': número inválido');
  return Number(norm);
}

function lerCampo(c, v) {
  const rot = c.rot || c.k;
  if (c.t === 'list') {
    const arr = Array.isArray(v) ? v : (vazio(v) ? [] : String(v).split(/[,;\n]/));
    const out = arr.map((x) => String(x).trim()).filter(Boolean).slice(0, 200);
    if (c.ops) for (const x of out) if (!c.ops.some((o) => o[0] === x)) throw new Invalido(rot + ': opção inválida');
    return out;
  }
  if (vazio(v)) {
    if (c.obrig) throw new Invalido(rot + ': obrigatório');
    return null;
  }
  switch (c.t) {
    case 'int': {
      const x = parseNumero(v, rot);
      if (!Number.isInteger(x)) throw new Invalido(rot + ': use número inteiro');
      if (c.min != null && x < c.min) throw new Invalido(rot + ': mínimo ' + c.min);
      if (c.max != null && x > c.max) throw new Invalido(rot + ': máximo ' + c.max);
      return x;
    }
    case 'brl': case 'num': case 'pct': {
      const x = parseNumero(v, rot);
      if (c.min != null && x < c.min) throw new Invalido(rot + ': mínimo ' + c.min);
      if (c.max != null && x > c.max) throw new Invalido(rot + ': máximo ' + c.max);
      if (c.t === 'brl') return Math.round(x * 100) / 100;
      return x;
    }
    case 'date': {
      const s = String(v).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(new Date(s + 'T12:00:00Z').getTime())) throw new Invalido(rot + ': data inválida');
      return s;
    }
    case 'datetime': {
      const s = String(v).trim().replace('T', ' ').slice(0, 16);
      if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(s)) throw new Invalido(rot + ': data e hora inválidas');
      return s;
    }
    case 'month': {
      const s = String(v).trim();
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) throw new Invalido(rot + ': mês inválido (AAAA-MM)');
      return s;
    }
    case 'time': {
      const m = /^(\d{1,2}):(\d{2})$/.exec(String(v).trim());
      if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new Invalido(rot + ': horário inválido (HH:MM)');
      return String(m[1]).padStart(2, '0') + ':' + m[2];
    }
    case 'bool': {
      const s = String(v).trim().toLowerCase();
      if (v === true || ['sim', 's', 'true', '1'].includes(s)) return true;
      if (v === false || ['nao', 'não', 'n', 'false', '0'].includes(s)) return false;
      throw new Invalido(rot + ': responda sim ou não');
    }
    case 'enum': {
      const s = String(v).trim();
      if (!c.ops.some((o) => o[0] === s)) throw new Invalido(rot + ': opção inválida');
      return s;
    }
    case 'foto': {
      const s = String(v).trim();
      if (!/^\/media\/[A-Za-z0-9._-]+$/.test(s) && !/^https:\/\/[^\s"'<>]+$/.test(s)) throw new Invalido(rot + ': foto inválida');
      return s;
    }
    default: {
      const s = String(v).trim();
      return s.slice(0, c.t === 'longtext' ? 4000 : (c.max || 300));
    }
  }
}

function lerRegistro(spec, body) {
  const b = body || {};
  const out = {};
  for (const c of spec.campos) out[c.k] = lerCampo(c, b[c.k]);
  if (spec.validar) {
    const erro = spec.validar(out);
    if (erro) throw new Invalido(erro);
  }
  return out;
}

// ---------------------------------------------------------------- gravação
function lojaDoRegistro(spec, lojaId) { return spec.rede ? REDE : lojaId; }

async function criar(db, spec, lojaId, body, quem) {
  const reg = lerRegistro(spec, body);
  const ks = Object.keys(reg);
  const vals = ks.map((k) => reg[k]);
  const casts = ks.map((k, i) => `$${i + 3}${TIPOS[spec.campos.find((c) => c.k === k).t].cast}`);
  let sql = `INSERT INTO "${spec.nome}" ("lojaId", "createdBy", "updatedBy", ${ks.map((k) => `"${k}"`).join(', ')})
    VALUES ($1, $2, $2, ${casts.join(', ')})`;
  if (spec.unico) {
    const set = ks.filter((k) => !spec.unico.includes(k)).map((k) => `"${k}" = EXCLUDED."${k}"`);
    sql += ` ON CONFLICT ("lojaId", ${spec.unico.map((k) => `"${k}"`).join(', ')}) DO UPDATE SET ${set.concat(['"updatedBy" = EXCLUDED."updatedBy"', '"updatedAt" = CURRENT_TIMESTAMP']).join(', ')}`;
  }
  sql += ' RETURNING "id"';
  const rows = await db.$queryRawUnsafe(sql, lojaDoRegistro(spec, lojaId), quem || null, ...vals);
  return { id: rows[0] && rows[0].id };
}

async function atualizar(db, spec, lojaId, id, body, quem) {
  const reg = lerRegistro(spec, body);
  const ks = Object.keys(reg);
  const sets = ks.map((k, i) => `"${k}" = $${i + 4}${TIPOS[spec.campos.find((c) => c.k === k).t].cast}`);
  const n = await db.$executeRawUnsafe(
    `UPDATE "${spec.nome}" SET ${sets.join(', ')}, "updatedBy" = $3, "updatedAt" = CURRENT_TIMESTAMP WHERE "id" = $1 AND "lojaId" = $2`,
    String(id), lojaDoRegistro(spec, lojaId), quem || null, ...ks.map((k) => reg[k]));
  if (!n) { const e = new Error('registro não encontrado'); e.status = 404; throw e; }
  return { ok: true };
}

async function remover(db, spec, lojaId, id) {
  const n = await db.$executeRawUnsafe(`DELETE FROM "${spec.nome}" WHERE "id" = $1 AND "lojaId" = $2`, String(id), lojaDoRegistro(spec, lojaId));
  return { removido: Number(n) || 0 };
}

// linha do banco → objeto limpo (Decimal vira Number, data vira AAAA-MM-DD)
function normalizar(spec, row) {
  const o = { id: row.id, registradoPor: row.updatedBy || row.createdBy || null, registradoEm: row.updatedAt ? new Date(row.updatedAt).toISOString() : null };
  for (const c of spec.campos) {
    const v = row[c.k];
    if (v === null || v === undefined) { o[c.k] = c.t === 'list' ? [] : null; continue; }
    if (['brl', 'num', 'pct', 'int'].includes(c.t)) o[c.k] = Number(v);
    else if (c.t === 'date') o[c.k] = v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);
    else if (c.t === 'datetime') o[c.k] = (v instanceof Date ? v.toISOString() : String(v)).replace(' ', 'T').slice(0, 16);
    else o[c.k] = v;
  }
  return o;
}

async function listar(db, spec, lojaId) {
  const ordem = spec.ordem || '"createdAt" DESC';
  const rows = await db.$queryRawUnsafe(`SELECT * FROM "${spec.nome}" WHERE "lojaId" = $1 ORDER BY ${ordem} LIMIT ${spec.limite || 500}`, lojaDoRegistro(spec, lojaId));
  return rows.map((r) => normalizar(spec, r));
}

// metadados do formulário que a tela desenha
function formMeta(spec) {
  return {
    tabela: spec.nome, titulo: spec.titulo, item: spec.item, rede: !!spec.rede, unico: spec.unico || null, ajuda: spec.ajuda || null,
    campos: spec.campos.map((c) => ({ k: c.k, t: c.t, rot: c.rot || c.k, obrig: !!c.obrig, ops: c.ops || null, ajuda: c.ajuda || null, padrao: c.padrao == null ? null : c.padrao })),
  };
}

module.exports = { REDE, TIPOS, Invalido, ddl, prismaModel, lerCampo, lerRegistro, criar, atualizar, remover, listar, normalizar, formMeta, validarSpec };
