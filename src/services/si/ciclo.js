'use strict';
// O CICLO da Super Inteligência: treinar → prova → decisão do dono → reserva → publicar → medir (digital e físico)
// → comparar → evoluir. Tudo grava histórico; nada aqui apaga.
const B = require('./banco');
const M = require('./metricas');

const n0 = (v) => (v == null ? 0 : Number(v));
const media = (xs) => { const v = xs.filter((x) => x != null); return v.length ? Math.round(v.reduce((a, b) => a + Number(b), 0) / v.length) : null; };
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);

// ---------- resultado FÍSICO de uma loja num dia ----------
async function fisico(db, c, dia) {
  const ini = B.inicioDia(dia); const fim = B.fimDia(dia);
  const out = { entradasCamera: null, entradasContagem: null, vendas: null, valor: null, comentariosLoja: 0 };
  if (c.lojaId) {
    const v = (await db.$queryRawUnsafe(`SELECT count(*)::int n, COALESCE(sum("totalAmount"), 0)::float v FROM "Sale"
      WHERE "storeId" = $1 AND "createdAt" >= $2 AND "createdAt" < $3 AND lower(COALESCE("status", '')) NOT IN ('canceled', 'cancelled', 'cancelada', 'cancelado')`, c.lojaId, ini, fim).catch(() => []))[0];
    if (v) { out.vendas = v.n; out.valor = Math.round(v.v * 100) / 100; }
    const cam = (await db.$queryRawUnsafe(`SELECT count(*)::int n, COALESCE(sum("entries"), 0)::int e FROM "PeopleCountHourly"
      WHERE "store" = $1 AND "hourStart" >= $2 AND "hourStart" < $3`, c.lojaCode, ini, fim).catch(() => []))[0];
    if (cam && cam.n) out.entradasCamera = cam.e;
    const pc = (await db.$queryRawUnsafe(`SELECT count(*)::int n, sum("entradas")::int e FROM "PontoContagem"
      WHERE "lojaId" IN ($1, $2) AND "data" = $3::date AND "entradas" IS NOT NULL`, c.lojaId, c.lojaCode, dia).catch(() => []))[0];
    if (pc && pc.n) out.entradasContagem = pc.e;
    const si = (await db.$queryRawUnsafe(`SELECT count(*)::int n FROM "SellerInsight" WHERE "storeId" = $1 AND "createdAt" >= $2 AND "createdAt" < $3`, c.lojaId, ini, fim).catch(() => []))[0];
    out.comentariosLoja += si ? si.n : 0;
  }
  const cl = (await db.$queryRawUnsafe(`SELECT count(*)::int n FROM "SiComentarioLoja" WHERE "dia" = $1::date AND ("conta" = $2 OR ($3::text IS NOT NULL AND "lojaId" = $3))`, dia, c.conta, c.lojaId).catch(() => []))[0];
  out.comentariosLoja += cl ? cl.n : 0;
  return out;
}
async function digital(db, conta, dia) {
  const ps = await M.ultimas(db, { desde: B.inicioDia(dia), ate: B.fimDia(dia), conta });
  return { posts: ps.length, alcance: ps.length ? ps.reduce((a, p) => a + n0(p.alcance), 0) : null, interacoes: ps.length ? ps.reduce((a, p) => a + n0(p.interacoes ?? (n0(p.curtidas) + n0(p.comentarios) + n0(p.salvos) + n0(p.compartilhamentos))), 0) : null };
}
async function diaDaConta(db, c, dia) { return { ...(await digital(db, c.conta, dia)), ...(await fisico(db, c, dia)) }; }

