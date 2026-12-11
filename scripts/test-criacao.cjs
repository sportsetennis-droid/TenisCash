'use strict';
// Criação: rotas reais, publicação e MCP com Postgres descartável (DATABASE_URL local).
const assert = require('node:assert/strict');
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(process.env.DATABASE_URL || '')) { console.error('Use só com banco local de teste.'); process.exit(1); }
process.env.JWT_SECRET = process.env.JWT_SECRET || 'ci-somente-teste';
process.env.META_SYSTEM_TOKEN = 'falso';
const express = require('express');
const jwt = require('jsonwebtoken');
const { prisma, JWT_SECRET } = require('../src/middleware');
const { STATEMENTS } = require('../src/services/ensureApexSchema');
const { conferir } = require('../src/services/criacaoConferidor');
const s = require('../src/services/criacao');
const instagram = require('../src/services/instagramPublisher');

const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
const FALA = 'O vendedor é quem escuta a pessoa e separa o tênis perfeito para o corpo dela.';
const IDEIA = Object.fromEntries(Object.keys(s.CAMPOS_IDEIA).map((k) => [k, `teste ${k}`]));

(async () => {
  // conferidor: mesma fala em outra ordem reprova; cena própria passa
  const grupo = 'A padaria nova tem forno e balcão. O padeiro traz farinha, manteiga, fermento, canela, baunilha';
  assert.ok(conferir(grupo, 'Aqui você leva manteiga, farinha, baunilha e canela.').motivos.length);
  assert.ok(conferir('qualquer contexto aqui', 'O nosso principal produto é o vendedor.').motivos.length, 'princípio interno não entra');
  assert.deepEqual(conferir(grupo, 'esse não\nesse não\né esse!').motivos, []);

  // as tabelas do boot (duas vezes) funcionam como as do schema
  const meus = STATEMENTS.filter((q) => /"Criacao/.test(q));
  assert.equal(meus.length, 12);
  for (const t of ['CriacaoPeca', 'CriacaoRegistro', 'CriacaoImagem', 'CriacaoDocumento']) await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS "${t}"`);
  for (let n = 0; n < 2; n += 1) for (const q of meus) await prisma.$executeRawUnsafe(q);

  const u = (role) => prisma.user.create({ data: { name: `Cria ${role}`, phone: `cr-${role}-${Date.now()}`, pin: 'x', role } });
  const [adm, ger, cli] = [await u('admin'), await u('manager'), await u('client')];
  const app = express();
  app.use(express.json({ limit: '1.5mb' }));
  app.use('/api/admin/criacao', require('../src/routes/criacao'));
  app.use('/api/ig', require('../src/routes/igPublish'));
  const srv = app.listen(0); const raiz = `http://127.0.0.1:${srv.address().port}/api`;
  const req = async (who, m, p, b, tipo) => {
    const r = await fetch(raiz + p, { method: m, headers: { ...(b ? { 'Content-Type': tipo || 'application/json' } : {}), ...(who ? { Authorization: `Bearer ${jwt.sign({ userId: who.id }, JWT_SECRET)}` } : {}) }, body: b ? (Buffer.isBuffer(b) ? b : JSON.stringify(b)) : undefined });
    const t = r.headers.get('content-type') || '';
    return { st: r.status, j: t.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  };
  const C = '/admin/criacao';
  const orig = { fetch: global.fetch, photo: instagram.publishPhoto, story: instagram.publishStory };
  try {
    // acesso: aqui ficam as mensagens do dono
    assert.equal((await req(null, 'GET', C)).st, 401);
    for (const x of [ger, cli]) for (const [m, p, b] of [['GET', C], ['POST', C, { contexto: FALA, marca: 'Sports & Tennis' }], ['GET', `${C}/documentos`], ['GET', `${C}/publicacoes`]]) assert.equal((await req(x, m, p, b)).st, 403);

    // sequência inteira
    assert.equal((await req(adm, 'POST', C, { contexto: ' ', marca: 'Sports & Tennis' })).st, 400);
    assert.equal((await req(adm, 'POST', C, { contexto: FALA, marca: 'Outra' })).st, 400);
    const nova = await req(adm, 'POST', C, { contexto: FALA, marca: 'Sports & Tennis', nome: 'Caixas', pasta: 'caixas-2026' });
    assert.equal(nova.st, 200); assert.equal(nova.j.status, 'contexto'); assert.equal(nova.j.registros[0].texto, FALA, 'contexto literal');
    const id = nova.j.id; const P = `${C}/${id}`;
    assert.equal((await req(adm, 'POST', C, { contexto: FALA, marca: 'Sports & Tennis', pasta: 'caixas-2026' })).st, 409);
    assert.equal((await req(adm, 'POST', `${P}/texto`, { titulo: 'esse não' })).st, 409, 'texto antes da ideia');
    assert.equal((await req(adm, 'POST', `${P}/ideia`, { ...IDEIA, virada: '' })).st, 400, 'ideia incompleta');
    assert.equal((await req(adm, 'POST', `${P}/ideia`, IDEIA)).j.status, 'ideia');
    const copia = await req(adm, 'POST', `${P}/texto`, { titulo: 'O vendedor escuta e separa o tênis perfeito' });
    assert.equal(copia.j.conferido, false); assert.equal(copia.j.status, 'ideia');
    assert.ok(copia.j.registros.at(-1).dados.conferencia.motivos.length, 'motivo fica no histórico');
    assert.equal((await req(adm, 'POST', `${P}/entrega`, {})).st, 409, 'não entrega com fala do dono');
    assert.equal((await req(adm, 'POST', `${P}/texto`, { titulo: 'Tudo pronto', liberadas: ['frase que ele nunca disse'] })).st, 400);
    assert.equal((await req(adm, 'POST', `${P}/texto`, { titulo: FALA, liberadas: [FALA] })).j.conferido, true, 'texto que ele mandou usar');
    for (const liberadas of [['e', 'o', 'a'], ['escuta', 'separa', 'perfeito', 'corpo'], ['vendedor é'], ['O vendedor é', 'quem escuta a', 'pessoa e separa', 'o tênis perfeito', 'para o corpo dela']]) assert.equal((await req(adm, 'POST', `${P}/texto`, { titulo: FALA, liberadas })).st, 400, 'palavra solta não dribla o conferidor');
    assert.ok(conferir(FALA, FALA, ['e', 'o', 'a']).motivos.length, 'liberar letra não apaga o meio das palavras');
    assert.equal((await req(adm, 'POST', `${P}/texto`, { titulo: 'esse não', arte: 'é esse!', legenda: 'Passa aqui.' })).j.status, 'texto');
    assert.equal((await req(adm, 'POST', `${P}/decisao`, { decisao: 'aprovada', fala: 'ok' })).st, 409, 'não aprova o que não foi entregue');

    // imagem
    assert.equal((await req(adm, 'POST', `${P}/imagens?formato=feed`, Buffer.from('<svg>'), 'image/jpeg')).st, 400);
    assert.equal((await req(adm, 'POST', `${P}/imagens?formato=capa`, JPG, 'image/jpeg')).st, 400);
    assert.equal((await req(adm, 'POST', `${P}/imagens?formato=feed`, Buffer.alloc(s.MAX_IMAGEM + 10, 1), 'image/jpeg')).st, 413);
    const img = await req(adm, 'POST', `${P}/imagens?formato=feed`, JPG, 'image/jpeg');
    assert.equal(img.st, 200);
    assert.deepEqual((await req(adm, 'GET', `${C}/imagens/${img.j.id}`)).j, JPG);
    assert.equal((await req(null, 'GET', `${C}/imagens/${img.j.id}`)).st, 401, 'imagem não é pública');
    assert.equal((await req(adm, 'GET', `${C}/imagens/${img.j.id}?mini=1`)).st, 200);

    // publicação: presa até a aprovação; o post entra sozinho no histórico
    let saiu = 0;
    instagram.publishPhoto = async () => { saiu += 1; return { mediaId: `m${saiu}`, permalink: `https://www.instagram.com/p/t${saiu}/` }; };
    instagram.publishStory = async () => { throw new Error('fetch failed'); };
    const posta = async (b) => {
      const r = await req(adm, 'POST', '/ig/publish', { account: '17841472762351439', type: 'photo', imageUrls: ['https://x/y.jpg'], caption: 'oi', collaborators: ['@sportsetennisbessa'], ...b });
      if (r.st !== 200) return r;
      for (let n = 0; n < 50; n += 1) { const j = await req(adm, 'GET', `/ig/jobs/${r.j.jobId}`); if (j.j.status !== 'running') return j; await new Promise((ok) => setTimeout(ok, 40)); }
      throw new Error('job não terminou');
    };
    assert.equal((await posta({ pecaId: id })).st, 409); assert.equal(saiu, 0, 'sem aprovação não publica');
    for (const pecaId of ['nao-existe', '', null]) assert.equal((await posta({ pecaId })).st, 404); assert.equal(saiu, 0, 'id perdido não publica');
    assert.equal((await req(adm, 'POST', `${P}/entrega`, {})).j.status, 'entregue');
    assert.equal((await posta({ pecaId: id })).st, 409); assert.equal(saiu, 0, 'entregue ainda não é aprovada');
    assert.equal((await req(adm, 'POST', `${P}/decisao`, { decisao: 'aprovada', fala: '' })).st, 400, 'decisão sem a fala dele');
    const apr = await req(adm, 'POST', `${P}/decisao`, { decisao: 'aprovada', fala: 'Poste aprovado' });
    assert.equal(apr.j.status, 'aprovada'); assert.equal(apr.j.registros.at(-1).texto, 'Poste aprovado');
    assert.equal((await req(adm, 'POST', `${P}/imagens?formato=feed`, JPG, 'image/jpeg')).st, 409, 'arte nova depois do aprovado');
    const job = await posta({ pecaId: id });
    assert.equal(job.j.status, 'done'); assert.equal(job.j.registro.registrado, true);
    let p = (await req(adm, 'GET', P)).j;
    assert.equal(p.status, 'publicada');
    assert.deepEqual(p.registros.at(-1).dados.colaboradoras, ['sportsetennisbessa']); assert.equal(p.registros.at(-1).canal, 'instagram');
    assert.equal((await req(adm, 'POST', `${P}/publicacao`, { conta: 'x', mediaId: 'm1' })).j.registrado, false, 'mesmo post não entra duas vezes');
    assert.equal((await req(adm, 'POST', `${P}/publicacao`, { conta: 'x', link: 'javascript:alert(1)' })).st, 400);
    for (const link of ['https://www.instagram.com/p/t1/?igsh=abc', 'https://instagram.com/sportsetennis/reel/t1']) assert.equal((await req(adm, 'POST', `${P}/publicacao`, { conta: 'x', link })).j.registrado, false, 'o mesmo post com outro link');
    const solto = await posta({});
    assert.equal(solto.j.registro.registrado, true, 'post sem peça também fica registrado');

    // reprovada enquanto o Instagram processava, e legenda enorme: o post saiu, então entra no registro
    const nova2 = async (nome) => {
      const q = (await req(adm, 'POST', C, { contexto: 'Outra mensagem sobre padaria', marca: 'Club', nome })).j; const Q = `${C}/${q.id}`;
      await req(adm, 'POST', `${Q}/ideia`, IDEIA); await req(adm, 'POST', `${Q}/texto`, { titulo: 'Chegou' }); await req(adm, 'POST', `${Q}/entrega`, {});
      await req(adm, 'POST', `${Q}/decisao`, { decisao: 'aprovada', fala: 'ok' }); return { id: q.id, Q };
    };
    const corrida = await nova2('Corrida'); const normal = instagram.publishPhoto;
    instagram.publishPhoto = async () => { await req(adm, 'POST', `${corrida.Q}/decisao`, { decisao: 'reprovada', fala: 'mudei de ideia' }); return normal(); };
    const fora = await posta({ pecaId: corrida.id, caption: '🧡'.repeat(2500) }); instagram.publishPhoto = normal;
    assert.equal(fora.j.registro.registrado, true);
    const dep = (await req(adm, 'GET', corrida.Q)).j;
    assert.equal(dep.status, 'reprovada'); assert.equal(dep.registros.filter((r) => r.tipo === 'publicacao').length, 1);

    // aprovada sem imagem guardada: o conjunto inteiro entra depois; reprovada: a arte velha fica marcada e não ocupa vaga
    const semArte = await nova2('Sem arte'); const manda = () => req(adm, 'POST', `${semArte.Q}/imagens?formato=feed`, JPG, 'image/jpeg');
    for (let n = 0; n < 8; n += 1) assert.equal((await manda()).st, 200, 'o conjunto inteiro entra');
    await req(adm, 'POST', `${semArte.Q}/decisao`, { decisao: 'reprovada', fala: 'não gostei' });
    for (let n = 0; n < 8; n += 1) assert.equal((await manda()).st, 200, 'versão nova tem as próprias vagas');
    const arte = (await req(adm, 'GET', semArte.Q)).j.imagens; assert.deepEqual([arte.filter((x) => x.antiga).length, arte.filter((x) => !x.antiga).length], [8, 8]);
    await prisma.criacaoImagem.deleteMany({ where: { pecaId: semArte.id } }); await prisma.criacaoRegistro.deleteMany({ where: { pecaId: semArte.id } }); await prisma.criacaoPeca.delete({ where: { id: semArte.id } });

    // links: o que identifica o post fica; rastreio sai
    const nota = (link) => s.publicar(prisma, null, { conta: 'fb', link }, { id: adm.id });
    for (const n of [111, 222]) assert.equal((await nota(`https://www.facebook.com/permalink.php?story_fbid=${n}&id=9&mibextid=z`)).registrado, true, 'dois posts do Facebook');
    assert.equal((await nota('https://www.facebook.com/permalink.php?story_fbid=111&id=9')).registrado, false);
    await nota('https://www.instagram.com/share/p/BAbc/?x=1');
    const fb = await prisma.criacaoRegistro.findMany({ where: { tipo: 'publicacao', dados: { path: ['conta'], equals: 'fb' } } });
    assert.ok(fb.some((r) => r.dados.link === 'https://www.instagram.com/share/p/BAbc/' && !r.dados.codigo), 'link de compartilhar fica como veio');
    const soLink = await nota('https://www.instagram.com/p/soLink1/'); await s.anotarApagado(prisma, '999999', 'https://www.instagram.com/p/soLink1/');
    assert.ok((await prisma.criacaoRegistro.findUnique({ where: { id: soLink.id } })).dados.apagadoEm, 'apagado também pelo link');
    await prisma.criacaoRegistro.deleteMany({ where: { dados: { path: ['conta'], equals: 'fb' } } });

    // post que saiu sem peça pode ser ligado depois
    const lig = await nova2('Ligar'); const r2 = (await req(adm, 'POST', `${lig.Q}/publicacao`, { conta: 'x', link: 'https://www.instagram.com/p/t2/' })).j;
    assert.equal(r2.registrado, true); assert.equal((await req(adm, 'GET', lig.Q)).j.status, 'publicada');
    await s.anotarApagado(prisma, 'm2');
    assert.ok((await req(adm, 'GET', lig.Q)).j.registros.find((r) => r.tipo === 'publicacao').dados.apagadoEm, 'post apagado fica marcado');
    for (const x of [corrida, lig]) { await prisma.criacaoRegistro.deleteMany({ where: { pecaId: x.id, NOT: { tipo: 'publicacao' } } }); await prisma.criacaoPeca.delete({ where: { id: x.id } }); }
    await prisma.criacaoRegistro.deleteMany({ where: { chave: 'post:m3' } });
    assert.equal((await posta({ type: 'story' })).j.status, 'error');
    assert.equal((await req(adm, 'GET', `${C}/publicacoes`)).j.publicacoes.length, 2, 'falha não vira post');
    const real = prisma.$transaction; // registro fora do ar não esconde post que saiu
    prisma.$transaction = () => Promise.reject(new Error('banco caiu'));
    const semReg = await posta({}); prisma.$transaction = real;
    assert.equal(semReg.j.status, 'done'); assert.equal(semReg.j.registro.registrado, false);

    // comentário depois de publicada não muda a situação
    p = (await req(adm, 'POST', `${P}/comentario`, { fala: 'Foi bom', regra: 'criar texto próprio' })).j;
    assert.equal(p.status, 'publicada'); assert.equal(p.registros.at(-1).texto, 'Foi bom');

    // fala nova depois da entrega: o texto que bate com ela volta para criação
    const b = (await req(adm, 'POST', C, { contexto: 'Uma mensagem qualquer sobre corrida', marca: 'Meta Esportes' })).j; const B = `${C}/${b.id}`;
    await req(adm, 'POST', `${B}/ideia`, IDEIA); await req(adm, 'POST', `${B}/texto`, { titulo: 'Amarre o cadarço devagar' }); await req(adm, 'POST', `${B}/entrega`, {});
    const volta = (await req(adm, 'POST', `${B}/contexto`, { contexto: 'amarre o cadarço devagar' })).j;
    assert.equal(volta.status, 'ideia'); assert.equal(volta.conferido, false);

    // dois cliques ao mesmo tempo: só um vale
    await req(adm, 'POST', `${B}/texto`, { titulo: 'Chegou' }); await req(adm, 'POST', `${B}/entrega`, {});
    const dois = await Promise.all(['aprovada', 'reprovada'].map((decisao) => req(adm, 'POST', `${B}/decisao`, { decisao, fala: 'x' })));
    const decisoes = (await req(adm, 'GET', B)).j.registros.filter((r) => r.tipo === 'decisao');
    assert.equal(decisoes.length, dois.filter((r) => r.st === 200).length);
    assert.ok(decisoes.length >= 1);

    // histórico lançado depois: resultado verdadeiro do conferidor, uma vez só
    const velho = { pasta: 'antiga', marca: 'Sports & Tennis', nome: 'Antiga', status: 'publicada', quando: '2026-12-11T10:00:00-03:00', contexto: FALA, ideia: 'cena', texto: { titulo: 'O vendedor escuta a pessoa' }, falas: [{ fala: 'Poste', decisao: 'aprovada' }], publicacoes: [{ conta: 'sportsetennis', formato: 'feed', mediaId: 'velho1' }] };
    const imp = await req(adm, 'POST', `${C}/importar`, velho);
    assert.equal(imp.st, 200); assert.equal(imp.j.historico, true); assert.equal(imp.j.conferido, false);
    assert.deepEqual(imp.j.registros.map((r) => r.tipo), ['contexto', 'ideia', 'texto', 'decisao', 'publicacao']);
    assert.equal((await req(adm, 'POST', `${C}/importar`, velho)).st, 409);
    assert.equal((await req(adm, 'POST', `${C}/importar`, { ...velho, pasta: 'outra' })).st, 409, 'post repetido desfaz tudo');
    assert.equal(await prisma.criacaoPeca.count({ where: { pasta: 'outra' } }), 0);

    // lista, capa, busca, página
    const l = (await req(adm, 'GET', `${C}?busca=CAIXAS`)).j;
    assert.equal(l.pecas.length, 1); assert.equal(l.pecas[0].capa, img.j.id);
    const pag = (await req(adm, 'GET', `${C}?limite=2`)).j; assert.equal(pag.mais, true);
    assert.equal((await req(adm, 'GET', `${C}?limite=2&antes=${encodeURIComponent(pag.proximo)}`)).j.pecas.length, 1);
    await prisma.criacaoPeca.updateMany({ data: { updatedAt: new Date('2026-12-11T10:00:00Z') } }); // lançadas na mesma hora
    const vistas = []; let prox = null;
    do { const x = (await req(adm, 'GET', `${C}?limite=1${prox ? `&antes=${encodeURIComponent(prox)}` : ''}`)).j; vistas.push(...x.pecas.map((y) => y.id)); prox = x.proximo; } while (prox);
    assert.equal(new Set(vistas).size, 3, 'nenhuma peça some entre páginas');
    assert.equal((await req(adm, 'GET', `${C}?status=xis`)).st, 400);
    assert.equal((await req(adm, 'GET', `${C}/${'0'.repeat(24)}`)).st, 404);

    // documentos: cada mudança é versão nova, a antiga continua
    const D = `${C}/documentos/criar-do-contexto`;
    assert.deepEqual((await req(adm, 'PUT', D, { conteudo: '# Criar do contexto\num' })).j, { chave: 'criar-do-contexto', versao: 1, mudou: true });
    assert.equal((await req(adm, 'PUT', D, { conteudo: '# Criar do contexto\num' })).j.mudou, false);
    assert.equal((await req(adm, 'PUT', D, { conteudo: '# Criar do contexto\ndois carinho' })).j.versao, 2);
    assert.match((await req(adm, 'GET', D)).j.conteudo, /dois/); assert.match((await req(adm, 'GET', `${D}?versao=1`)).j.conteudo, /um$/);
    assert.equal((await req(adm, 'GET', `${C}/documentos`)).j.documentos.length, 1);
    assert.equal((await req(adm, 'PUT', `${C}/documentos/Nome%20Ruim`, { conteudo: 'x' })).st, 400);

    // MCP: mesmas travas
    const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
    const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
    const { criarServidor } = require('../src/ai/rede/mcp/servidor');
    const { soLeitura } = require('../src/ai/rede/ferramentas');
    const mcp = async (who) => {
      const [a, z] = InMemoryTransport.createLinkedPair(); const c = new Client({ name: 't', version: '1' });
      await criarServidor({ db: prisma, ler: soLeitura(prisma), usuario: { id: who.id, role: who.role } }).connect(z); await c.connect(a);
      return async (name, args) => { const r = await c.callTool({ name, arguments: args }); return { falhou: !!r.isError, ...JSON.parse(r.content[0].text) }; };
    };
    const semAcesso = await mcp(ger); assert.equal((await semAcesso('criacao_listar', {})).falhou, true);
    const m = await mcp(adm);
    const n1 = await m('criacao_registrar', { etapa: 'nova', contexto: FALA, marca: 'Sports & Tennis', nome: 'Pelo MCP' });
    assert.equal(n1.status, 'contexto');
    const pecaId = n1.pecaId;
    await m('criacao_registrar', { etapa: 'ideia', pecaId, ideia: IDEIA });
    const ruim = await m('criacao_registrar', { etapa: 'texto', pecaId, texto: { titulo: 'O vendedor escuta e separa o tênis perfeito' } });
    assert.equal(ruim.conferencia.ok, false); assert.equal((await m('criacao_registrar', { etapa: 'entrega', pecaId })).falhou, true);
    assert.equal((await m('criacao_registrar', { etapa: 'texto', pecaId, texto: { titulo: 'Chegou' } })).conferencia.ok, true);
    assert.equal((await m('criacao_registrar', { etapa: 'entrega', pecaId })).status, 'entregue');
    assert.equal((await m('criacao_registrar', { etapa: 'decisao', pecaId, decisao: 'aprovada', confirmar: true })).falhou, true, 'aprovação sem a fala dele');
    assert.equal((await m('criacao_registrar', { etapa: 'decisao', pecaId, decisao: 'aprovada', fala: 'Poste' })).falhou, true, 'aprovação sem confirmar');
    assert.equal((await m('criacao_registrar', { etapa: 'publicacao', pecaId, publicacao: { conta: 'x', mediaId: 'z9' } })).falhou, true, 'não registra post de peça não aprovada');
    assert.equal((await m('criacao_registrar', { etapa: 'decisao', pecaId, decisao: 'aprovada', fala: 'Poste', confirmar: true })).status, 'aprovada');
    const res = await m('criacao_ver', { pecaId }); assert.equal(res.status, 'aprovada'); assert.equal(res.disse.at(-1).fala, 'Poste'); assert.equal(res.conferencia.ok, true);
    assert.equal((await m('criacao_ver', { pecaId, parte: 'historico' })).etapas.at(-1).canal, 'mcp');
    const longa = (await m('criacao_registrar', { etapa: 'nova', contexto: 'palavra nova '.repeat(1500), marca: 'Club', nome: 'Longa' })).pecaId;
    await m('criacao_registrar', { etapa: 'ideia', pecaId: longa, ideia: Object.fromEntries(Object.keys(IDEIA).map((k) => [k, 'x'.repeat(1900)])) });
    const etapas = []; let ini = 0; do { const h = await m('criacao_ver', { pecaId: longa, parte: 'historico', inicio: ini }); etapas.push(...h.etapas); ini = h.proximoInicio; } while (ini); assert.equal(etapas.length, 2, 'etapa grande não quebra a resposta');
    assert.equal((await m('criacao_ver', { pecaId: longa })).status, 'ideia', 'contexto longo não corta a resposta');
    const p1 = await m('criacao_ver', { pecaId: longa, parte: 'contexto' }); assert.equal(p1.proximoInicio, 9000);
    await prisma.user.update({ where: { id: adm.id }, data: { role: 'manager' } });
    assert.equal((await m('criacao_listar', {})).falhou, true, 'deixou de ser administrador com a sessão aberta');
    await prisma.user.update({ where: { id: adm.id }, data: { role: 'admin' } });
    assert.equal((await m('criacao_documento', {})).documentos[0].documento, 'criar-do-contexto');
    assert.equal((await m('criacao_documento', { documento: 'criar-do-contexto', busca: 'CARINHO' })).total, 1);

    console.log('criacao: ok');
  } finally {
    Object.assign(instagram, { publishPhoto: orig.photo, publishStory: orig.story });
    for (const t of ['criacaoRegistro', 'criacaoImagem', 'criacaoDocumento', 'criacaoPeca']) await prisma[t].deleteMany({});
    await prisma.user.deleteMany({ where: { id: { in: [adm.id, ger.id, cli.id] } } });
    srv.close(); await prisma.$disconnect();
  }
})().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
