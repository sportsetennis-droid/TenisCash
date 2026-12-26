// Avaliação de ponto (seção 15) — banco e montagem da tela.
// Tabelas aditivas criadas no boot (o deploy não roda db push); os modelos também estão em prisma/schema.prisma.
// Vazio = NULL, nunca 0. Cálculo é feito na consulta: nada calculado é gravado.
'use strict';

const calc = require('./avaliacaoPontoCalc');
const textos = require('./avaliacaoPontoTextos');

const AUD = `"createdBy" TEXT, "updatedBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP`;
const ID = `"id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text, "lojaId" TEXT NOT NULL`;

const DDL = [
  `CREATE TABLE IF NOT EXISTS "PontoArea" (${ID},
    "primariaBairros" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[], "primariaTempoMax" INTEGER,
    "secundariaBairros" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[], "secundariaTempoMax" INTEGER,
    "terciariaBairros" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[], "terciariaTempoMax" INTEGER,
    "populacaoPrimaria" INTEGER, "populacaoFonte" TEXT, "revisadoEm" DATE, ${AUD})`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "PontoArea_lojaId_key" ON "PontoArea"("lojaId")`,
  `CREATE TABLE IF NOT EXISTS "PontoConcorrente" (${ID}, "nome" TEXT NOT NULL, "tipo" TEXT, "endereco" TEXT, ${AUD})`,
  `CREATE INDEX IF NOT EXISTS "PontoConcorrente_lojaId_idx" ON "PontoConcorrente"("lojaId")`,
  `CREATE TABLE IF NOT EXISTS "PontoMixLoja" (${ID}, "nome" TEXT NOT NULL, "tipo" TEXT, ${AUD})`,
  `CREATE INDEX IF NOT EXISTS "PontoMixLoja_lojaId_idx" ON "PontoMixLoja"("lojaId")`,
  `CREATE TABLE IF NOT EXISTS "PontoContagem" (${ID}, "data" DATE NOT NULL, "horaInicio" TEXT NOT NULL, "horaFim" TEXT NOT NULL,
    "passantes" INTEGER NOT NULL, "entradas" INTEGER, "quemContou" TEXT, "observacao" TEXT, ${AUD})`,
  `CREATE INDEX IF NOT EXISTS "PontoContagem_lojaId_data_idx" ON "PontoContagem"("lojaId", "data")`,
  `CREATE TABLE IF NOT EXISTS "PontoVisibilidade" (${ID}, "pontos" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[], "obstrucoes" TEXT,
    "fotos" JSONB NOT NULL DEFAULT '[]'::jsonb, "revisadoEm" DATE, ${AUD})`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "PontoVisibilidade_lojaId_key" ON "PontoVisibilidade"("lojaId")`,
  `CREATE TABLE IF NOT EXISTS "PontoVizinho" (${ID}, "nome" TEXT NOT NULL, "tipo" TEXT, "posicao" TEXT, "mesmoCliente" TEXT, ${AUD})`,
  `CREATE INDEX IF NOT EXISTS "PontoVizinho_lojaId_idx" ON "PontoVizinho"("lojaId")`,
  // classe do shopping é da loja (uma por loja), guardada junto dos vizinhos
  `CREATE TABLE IF NOT EXISTS "PontoVizinhoLoja" (${ID}, "classeShopping" TEXT, ${AUD})`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "PontoVizinhoLoja_lojaId_key" ON "PontoVizinhoLoja"("lojaId")`,
  `CREATE TABLE IF NOT EXISTS "PontoOcupacaoMensal" (${ID}, "mes" TEXT NOT NULL,
    "aluguel" DECIMAL(14,2), "condominio" DECIMAL(14,2), "fundo" DECIMAL(14,2), "outros" DECIMAL(14,2), "venda" DECIMAL(14,2), ${AUD})`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "PontoOcupacaoMensal_lojaId_mes_key" ON "PontoOcupacaoMensal"("lojaId", "mes")`,
  `CREATE TABLE IF NOT EXISTS "PontoConferencia" (${ID}, "dataAbertura" DATE, "vendaPrevistaMes" DECIMAL(14,2), ${AUD})`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "PontoConferencia_lojaId_key" ON "PontoConferencia"("lojaId")`,
  // seção 18, item 7: eixo do raio (histórico; vale o registro mais recente)
  `CREATE TABLE IF NOT EXISTS "PontoEixoRaio" (${ID}, "eixoPrincipal" TEXT NOT NULL, "eixoSecundario" TEXT, "motivo" TEXT, "data" DATE NOT NULL, ${AUD})`,
  `CREATE INDEX IF NOT EXISTS "PontoEixoRaio_lojaId_idx" ON "PontoEixoRaio"("lojaId")`,
];

async function ensureSchema(prisma) {
  for (const sql of DDL) await prisma.$executeRawUnsafe(sql);
}

class Invalido extends Error { constructor(m) { super(m); this.status = 400; } }

// ---------------------------------------------------------------- validação
const txt = (v, max = 300) => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
};
function inteiro(v, nome, { obrig = false } = {}) {
  if (!calc.has(v)) { if (obrig) throw new Invalido(nome + ' é obrigatório'); return null; }
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0) throw new Invalido(nome + ' inválido');
  return n;
}
function dinheiro(v, nome) {
  if (!calc.has(v)) return null;
  const n = Number(String(v).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) throw new Invalido(nome + ' inválido');
  return Math.round(n * 100) / 100;
}
function data(v, nome, { obrig = false } = {}) {
  if (!calc.has(v)) { if (obrig) throw new Invalido(nome + ' é obrigatória'); return null; }
  const s = String(v).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(new Date(s + 'T12:00:00Z').getTime())) throw new Invalido(nome + ' inválida');
  return s;
}
function bairros(v) {
  const l = Array.isArray(v) ? v : String(v || '').split(/[,;\n]/);
  return [...new Set(l.map((b) => String(b).trim()).filter(Boolean))].slice(0, 80).map((b) => b.slice(0, 80));
}
function opcao(v, lista, nome) {
  if (!calc.has(v)) return null;
  if (!lista.some(([k]) => k === v)) throw new Invalido(nome + ' inválido');
  return v;
}

async function loja(prisma, lojaId) {
  const l = await prisma.store.findUnique({ where: { id: String(lojaId || '') }, select: { id: true, code: true, name: true, mall: true } });
  if (!l) throw new Invalido('loja inválida');
  return l;
}

async function lojas(prisma) {
  return prisma.store.findMany({ where: { active: true }, select: { id: true, code: true, name: true, mall: true }, orderBy: { code: 'asc' } });
}

// ---------------------------------------------------------------- registros únicos por loja
async function upsertUnico(prisma, tabela, lojaId, campos, quem) {
  const nomes = Object.keys(campos);
  const vals = nomes.map((k) => campos[k]);
  const cols = nomes.map((k) => `"${k}"`).join(', ');
  const CAST = { revisadoEm: '::date', dataAbertura: '::date' };
  const ph = nomes.map((k, i) => `$${i + 3}${CAST[k] || ''}`).join(', ');
  const set = nomes.map((k, i) => `"${k}" = $${i + 3}${CAST[k] || ''}`).join(', ');
  await prisma.$executeRawUnsafe(
    `INSERT INTO "${tabela}" ("lojaId", "createdBy", "updatedBy", ${cols}) VALUES ($1, $2, $2, ${ph})
     ON CONFLICT ("lojaId") DO UPDATE SET ${set}, "updatedBy" = $2, "updatedAt" = CURRENT_TIMESTAMP`,
    lojaId, quem, ...vals);
}

async function salvarArea(prisma, lojaId, b, quem) {
  await loja(prisma, lojaId);
  await upsertUnico(prisma, 'PontoArea', lojaId, {
    primariaBairros: bairros(b.primariaBairros), primariaTempoMax: inteiro(b.primariaTempoMax, 'tempo da área primária'),
    secundariaBairros: bairros(b.secundariaBairros), secundariaTempoMax: inteiro(b.secundariaTempoMax, 'tempo da área secundária'),
    terciariaBairros: bairros(b.terciariaBairros), terciariaTempoMax: inteiro(b.terciariaTempoMax, 'tempo da área terciária'),
    populacaoPrimaria: inteiro(b.populacaoPrimaria, 'população'), populacaoFonte: txt(b.populacaoFonte),
    revisadoEm: data(b.revisadoEm, 'data da revisão'),
  }, quem);
}
async function salvarVisibilidade(prisma, lojaId, b, quem) {
  await loja(prisma, lojaId);
  const pontos = (Array.isArray(b.pontos) ? b.pontos : []).filter((p) => textos.PONTOS_VISAO.some(([k]) => k === p));
  await upsertUnico(prisma, 'PontoVisibilidade', lojaId, {
    pontos: [...new Set(pontos)], obstrucoes: txt(b.obstrucoes, 1000), revisadoEm: data(b.revisadoEm, 'data da revisão'),
  }, quem);
}
async function salvarClasseShopping(prisma, lojaId, b, quem) {
  await loja(prisma, lojaId);
  await upsertUnico(prisma, 'PontoVizinhoLoja', lojaId, { classeShopping: txt(b.classeShopping) }, quem);
}
async function salvarConferencia(prisma, lojaId, b, quem) {
  await loja(prisma, lojaId);
  await upsertUnico(prisma, 'PontoConferencia', lojaId, {
    dataAbertura: data(b.dataAbertura, 'data de abertura'), vendaPrevistaMes: dinheiro(b.vendaPrevistaMes, 'venda prevista'),
  }, quem);
}

async function adicionarFoto(prisma, lojaId, ponto, url, quem) {
  await loja(prisma, lojaId);
  if (!textos.PONTOS_VISAO.some(([k]) => k === ponto)) throw new Invalido('ponto de visão inválido');
  const foto = JSON.stringify([{ ponto, url, por: quem, em: new Date().toISOString() }]);
  await prisma.$executeRawUnsafe(
    `INSERT INTO "PontoVisibilidade" ("lojaId", "createdBy", "updatedBy", "fotos") VALUES ($1, $2, $2, $3::jsonb)
     ON CONFLICT ("lojaId") DO UPDATE SET "fotos" = "PontoVisibilidade"."fotos" || $3::jsonb, "updatedBy" = $2, "updatedAt" = CURRENT_TIMESTAMP`,
    lojaId, quem, foto);
}
async function removerFoto(prisma, lojaId, url, quem) {
  await prisma.$executeRawUnsafe(
    `UPDATE "PontoVisibilidade" SET "fotos" = COALESCE((SELECT jsonb_agg(f) FROM jsonb_array_elements("fotos") f WHERE f->>'url' <> $2), '[]'::jsonb),
       "updatedBy" = $3, "updatedAt" = CURRENT_TIMESTAMP WHERE "lojaId" = $1`, lojaId, String(url || ''), quem);
}

// ---------------------------------------------------------------- listas (várias linhas por loja)
const LISTAS = {
  concorrentes: {
    tabela: 'PontoConcorrente',
    campos: (b) => ({ nome: txt(b.nome) || (() => { throw new Invalido('nome é obrigatório'); })(), tipo: txt(b.tipo), endereco: txt(b.endereco) }),
  },
  mix: {
    tabela: 'PontoMixLoja',
    campos: (b) => ({ nome: txt(b.nome) || (() => { throw new Invalido('nome é obrigatório'); })(), tipo: txt(b.tipo) }),
  },
  vizinhos: {
    tabela: 'PontoVizinho',
    campos: (b) => ({
      nome: txt(b.nome) || (() => { throw new Invalido('nome é obrigatório'); })(), tipo: txt(b.tipo),
      posicao: opcao(b.posicao, textos.POSICOES, 'posição'), mesmoCliente: opcao(b.mesmoCliente, textos.MESMO_CLIENTE, 'traz o mesmo cliente'),
    }),
  },
  eixoRaio: {
    tabela: 'PontoEixoRaio',
    campos: (b) => {
      const c = {
        eixoPrincipal: opcao(b.eixoPrincipal, textos.EIXOS, 'eixo principal do raio'), eixoSecundario: opcao(b.eixoSecundario, textos.EIXOS, 'segundo eixo'),
        motivo: txt(b.motivo, 2000), data: data(b.data, 'data', { obrig: true }),
      };
      if (!c.eixoPrincipal) throw new Invalido('eixo principal do raio é obrigatório');
      if (c.eixoSecundario && c.eixoSecundario === c.eixoPrincipal) throw new Invalido('o segundo eixo tem que ser diferente do principal');
      return c;
    },
  },
  contagens: {
    tabela: 'PontoContagem',
    campos: (b) => {
      const c = {
        data: data(b.data, 'data', { obrig: true }), horaInicio: txt(b.horaInicio, 5), horaFim: txt(b.horaFim, 5),
        passantes: inteiro(b.passantes, 'pessoas que passaram', { obrig: true }), entradas: inteiro(b.entradas, 'pessoas que entraram'),
        quemContou: txt(b.quemContou), observacao: txt(b.observacao, 1000),
      };
      if (calc.horas(c) == null) throw new Invalido('horário inválido: a hora de fim tem que ser depois da de início (HH:MM)');
      if (c.entradas != null && c.entradas > c.passantes) throw new Invalido('entraram mais pessoas do que passaram');
      return c;
    },
  },
};

async function adicionar(prisma, lojaId, lista, b, quem) {
  const def = LISTAS[lista];
  if (!def) throw new Invalido('lista inválida');
  await loja(prisma, lojaId);
  const campos = def.campos(b || {});
  const nomes = Object.keys(campos);
  const casts = { data: '::date' };
  const rows = await prisma.$queryRawUnsafe(
    `INSERT INTO "${def.tabela}" ("lojaId", "createdBy", "updatedBy", ${nomes.map((k) => `"${k}"`).join(', ')})
     VALUES ($1, $2, $2, ${nomes.map((k, i) => `$${i + 3}${casts[k] || ''}`).join(', ')}) RETURNING "id"`,
    lojaId, quem, ...nomes.map((k) => campos[k]));
  return rows[0];
}
async function remover(prisma, lojaId, lista, id) {
  const def = LISTAS[lista];
  if (!def) throw new Invalido('lista inválida');
  const n = await prisma.$executeRawUnsafe(`DELETE FROM "${def.tabela}" WHERE "id" = $1 AND "lojaId" = $2`, String(id), lojaId);
  return { removido: n };
}

// ocupação: um registro por mês; tudo vazio apaga o mês
async function salvarOcupacao(prisma, lojaId, b, quem) {
  await loja(prisma, lojaId);
  const mes = String(b.mes || '');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) throw new Invalido('mês inválido (AAAA-MM)');
  const v = {
    aluguel: dinheiro(b.aluguel, 'aluguel'), condominio: dinheiro(b.condominio, 'condomínio'), fundo: dinheiro(b.fundo, 'fundo de promoção'),
    outros: dinheiro(b.outros, 'outros encargos'), venda: dinheiro(b.venda, 'venda do mês'),
  };
  if (Object.values(v).every((x) => x == null)) {
    await prisma.$executeRawUnsafe(`DELETE FROM "PontoOcupacaoMensal" WHERE "lojaId" = $1 AND "mes" = $2`, lojaId, mes);
    return { apagado: true };
  }
  await prisma.$executeRawUnsafe(
    `INSERT INTO "PontoOcupacaoMensal" ("lojaId", "mes", "aluguel", "condominio", "fundo", "outros", "venda", "createdBy", "updatedBy")
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
     ON CONFLICT ("lojaId", "mes") DO UPDATE SET "aluguel" = $3, "condominio" = $4, "fundo" = $5, "outros" = $6, "venda" = $7,
       "updatedBy" = $8, "updatedAt" = CURRENT_TIMESTAMP`,
    lojaId, mes, v.aluguel, v.condominio, v.fundo, v.outros, v.venda, quem);
  return { ok: true };
}

// ---------------------------------------------------------------- leitura
const numOrNull = (v) => (v === null || v === undefined ? null : Number(v));
const dia = (v) => (v == null ? null : (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10)));

function mesAtualFortaleza(now = new Date()) {
  return new Date(now.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 7);
}

// venda do TenisCash por mês (mesma regra da premissa: só venda concluída, mês no fuso de Fortaleza)
async function vendasPorMes(prisma, lojaId) {
  const rows = await prisma.$queryRawUnsafe(
    `SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Fortaleza', 'YYYY-MM') mes, SUM("totalAmount") total
     FROM "Sale" WHERE "status" = 'completed' AND "storeId" = $1 GROUP BY 1`, lojaId);
  const m = {};
  for (const r of rows) m[r.mes] = Math.round(Number(r.total) * 100) / 100;
  return m;
}

async function painel(prisma, lojaId, { now } = {}) {
  const l = await loja(prisma, lojaId);
  const q = (sql) => prisma.$queryRawUnsafe(sql, lojaId);
  const [area, conc, mix, cont, vis, viz, vizLoja, ocup, conf, vendas, raio] = await Promise.all([
    q(`SELECT * FROM "PontoArea" WHERE "lojaId" = $1`),
    q(`SELECT * FROM "PontoConcorrente" WHERE "lojaId" = $1 ORDER BY "createdAt"`),
    q(`SELECT * FROM "PontoMixLoja" WHERE "lojaId" = $1 ORDER BY "createdAt"`),
    q(`SELECT * FROM "PontoContagem" WHERE "lojaId" = $1 ORDER BY "data" DESC, "horaInicio" DESC`),
    q(`SELECT * FROM "PontoVisibilidade" WHERE "lojaId" = $1`),
    q(`SELECT * FROM "PontoVizinho" WHERE "lojaId" = $1 ORDER BY "createdAt"`),
    q(`SELECT * FROM "PontoVizinhoLoja" WHERE "lojaId" = $1`),
    q(`SELECT * FROM "PontoOcupacaoMensal" WHERE "lojaId" = $1 ORDER BY "mes" DESC`),
    q(`SELECT * FROM "PontoConferencia" WHERE "lojaId" = $1`),
    vendasPorMes(prisma, lojaId),
    q(`SELECT * FROM "PontoEixoRaio" WHERE "lojaId" = $1 ORDER BY "data" DESC, "createdAt" DESC`).catch(() => []),
  ]);
  return montar({ loja: l, area: area[0], conc, mix, cont, vis: vis[0], viz, vizLoja: vizLoja[0], ocup, conf: conf[0], vendas, raio, mesAtual: mesAtualFortaleza(now) });
}

// montagem pura (testável sem banco)
function montar({ loja: l, area, conc = [], mix = [], cont = [], vis, viz = [], vizLoja, ocup = [], conf, vendas = {}, raio = [], mesAtual }) {
  const contagens = cont.map((c) => ({
    id: c.id, data: dia(c.data), horaInicio: c.horaInicio, horaFim: c.horaFim, passantes: numOrNull(c.passantes),
    entradas: numOrNull(c.entradas), quemContou: c.quemContou, observacao: c.observacao, registradoPor: c.createdBy,
  }));
  const ocupacao = ocup.map((o) => ({ mes: o.mes, aluguel: numOrNull(o.aluguel), condominio: numOrNull(o.condominio), fundo: numOrNull(o.fundo), outros: numOrNull(o.outros), venda: numOrNull(o.venda), registradoPor: o.updatedBy || o.createdBy }));
  const vendaSistema = (mes) => (vendas[mes] == null ? null : vendas[mes]);
  const ocupMes = {};
  for (const o of ocupacao) ocupMes[o.mes] = o;
  // venda real do mês: a do item 6 (correção manual) vence; senão a do TenisCash
  const vendaReal = (mes) => (ocupMes[mes] && ocupMes[mes].venda != null ? ocupMes[mes].venda : vendaSistema(mes));
  const areaOut = area ? {
    primariaBairros: area.primariaBairros || [], primariaTempoMax: numOrNull(area.primariaTempoMax),
    secundariaBairros: area.secundariaBairros || [], secundariaTempoMax: numOrNull(area.secundariaTempoMax),
    terciariaBairros: area.terciariaBairros || [], terciariaTempoMax: numOrNull(area.terciariaTempoMax),
    populacaoPrimaria: numOrNull(area.populacaoPrimaria), populacaoFonte: area.populacaoFonte, revisadoEm: dia(area.revisadoEm),
    registradoPor: area.updatedBy || area.createdBy,
  } : null;
  const visOut = vis ? { pontos: vis.pontos || [], obstrucoes: vis.obstrucoes, fotos: vis.fotos || [], revisadoEm: dia(vis.revisadoEm), registradoPor: vis.updatedBy || vis.createdBy } : null;
  const vizinhos = viz.map((v) => ({ id: v.id, nome: v.nome, tipo: v.tipo, posicao: v.posicao, mesmoCliente: v.mesmoCliente }));
  const confOut = conf ? { dataAbertura: dia(conf.dataAbertura), vendaPrevistaMes: numOrNull(conf.vendaPrevistaMes), registradoPor: conf.updatedBy || conf.createdBy } : null;
  const eixoRaio = raio.map((r) => ({ id: r.id, eixoPrincipal: r.eixoPrincipal, eixoSecundario: r.eixoSecundario, motivo: r.motivo, data: dia(r.data), registradoPor: r.updatedBy || r.createdBy }));
  const dados = { area: areaOut, concorrentes: conc, contagens, visibilidade: visOut, vizinhos, ocupacao, conferencia: confOut, eixoRaio, vendaSistema, vendaReal, mesAtual };

  return {
    loja: l,
    mesAtual,
    resumo: calc.resumo(dados),
    textos: textos.ITENS,
    opcoes: { pontosVisao: textos.PONTOS_VISAO, posicoes: textos.POSICOES, mesmoCliente: textos.MESMO_CLIENTE, eixos: textos.EIXOS },
    fontes: textos.fontes(),
    area: { registro: areaOut, concorrentes: conc.map((c) => ({ id: c.id, nome: c.nome, tipo: c.tipo, endereco: c.endereco })), mix: mix.map((m) => ({ id: m.id, nome: m.nome, tipo: m.tipo })) },
    fluxo: { contagens, situacao: calc.fluxo(contagens), aviso: calc.AVISO_SEMANAS },
    visibilidade: { registro: visOut },
    vizinhos: {
      lista: vizinhos, classeShopping: vizLoja ? vizLoja.classeShopping : null,
      situacao: vizinhos.length ? { total: vizinhos.length, mesmoCliente: vizinhos.filter((v) => v.mesmoCliente === 'sim').length } : null,
    },
    captura: { situacao: calc.captura(contagens) },
    ocupacao: {
      meses: ocupacao.map((o) => calc.ocupacao(o, vendaSistema(o.mes))),
      registros: ocupacao,
      vendaSistema: vendas,
    },
    conferencia: { registro: confOut, situacao: calc.conferencia(confOut, vendaReal, mesAtual) },
    eixoRaio: { lista: eixoRaio, atual: eixoRaio[0] || null },
  };
}

module.exports = {
  DDL, ensureSchema, Invalido, lojas, painel, montar, vendasPorMes, mesAtualFortaleza,
  salvarArea, salvarVisibilidade, salvarClasseShopping, salvarConferencia, salvarOcupacao,
  adicionar, remover, adicionarFoto, removerFoto, LISTAS,
};