// ---------- reserva: aprovadas pelo dono e ainda não publicadas ----------
async function reserva(db) {
  await B.ensureSchema(db);
  const cfg = await B.config(db);
  const rows = await db.$queryRawUnsafe(`SELECT p."id", p."nome", p."marca", p."updatedAt", pp."conta", pp."formato",
      (SELECT i."id" FROM "CriacaoImagem" i WHERE i."pecaId" = p."id" ORDER BY (i."formato" = 'feed') DESC, i."createdAt" DESC LIMIT 1) capa
    FROM "CriacaoPeca" p LEFT JOIN "SiProvaPeca" pp ON pp."pecaId" = p."id" WHERE p."status" = 'aprovada' ORDER BY p."updatedAt" DESC LIMIT 300`);
  const contas = B.CONTAS.map((c) => {
    const pecas = rows.filter((r) => r.conta === c.conta);
    return { conta: c.conta, nome: c.nome, total: pecas.length, baixa: pecas.length < cfg.reservaMinima, pecas };
  });
  return { minima: cfg.reservaMinima, contas, semConta: rows.filter((r) => !r.conta || !B.CONTAS.some((c) => c.conta === r.conta)) };
}

// ---------- o que o histórico ensina (vai na prova do dia) ----------
async function licoes(db, limite = 15) {
  return db.$queryRawUnsafe(`SELECT r."quando", r."texto" fala, r."dados"->>'regra' regra, r."dados"->>'decisao' decisao, p."nome"
    FROM "CriacaoRegistro" r LEFT JOIN "CriacaoPeca" p ON p."id" = r."pecaId"
    WHERE r."tipo" IN ('decisao', 'comentario') ORDER BY r."quando" DESC LIMIT $1`, limite).catch(() => []);
}
async function momentos(db, dias = 60) {
  const ps = (await M.ultimas(db, { desde: new Date(Date.now() - dias * 86400000) })).filter((p) => n0(p.horas) >= 24 && p.tipo !== 'STORY');
  const agrupar = (chave) => {
    const g = new Map();
    for (const p of ps) { const k = chave(p); if (!g.has(k)) g.set(k, []); g.get(k).push(p); }
    return [...g.entries()].map(([k, xs]) => ({ chave: k, posts: xs.length, alcanceMedio: media(xs.map((x) => x.alcance)), interacoesMedia: media(xs.map((x) => x.interacoes)) }))
      .sort((a, b) => n0(b.alcanceMedio) - n0(a.alcanceMedio));
  };
  const faixa = (h) => (h < 9 ? 'madrugada (0-9h)' : h < 12 ? 'manhã (9-12h)' : h < 15 ? 'início da tarde (12-15h)' : h < 18 ? 'fim da tarde (15-18h)' : h < 21 ? 'noite (18-21h)' : 'noite tarde (21-24h)');
  return {
    base: ps.length, aviso: 'Média dos posts com 24 h ou mais (stories fora). Poucos posts = sinal fraco.',
    porHorario: agrupar((p) => faixa(B.horaLocal(p.postadoEm))), porDiaSemana: agrupar((p) => B.diaSemana(p.postadoEm)),
    porTipo: agrupar((p) => p.tipo), porConta: agrupar((p) => p.conta),
  };
}
async function destaques(db, dias = 14) {
  const ps = (await M.ultimas(db, { desde: new Date(Date.now() - dias * 86400000) })).filter((p) => n0(p.horas) >= 24 && p.tipo !== 'STORY');
  const linha = (p) => ({ conta: p.conta, tipo: p.tipo, quando: p.postadoEm, diaSemana: B.diaSemana(p.postadoEm), hora: B.horaLocal(p.postadoEm), alcance: p.alcance, interacoes: p.interacoes, link: p.link, legenda: (p.legenda || '').slice(0, 120), pecaId: p.pecaId });
  const ord = [...ps].sort((a, b) => n0(b.interacoes) - n0(a.interacoes) || n0(b.alcance) - n0(a.alcance));
  return { melhores: ord.slice(0, 5).map(linha), piores: ord.slice(-3).reverse().map(linha) };
}

