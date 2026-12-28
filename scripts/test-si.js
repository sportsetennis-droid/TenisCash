// Teste da Super Inteligência num Postgres DESCARTÁVEL (nunca em produção).
// Uso: DATABASE_URL=postgresql://...banco-de-teste node scripts/test-si.js
'use strict';
const assert = require('assert');
const { PrismaClient } = require('@prisma/client');
if (!/127\.0\.0\.1|localhost/.test(process.env.DATABASE_URL || '')) { console.error('Só roda em banco local de teste.'); process.exit(1); }
const db = new PrismaClient();
const B = require('../src/services/si/banco');
const C = require('../src/services/si/ciclo');
const M = require('../src/services/si/metricas');
const criacao = require('../src/services/criacao');

let ok = 0; const check = (cond, msg) => { assert.ok(cond, msg); ok += 1; console.log('  ✓', msg); };
const falhaSql = async (sql, msg) => { let e = null; try { await db.$executeRawUnsafe(sql); } catch (x) { e = x; } check(e && /não se apaga/.test(e.message), msg); };

(async () => {
  await B.ensureSchema(db); await B.ensureSchema(db);
  check(true, 'tabelas e gatilhos criados (2x, sem erro)');
  const lojas = [['s2', 'LOJA02', 'Sports & Tennis Bessa', 'Parahyba Mall'], ['s3', 'LOJA03', 'Sports & Tennis Rainha da Borborema', null], ['s5', 'LOJA05', 'Sports & Tennis Tambaú', 'Pirâmide'],
    ['s6', 'LOJA06', 'Sports & Tennis Tambiá', 'Tambiá'], ['s7', 'LOJA07', 'Sports & Tennis Manaíra', 'Liv Mall'], ['s1', 'LOJA01', 'Baratão dos Esportes', null], ['s4', 'LOJA04', 'Sports & Tennis Ecommerce', null]];
  for (const [id, code, name, mall] of lojas) await db.$executeRawUnsafe(`INSERT INTO "Store" ("id","code","name","mall") VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`, id, code, name, mall);
  const contas = await B.lojasDasContas(db);
  check(contas.find((c) => c.conta === 'sportsetennisbessa').lojaId === 's2', 'Bessa → loja Bessa');
  check(contas.find((c) => c.conta === 'sportsetenniscg').lojaId === 's3', 'Campina → Rainha da Borborema');
  check(contas.find((c) => c.conta === 'sportsetennismanaira').lojaId === 's7', 'Manaíra → Liv Mall');
  check(contas.find((c) => c.conta === 'sportsetennistambau').lojaId === 's5', 'Tambaú → Pirâmide');

  await db.$executeRawUnsafe(`INSERT INTO "User" ("id","name","phone","pin","updatedAt") VALUES ('u1','Vendedor Teste','83000000000','0000',NOW()) ON CONFLICT DO NOTHING`);
  // vendas: ontem e o mesmo dia da semana anterior
  const ontem = B.somaDias(B.hoje(), -1); const semana = B.somaDias(ontem, -7);
  const venda = (id, loja, dia, v, st = 'completed') => db.$executeRawUnsafe(`INSERT INTO "Sale" ("id","sellerId","storeId","totalAmount","status","createdAt") VALUES ($1,'u1',$2,$3,$4,$5)`, id, loja, v, st, new Date(`${dia}T15:00:00-03:00`));
  await venda('v1', 's2', ontem, 300); await venda('v2', 's2', ontem, 200); await venda('v3', 's2', ontem, 999, 'canceled'); await venda('v4', 's2', semana, 250);
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PeopleCountHourly" ("store" TEXT, "camera" TEXT, "hourStart" TIMESTAMPTZ, "entries" INT, "exits" INT, "updatedAt" TIMESTAMPTZ DEFAULT NOW())`);
  await db.$executeRawUnsafe(`INSERT INTO "PeopleCountHourly" VALUES ('LOJA02','loja02_camera1',$1,40,38,NOW()),('LOJA02','loja02_camera1',$2,25,20,NOW())`, new Date(`${ontem}T10:00:00-03:00`), new Date(`${ontem}T11:00:00-03:00`));

  // resultado digital com Instagram falso
  const agora = new Date();
  const postOntem = new Date(`${ontem}T19:10:00-03:00`);
  const fake = {
    resolveAccount: async (c) => ({ id: 'id_' + c, username: c }),
    graphGet: async (path) => {
      if (path === 'id_sportsetennisbessa/media') return { data: [{ id: 'm1', caption: 'Não deixa o esporte pra depois', media_type: 'IMAGE', media_product_type: 'FEED', timestamp: postOntem.toISOString(), permalink: 'https://www.instagram.com/p/AAA/', like_count: 30, comments_count: 4 },
        { id: 'velho', media_type: 'IMAGE', media_product_type: 'FEED', timestamp: new Date(Date.now() - 20 * 86400000).toISOString() }] };
      if (path === 'id_sportsetennisbessa/stories') return { data: [{ id: 's1', media_type: 'IMAGE', timestamp: agora.toISOString() }] };
      if (path.endsWith('/media')) return { data: [] };
      throw new Error('sem story');
    },
    mediaInsights: async (m) => (m.id === 'm1' ? { reach: 900, views: 1500, likes: 31, comments: 4, saved: 6, shares: 9, total_interactions: 50 } : { reach: 120, views: 140, replies: 2 }),
  };
  const r1 = await M.coletar(db, { graph: fake, agora: new Date(postOntem.getTime() + 24 * 3600000) });
  check(r1.linhas === 2 && r1.contas.sportsetennisbessa === 2, 'coleta guarda post recente + story e ignora post velho');
  await M.coletar(db, { graph: fake, agora: new Date(postOntem.getTime() + 27 * 3600000) });
  const snaps = await db.$queryRawUnsafe(`SELECT count(*)::int n FROM "SiMetrica" WHERE "mediaId" = 'm1'`);
  check(snaps[0].n === 2, 'segunda coleta acrescenta foto nova (não sobrescreve)');

  // criação: 3 peças; prova do dia; decisões
  const quem = { id: 'dono', canal: 'painel' };
  const novaPeca = async (nome) => {
    const p = await criacao.criar(db, { marca: 'Sports & Tennis', nome, contexto: 'Treino diário da loja aberta.' }, quem);
    await criacao.ideia(db, p.id, { acredita: 'a', muda: 'b', sente: 'c', ninguemDiz: 'd', verdade: 'e', linguagem: 'f', virada: 'g', cena: 'h' }, quem);
    await criacao.texto(db, p.id, { titulo: 'Bora jogar hoje', legenda: 'Te esperamos na loja.' }, quem);
    await criacao.entregar(db, p.id, {}, quem);
    return p.id;
  };
  const prova = await C.abrirProva(db);
  check(prova && prova.status === 'aberta' && prova.situacao.tarefa, 'prova do dia aberta com tarefa e situação');
  const prova2 = await C.abrirProva(db);
  check(prova2.id === prova.id, 'abrir de novo não duplica a prova');
  await db.$executeRawUnsafe(`UPDATE "SiProva" SET "meta" = 3 WHERE "id" = $1`, prova.id);
  const p1 = await novaPeca('Bessa aberta'); const p2 = await novaPeca('Tambaú aberta'); const p3 = await novaPeca('Campina aberta');
  await C.ligarPeca(db, prova.id, { pecaId: p1, conta: 'sportsetennisbessa', formato: 'feed' });
  await C.ligarPeca(db, prova.id, { pecaId: p2, conta: '@sportsetennistambau' });
  await C.ligarPeca(db, prova.id, { pecaId: p3, conta: 'sportsetenniscg' });
  let erroDup = null; try { await C.ligarPeca(db, prova.id, { pecaId: p1, conta: 'sportsetennisbessa' }); } catch (e) { erroDup = e; }
  check(erroDup && erroDup.status === 409, 'mesma peça não entra duas vezes');
  let v = await C.verProva(db);
  check(v.prova.status === 'apresentada' && v.nota.aguardando === 3, 'com 3/3 entregues a prova vira "apresentada"');
  await criacao.decidir(db, p1, { decisao: 'aprovada', fala: 'Aprovado' }, quem);
  await criacao.decidir(db, p2, { decisao: 'aprovada', fala: 'Ficou bom' }, quem);
  await criacao.decidir(db, p3, { decisao: 'reprovada', fala: 'Foto feia', regra: 'Usar foto real em alta' }, quem);
  v = await C.verProva(db);
  check(v.prova.status === 'corrigida' && v.nota.nota === 66.7, 'decidida: prova "corrigida", nota 66,7%');
  const res = await C.reserva(db);
  check(res.contas.find((c) => c.conta === 'sportsetennisbessa').total === 1 && res.contas.find((c) => c.conta === 'sportsetenniscg').total === 0, 'reserva: aprovada entra, reprovada não');
  check(res.contas.find((c) => c.conta === 'sportsetenniscg').baixa, 'reserva baixa sinalizada');
  const lic = await C.licoes(db);
  check(lic.some((l) => l.regra === 'Usar foto real em alta'), 'lição do dono guardada para o próximo treino');

  // comentário de cliente na loja
  await C.comentarioLoja(db, { conta: 'sportsetennisbessa', texto: 'Cliente veio por causa do post', reacao: 'veio pelo post' }, { id: 'v1', nome: 'Vendedor', admin: false, lojas: ['s2'] });
  let neg = null; try { await C.comentarioLoja(db, { conta: 'sportsetenniscg', texto: 'x' }, { id: 'v1', admin: false, lojas: ['s2'] }); } catch (e) { neg = e; }
  check(neg && neg.status === 403, 'vendedor só anota comentário da própria loja');

  // fechamento de ontem
  const f = await C.fecharDia(db, ontem);
  const bessa = f.dados.lojas.find((l) => l.conta === 'sportsetennisbessa');
  check(bessa.vendas === 2 && bessa.valor === 500, 'físico: 2 vendas R$ 500 (cancelada fora)');
  check(bessa.entradasCamera === 65, 'físico: 65 entradas pela câmera');
  check(bessa.posts === 1 && bessa.alcance === 900, 'digital do dia: 1 post, alcance 900');
  check(f.dados.semanaPassada.valor === 250, 'comparação com o mesmo dia da semana passada');
  const f2 = await C.fecharDia(db, ontem);
  check(f2.gravado === false, 'fechar de novo não reescreve o dia');

  const rs = await C.resultados(db, { dias: 30 });
  const m1 = rs.posts.find((p) => p.mediaId === 'm1');
  check(m1 && m1.agora.alcance === 900 && m1.marcos.h24 && m1.loja && m1.loja.vendas === 2, 'resultados: post com 24 h e venda da loja no dia');
  const ev = await C.evolucao(db);
  check(ev.dias.length === 1 && ev.momentos.base === 1, 'evolução: 1 dia gravado e momentos calculados');

  // ninguém apaga o histórico
  await falhaSql(`DELETE FROM "SiMetrica"`, 'DELETE em SiMetrica bloqueado');
  await falhaSql(`UPDATE "SiMetrica" SET "alcance" = 1`, 'UPDATE em SiMetrica bloqueado');
  await falhaSql(`DELETE FROM "SiEvolucao"`, 'DELETE em SiEvolucao bloqueado');
  await falhaSql(`TRUNCATE "SiDiaLoja"`, 'TRUNCATE em SiDiaLoja bloqueado');
  await falhaSql(`DELETE FROM "CriacaoRegistro"`, 'DELETE no registro da criação bloqueado');
  await falhaSql(`DELETE FROM "CriacaoPeca" WHERE "id" = '${p3}'`, 'DELETE de peça reprovada bloqueado');
  await falhaSql(`DELETE FROM "SiProva"`, 'DELETE de prova bloqueado');
  const cfg = await B.salvarConfig(db, { metaDia: 8 }, 'dono');
  check(cfg.metaDia === 8, 'configuração muda por linha nova');
  await falhaSql(`DELETE FROM "SiConfig"`, 'DELETE de configuração bloqueado');
  await falhaSql(`DELETE FROM "SiComentarioLoja"`, 'DELETE de comentário da loja bloqueado');
  console.log(`\n${ok} verificações OK`);
  await db.$disconnect();
})().catch(async (e) => { console.error('FALHOU:', e); await db.$disconnect(); process.exit(1); });