// ---------- prova do dia ----------
async function abrirProva(db, dia = B.hoje()) {
  await B.ensureSchema(db);
  if (!B.ehDia(dia)) throw B.falha(400, 'Dia inválido.');
  const ja = (await db.$queryRawUnsafe(`SELECT * FROM "SiProva" WHERE "dia" = $1::date ORDER BY "numero" LIMIT 1`, dia))[0];
  if (ja) return ja;
  const cfg = await B.config(db);
  const [res, lic, mom, dest] = await Promise.all([reserva(db), licoes(db), momentos(db), destaques(db)]);
  const situacao = {
    dia, diaSemana: B.diaSemana(B.inicioDia(dia).getTime() + 43200000), campanha: cfg.campanha,
    prioridade: res.contas.filter((c) => c.baixa).map((c) => ({ conta: c.conta, nome: c.nome, reserva: c.total })),
    reserva: res.contas.map((c) => ({ conta: c.conta, total: c.total })),
    licoes: lic.map((l) => ({ quando: l.quando, decisao: l.decisao, fala: l.fala, regra: l.regra, peca: l.nome })),
    melhores: dest.melhores, piores: dest.piores,
    momentos: { porHorario: mom.porHorario.slice(0, 3), porDiaSemana: mom.porDiaSemana.slice(0, 3), porTipo: mom.porTipo, base: mom.base },
    tarefa: `Produzir ${cfg.metaDia} peças para a reserva, começando pelas contas com reserva baixa; usar o que deu mais resultado e não repetir nada reprovado.`,
  };
  await db.$executeRawUnsafe(`INSERT INTO "SiProva" ("id", "dia", "numero", "situacao", "meta") VALUES ($1, $2::date, 1, $3::jsonb, $4) ON CONFLICT ("dia", "numero") DO NOTHING`,
    B.novoId(), dia, JSON.stringify(situacao), cfg.metaDia);
  return (await db.$queryRawUnsafe(`SELECT * FROM "SiProva" WHERE "dia" = $1::date ORDER BY "numero" LIMIT 1`, dia))[0];
}
async function pecasDaProva(db, provaId) {
  return db.$queryRawUnsafe(`SELECT p."id", p."nome", p."marca", p."status", p."updatedAt", pp."conta", pp."formato",
      (SELECT r."texto" FROM "CriacaoRegistro" r WHERE r."pecaId" = p."id" AND r."tipo" = 'decisao' ORDER BY r."quando" DESC LIMIT 1) fala,
      (SELECT r."dados"->>'regra' FROM "CriacaoRegistro" r WHERE r."pecaId" = p."id" AND r."tipo" = 'decisao' ORDER BY r."quando" DESC LIMIT 1) regra,
      (SELECT p2."texto"->>'legenda' FROM "CriacaoPeca" p2 WHERE p2."id" = p."id") legenda,
      COALESCE((SELECT json_agg(json_build_object('id', i."id", 'formato', i."formato") ORDER BY i."createdAt") FROM "CriacaoImagem" i WHERE i."pecaId" = p."id"), '[]') imagens
    FROM "SiProvaPeca" pp JOIN "CriacaoPeca" p ON p."id" = pp."pecaId" WHERE pp."provaId" = $1 ORDER BY pp."criadoEm"`, provaId);
}
function nota(pecas) {
  const ap = pecas.filter((p) => ['aprovada', 'publicada'].includes(p.status)).length;
  const rp = pecas.filter((p) => p.status === 'reprovada').length;
  const pend = pecas.filter((p) => p.status === 'entregue').length;
  return { feitas: pecas.length, aprovadas: ap, reprovadas: rp, aguardando: pend, emProducao: pecas.length - ap - rp - pend, nota: pct(ap, ap + rp) };
}
// A situação é calculada na hora (peça nova pode chegar depois de corrigida); a primeira vez de cada etapa fica gravada.
async function atualizarStatus(db, prova, pecas) {
  const n = nota(pecas);
  const st = n.aguardando > 0 ? 'apresentada' : (n.feitas >= prova.meta && n.emProducao === 0 ? 'corrigida' : 'aberta');
  if (st !== prova.status) {
    await db.$executeRawUnsafe(`UPDATE "SiProva" SET "status" = $2,
      "apresentadaEm" = CASE WHEN $2 IN ('apresentada', 'corrigida') THEN COALESCE("apresentadaEm", NOW()) ELSE "apresentadaEm" END,
      "corrigidaEm" = CASE WHEN $2 = 'corrigida' THEN COALESCE("corrigidaEm", NOW()) ELSE "corrigidaEm" END WHERE "id" = $1`, prova.id, st);
  }
  return st;
}
async function verProva(db, dia = B.hoje()) {
  const prova = await abrirProva(db, dia);
  const pecas = await pecasDaProva(db, prova.id);
  const status = await atualizarStatus(db, prova, pecas);
  // Peças entregues fora da prova também esperam a decisão dele: aparecem juntas para ele julgar num lugar só.
  const soltas = await db.$queryRawUnsafe(`SELECT p."id", p."nome", p."marca", p."status", p."updatedAt",
      COALESCE((SELECT json_agg(json_build_object('id', i."id", 'formato', i."formato") ORDER BY i."createdAt") FROM "CriacaoImagem" i WHERE i."pecaId" = p."id"), '[]') imagens,
      p."texto"->>'legenda' legenda
    FROM "CriacaoPeca" p WHERE p."status" = 'entregue' AND NOT EXISTS (SELECT 1 FROM "SiProvaPeca" pp WHERE pp."pecaId" = p."id") ORDER BY p."updatedAt" DESC LIMIT 30`);
  const res = await reserva(db);
  return { prova: { ...prova, status }, pecas, soltas, nota: nota(pecas), reservaMinima: res.minima, reservaBaixa: res.contas.filter((c) => c.baixa).map((c) => ({ conta: c.conta, nome: c.nome, reserva: c.total })) };
}
async function ligarPeca(db, provaId, b) {
  await B.ensureSchema(db);
  const prova = (await db.$queryRawUnsafe(`SELECT * FROM "SiProva" WHERE "id" = $1`, String(provaId)))[0];
  if (!prova) throw B.falha(404, 'Prova não encontrada.');
  const peca = (await db.$queryRawUnsafe(`SELECT "id" FROM "CriacaoPeca" WHERE "id" = $1`, String(b.pecaId || '')))[0];
  if (!peca) throw B.falha(404, 'Peça não encontrada no registro da criação.');
  const conta = b.conta ? String(b.conta).replace(/^@/, '').toLowerCase() : null;
  if (conta && !B.CONTAS.some((c) => c.conta === conta)) throw B.falha(400, `Conta inválida: ${B.CONTAS.map((c) => c.conta).join(', ')}.`);
  const formato = b.formato ? String(b.formato).slice(0, 20) : null;
  const r = await db.$executeRawUnsafe(`INSERT INTO "SiProvaPeca" ("provaId", "pecaId", "conta", "formato") VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, prova.id, peca.id, conta, formato);
  if (!r) throw B.falha(409, 'Essa peça já está ligada a uma prova.');
  return { ok: true };
}

// ---------- fechamento do dia: grava a linha de cada loja e a linha da evolução ----------
async function fecharDia(db, dia = B.somaDias(B.hoje(), -1)) {
  await B.ensureSchema(db);
  if (!B.ehDia(dia)) throw B.falha(400, 'Dia inválido.');
  const contas = await B.lojasDasContas(db);
  const lojas = [];
  for (const c of contas) {
    const d = await diaDaConta(db, c, dia);
    const antes = await diaDaConta(db, c, B.somaDias(dia, -7));
    lojas.push({ ...c, ...d, antes });
    await db.$executeRawUnsafe(`INSERT INTO "SiDiaLoja" ("dia", "conta", "lojaId", "lojaNome", "posts", "alcance", "interacoes", "entradasCamera", "entradasContagem", "vendas", "valor", "comentariosLoja", "comparacao")
      VALUES ($1::date, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb) ON CONFLICT ("dia", "conta") DO NOTHING`,
    dia, c.conta, c.lojaId, c.loja, d.posts, d.alcance, d.interacoes, d.entradasCamera, d.entradasContagem, d.vendas, d.valor, d.comentariosLoja,
    JSON.stringify({ semanaPassada: B.somaDias(dia, -7), ...antes }));
  }
  const ja = (await db.$queryRawUnsafe(`SELECT 1 FROM "SiEvolucao" WHERE "dia" = $1::date`, dia))[0];
  if (ja) return { dia, gravado: false, motivo: 'O dia já estava fechado (o histórico não muda).' };
  const prova = (await db.$queryRawUnsafe(`SELECT * FROM "SiProva" WHERE "dia" = $1::date ORDER BY "numero" LIMIT 1`, dia))[0];
  const nt = prova ? nota(await pecasDaProva(db, prova.id)) : null;
  const tot = (await db.$queryRawUnsafe(`SELECT count(*) FILTER (WHERE "dados"->>'decisao' = 'aprovada')::int ap, count(*) FILTER (WHERE "dados"->>'decisao' = 'reprovada')::int rp
    FROM "CriacaoRegistro" WHERE "tipo" = 'decisao' AND "quando" < $1`, B.fimDia(dia)))[0];
  const licDia = await db.$queryRawUnsafe(`SELECT r."texto" fala, r."dados"->>'regra' regra, r."dados"->>'decisao' decisao FROM "CriacaoRegistro" r
    WHERE r."tipo" IN ('decisao', 'comentario') AND r."quando" >= $1 AND r."quando" < $2 ORDER BY r."quando"`, B.inicioDia(dia), B.fimDia(dia));
  const res = await reserva(db);
  const soma = (k, arr = lojas) => { const v = arr.map((l) => l[k]).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + Number(b), 0) : null; };
  const antesL = lojas.map((l) => l.antes);
  const dados = {
    dia, diaSemana: B.diaSemana(B.inicioDia(dia).getTime() + 43200000),
    treino: nt, provaStatus: prova ? prova.status : null,
    acumulado: { aprovadas: tot.ap, reprovadas: tot.rp, taxa: pct(tot.ap, tot.ap + tot.rp) },
    reserva: Object.fromEntries(res.contas.map((c) => [c.conta, c.total])),
    digital: { posts: soma('posts'), alcance: soma('alcance'), interacoes: soma('interacoes') },
    fisico: { entradasCamera: soma('entradasCamera'), entradasContagem: soma('entradasContagem'), vendas: soma('vendas'), valor: soma('valor'), comentariosLoja: soma('comentariosLoja') },
    semanaPassada: { posts: soma('posts', antesL), alcance: soma('alcance', antesL), vendas: soma('vendas', antesL), valor: soma('valor', antesL), entradasCamera: soma('entradasCamera', antesL) },
    lojas: lojas.map((l) => ({ conta: l.conta, loja: l.loja, posts: l.posts, alcance: l.alcance, vendas: l.vendas, valor: l.valor, entradasCamera: l.entradasCamera })),
    licoes: licDia,
    aviso: 'Venda e entrada na loja junto com post é indicador, não prova: outras coisas mudam no mesmo dia.',
  };
  await db.$executeRawUnsafe(`INSERT INTO "SiEvolucao" ("dia", "dados") VALUES ($1::date, $2::jsonb) ON CONFLICT ("dia") DO NOTHING`, dia, JSON.stringify(dados));
  return { dia, gravado: true, dados };
}

async function evolucao(db, limite = 90) {
  await B.ensureSchema(db);
  const rows = await db.$queryRawUnsafe(`SELECT "dia"::text dia, "dados", "criadoEm" FROM "SiEvolucao" ORDER BY "dia" DESC LIMIT $1`, Math.min(365, Number(limite) || 90));
  return { dias: rows, momentos: await momentos(db) };
}

async function resultados(db, { dias = 30 } = {}) {
  const ps = await M.ultimas(db, { desde: new Date(Date.now() - Math.min(120, dias) * 86400000) });
  const mk = await M.marcos(db, ps.map((p) => p.mediaId));
  const ids = [...new Set(ps.map((p) => p.pecaId).filter(Boolean))];
  const pecas = new Map((ids.length ? await db.$queryRawUnsafe(`SELECT "id", "nome", "status" FROM "CriacaoPeca" WHERE "id" = ANY($1::text[])`, ids) : []).map((p) => [p.id, p]));
  const dl = await db.$queryRawUnsafe(`SELECT "dia"::text dia, "conta", "vendas", "valor", "entradasCamera", "comparacao" FROM "SiDiaLoja" WHERE "dia" >= $1::date`, B.somaDias(B.hoje(), -Math.min(120, dias) - 1));
  const fis = new Map(dl.map((d) => [`${d.dia}|${d.conta}`, d]));
  return {
    aviso: 'Números do Instagram guardados a cada 3 h; loja = vendas e entradas do dia do post comparadas com o mesmo dia da semana anterior (indicador, não prova).',
    posts: ps.sort((a, b) => new Date(b.postadoEm) - new Date(a.postadoEm)).map((p) => {
      const dia = B.hoje(new Date(p.postadoEm));
      const f = fis.get(`${dia}|${p.conta}`) || null;
      return {
        mediaId: p.mediaId, conta: p.conta, tipo: p.tipo, postadoEm: p.postadoEm, diaSemana: B.diaSemana(p.postadoEm), hora: B.horaLocal(p.postadoEm), link: p.link, legenda: p.legenda,
        agora: { horas: Number(p.horas), alcance: p.alcance, views: p.views, curtidas: p.curtidas, comentarios: p.comentarios, salvos: p.salvos, compartilhamentos: p.compartilhamentos, interacoes: p.interacoes, respostas: p.respostas },
        marcos: mk.get(p.mediaId) || {}, peca: p.pecaId ? pecas.get(p.pecaId) || { id: p.pecaId } : null,
        loja: f ? { dia, vendas: f.vendas, valor: f.valor, entradasCamera: f.entradasCamera, semanaPassada: f.comparacao } : null,
      };
    }),
  };
}

async function comentarioLoja(db, b, quem) {
  await B.ensureSchema(db);
  const texto = String(b.texto || '').trim();
  if (!texto) throw B.falha(400, 'Escreva o que o cliente comentou.');
  if (texto.length > 1000) throw B.falha(400, 'Comentário passou de 1000 letras.');
  const conta = String(b.conta || '').replace(/^@/, '').toLowerCase();
  const contas = await B.lojasDasContas(db);
  const c = contas.find((x) => x.conta === conta);
  if (!c) throw B.falha(400, 'Escolha a loja.');
  if (!quem.admin && c.lojaId && !(quem.lojas || []).includes(c.lojaId)) throw B.falha(403, 'Só da sua loja.');
  const reacao = ['gostou', 'veio pelo post', 'perguntou do produto', 'reclamou', 'outro'].includes(b.reacao) ? b.reacao : null;
  const id = B.novoId();
  await db.$executeRawUnsafe(`INSERT INTO "SiComentarioLoja" ("id", "lojaId", "conta", "dia", "texto", "pecaId", "link", "reacao", "autorId", "autorNome")
    VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8, $9, $10)`, id, c.lojaId, c.conta, B.hoje(), texto, b.pecaId ? String(b.pecaId).slice(0, 40) : null,
  b.link ? String(b.link).slice(0, 300) : null, reacao, quem.id || null, quem.nome || null);
  return { ok: true, id };
}
async function comentarios(db, dias = 30) {
  await B.ensureSchema(db);
  return db.$queryRawUnsafe(`SELECT "id", "conta", "dia"::text dia, "texto", "reacao", "link", "autorNome", "criadoEm" FROM "SiComentarioLoja" WHERE "dia" >= $1::date ORDER BY "criadoEm" DESC LIMIT 200`, B.somaDias(B.hoje(), -dias));
}

module.exports = { fisico, digital, reserva, licoes, momentos, destaques, abrirProva, verProva, ligarPeca, fecharDia, evolucao, resultados, comentarioLoja, comentarios, nota };
