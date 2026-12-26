'use strict';
// CRIAÇÃO — registro de toda peça de comunicação: contexto do dono → ideia → texto conferido →
// entrega → decisão dele → publicação (ordem do dono, 11/12/2026).
// Tela: /criacao.html
const crypto = require('crypto');
const { conferir, limpa } = require('./criacaoConferidor');
const { conferirMeta } = require('./narrativa');

const MARCAS = ['Sports & Tennis', 'Meta Fardamentos', 'Baratão dos Esportes', 'Meta Esportes', 'Club'];
const FORMATOS = ['feed', 'story', 'reel', 'outro'];
const STATUS = ['contexto', 'ideia', 'texto', 'entregue', 'aprovada', 'reprovada', 'publicada'];
const MAX_IMAGEM = 4 * 1024 * 1024;
const MAX_IMAGENS = 12; // por versão da arte

const falha = (status, msg) => Object.assign(new Error(msg), { status });
const novoId = () => crypto.randomBytes(12).toString('hex');
const txt = (v, max, campo, obrigatorio = true) => {
  const s = String(v == null ? '' : v).replace(/\r\n/g, '\n').trim();
  if (!s && obrigatorio) throw falha(400, `Faltou: ${campo}.`);
  if (s.length > max) throw falha(400, `${campo} passou do limite de ${max} letras.`);
  return s || null;
};
const data = (v) => {
  if (!v) return new Date();
  const d = new Date(v);
  if (Number.isNaN(d.getTime()) || d > new Date(Date.now() + 60000)) throw falha(400, 'Data inválida.');
  return d;
};
const ehId = (id) => /^[a-f0-9]{24}$/.test(String(id || ''));

function marcaValida(v) {
  const m = MARCAS.find((x) => x === String(v || '').trim());
  if (!m) throw falha(400, `Marca inválida. Use: ${MARCAS.join(', ')}.`);
  return m;
}
async function buscar(db, id) {
  const p = ehId(id) ? await db.criacaoPeca.findUnique({ where: { id: String(id) } }) : null;
  if (!p) throw falha(404, 'Peça não encontrada.');
  return p;
}
const registro = (pecaId, tipo, quem, extra) => ({ id: novoId(), pecaId, tipo, canal: quem.canal || 'painel', autorId: quem.id || null, ...extra });

// Muda a peça e grava o histórico juntos. `de` = situações em que a mudança vale; se outra pessoa
// mudou a peça no meio do caminho, nada é gravado.
async function mudar(db, peca, de, dados, reg) {
  if (de && !de.includes(peca.status)) throw falha(409, `Não dá para fazer isso agora: a peça está em "${peca.status}".`);
  await db.$transaction(async (tx) => {
    const r = await tx.criacaoPeca.updateMany({ where: { id: peca.id, updatedAt: peca.updatedAt }, data: { ...dados, updatedAt: new Date() } });
    if (r.count !== 1) throw falha(409, 'A peça mudou agora há pouco. Abra de novo e confira.');
    await tx.criacaoRegistro.create({ data: reg });
  });
  return ver(db, peca.id);
}

const CAMPOS_IDEIA = { acredita: 'o que ele acredita', muda: 'o que muda para o cliente', sente: 'o que o cliente sente', ninguemDiz: 'o que ninguém diz', verdade: 'verdade nossa', linguagem: 'linguagem emprestada', virada: 'virada', cena: 'cena escolhida' };
function lerIdeia(b) {
  const i = {};
  for (const [k, nome] of Object.entries(CAMPOS_IDEIA)) i[k] = txt(b[k], 2000, nome);
  i.fontes = txt(b.fontes, 2000, 'fontes', false);
  return i;
}
function lerTexto(b, contexto) {
  const t = { titulo: txt(b.titulo, 300, 'título', false), arte: txt(b.arte, 2000, 'textos da arte', false), legenda: txt(b.legenda, 2200, 'legenda', false) };
  if (!t.titulo && !t.arte && !t.legenda) throw falha(400, 'Faltou o texto da peça.');
  t.liberadas = (Array.isArray(b.liberadas) ? b.liberadas : []).slice(0, 10).map((x) => txt(x, 300, 'texto liberado'));
  // Só se libera o que ele escreveu e mandou usar: frases inteiras do contexto e, no máximo, um trecho
  // de três palavras ou mais. Liberar em pedaços seria um jeito de driblar o conferidor.
  const so = (s) => (limpa(s).match(/[a-z0-9]+/g) || []).join(' ');
  const c = ` ${so(contexto)} `;
  const inteiras = new Set(String(contexto).split(/[.!?\n:;"“”]+/).map(so));
  let trechos = 0;
  for (const l of t.liberadas) {
    const f = so(l);
    if (!f || !c.includes(` ${f} `)) throw falha(400, `"${l}" não está no contexto. Só se libera texto que o dono escreveu e mandou usar.`);
    if (l.split(/[.!?\n:;"“”]+/).map(so).filter(Boolean).every((x) => inteiras.has(x))) continue;
    trechos += 1;
    if (trechos > 1 || f.split(' ').length < 3) throw falha(400, `"${l}" é pedaço de frase. Libere a frase inteira que o dono mandou usar.`);
  }
  return t;
}
// Peça da Meta Fardamentos passa também pela narrativa dela (docs/narrativa-meta-fardamentos.md, item 3.6):
// cada troca obrigatória aparece como motivo, com a troca sugerida.
const conferirTexto = (contexto, t, marca) => {
  const r = conferir(contexto, [t.titulo, t.arte, t.legenda].filter(Boolean).join('\n'), t.liberadas);
  const motivos = [...r.motivos];
  if (marca === 'Meta Fardamentos') {
    for (const a of conferirMeta([t.titulo, t.arte, t.legenda].filter(Boolean).join('\n')).achados) {
      motivos.push(a.troca === '(tirar)' ? `Narrativa da Meta Fardamentos: "${a.trecho}". ${a.motivo}` : `Narrativa da Meta Fardamentos: troque "${a.trecho}" por "${a.troca}".`);
    }
  }
  return { ok: motivos.length === 0, motivos };
};

async function criar(db, b, quem) {
  const ctx = txt(b.contexto, 20000, 'contexto');
  const pasta = txt(b.pasta, 120, 'pasta', false);
  if (pasta && !/^[a-z0-9][a-z0-9._-]*$/i.test(pasta)) throw falha(400, 'Pasta inválida.');
  const peca = { id: novoId(), pasta, marca: marcaValida(b.marca), nome: txt(b.nome, 160, 'nome', false) || ctx.split('\n')[0].slice(0, 80), contexto: ctx, criadoPor: quem.id || null };
  try {
    await db.$transaction([db.criacaoPeca.create({ data: peca }), db.criacaoRegistro.create({ data: registro(peca.id, 'contexto', quem, { texto: ctx }) })]);
  } catch (e) {
    if (e.code === 'P2002') throw falha(409, 'Já existe uma peça com essa pasta.');
    throw e;
  }
  return ver(db, peca.id);
}

async function contexto(db, id, b, quem) {
  const p = await buscar(db, id);
  const fala = txt(b.contexto, 10000, 'contexto');
  const tudo = `${p.contexto}\n\n${fala}`;
  // Fala nova: o texto que já existia precisa passar de novo no conferidor.
  const ok = p.texto && p.conferido ? conferirTexto(tudo, p.texto, p.marca).ok : false;
  const status = ['texto', 'entregue'].includes(p.status) && !ok ? 'ideia' : p.status;
  return mudar(db, p, ['contexto', 'ideia', 'texto', 'entregue', 'reprovada'], { contexto: tudo, conferido: ok, status }, registro(p.id, 'contexto', quem, { texto: fala }));
}

async function ideia(db, id, b, quem) {
  const p = await buscar(db, id);
  const i = lerIdeia(b);
  // Ideia nova derruba o texto anterior: ele foi escrito para outra ideia.
  return mudar(db, p, ['contexto', 'ideia', 'texto', 'reprovada'], { ideia: i, status: 'ideia', conferido: false }, registro(p.id, 'ideia', quem, { texto: i.cena, dados: i }));
}

async function texto(db, id, b, quem) {
  const p = await buscar(db, id);
  if (!p.ideia) throw falha(409, 'Primeiro registre a ideia. Texto sem ideia é a fala dele reescrita.');
  const t = lerTexto(b, p.contexto);
  const c = conferirTexto(p.contexto, t, p.marca);
  return mudar(db, p, ['ideia', 'texto', 'entregue'], { texto: t, conferido: c.ok, status: c.ok ? 'texto' : 'ideia' }, registro(p.id, 'texto', quem, { texto: t.titulo, dados: { ...t, conferencia: c } }));
}

async function entregar(db, id, b, quem) {
  const p = await buscar(db, id);
  if (['ideia', 'texto'].includes(p.status) && !p.conferido) throw falha(409, 'O texto ainda não passou no conferidor. Peça com fala do dono não é entregue.');
  return mudar(db, p, ['texto'], { status: 'entregue' }, registro(p.id, 'entrega', quem, { texto: txt(b.nota, 1000, 'nota', false) }));
}

async function decidir(db, id, b, quem) {
  const p = await buscar(db, id);
  if (!['aprovada', 'reprovada'].includes(b.decisao)) throw falha(400, 'Decisão inválida: aprovada ou reprovada.');
  const fala = txt(b.fala, 4000, 'o que o dono disse');
  const regra = txt(b.regra, 2000, 'o que fazer no lugar', false);
  const de = b.decisao === 'aprovada' ? ['entregue'] : ['entregue', 'aprovada'];
  return mudar(db, p, de, { status: b.decisao }, registro(p.id, 'decisao', quem, { texto: fala, dados: { decisao: b.decisao, regra } }));
}

// Comentário do dono em qualquer momento, inclusive depois de publicada. Não muda a situação.
async function comentar(db, id, b, quem) {
  const p = await buscar(db, id);
  return mudar(db, p, null, {}, registro(p.id, 'comentario', quem, { texto: txt(b.fala, 4000, 'o que o dono disse'), dados: { regra: txt(b.regra, 2000, 'o que aprendi', false) } }));
}

// Imagem guardada antes da última reprovação é de versão velha.
async function ultimaDecisao(db, pecaId, decisao) {
  const r = await db.criacaoRegistro.findFirst({ where: { pecaId, tipo: 'decisao', dados: { path: ['decisao'], equals: decisao } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
  return r && r.createdAt;
}
async function imagem(db, id, formato, buf, quem) {
  const p = await buscar(db, id);
  if (!FORMATOS.includes(formato)) throw falha(400, `Formato inválido: ${FORMATOS.join(', ')}.`);
  if (!Buffer.isBuffer(buf) || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) throw falha(400, 'Mande a imagem em JPG.');
  if (buf.length > MAX_IMAGEM) throw falha(413, 'Imagem maior que 4 MB.');
  const [aprovou, reprovou] = await Promise.all(['aprovada', 'reprovada'].map((d) => ultimaDecisao(db, p.id, d)));
  const desta = (ate) => db.criacaoImagem.count({ where: { pecaId: p.id, createdAt: { ...(reprovou ? { gt: reprovou } : {}), ...(ate ? { lte: ate } : {}) } } });
  // Arte nova depois do "aprovado" não é a que ele aprovou. Se ele aprovou sem imagem guardada aqui, dá para guardar o conjunto depois.
  if (['aprovada', 'publicada'].includes(p.status) && !p.historico && aprovou && await desta(aprovou)) throw falha(409, 'A peça já foi aprovada com outra arte. Para trocar, registre a nova versão e entregue de novo.');
  if (await desta() >= MAX_IMAGENS) throw falha(409, `A peça já tem ${MAX_IMAGENS} imagens.`);
  const img = { id: novoId(), pecaId: p.id, formato, data: buf };
  await db.$transaction([
    db.criacaoImagem.create({ data: img }),
    db.criacaoRegistro.create({ data: registro(p.id, 'imagem', quem, { texto: formato, dados: { imagemId: img.id, bytes: buf.length } }) }),
  ]);
  return { id: img.id, formato };
}

// Antes de publicar por /api/ig/publish com pecaId: só sai o que o dono aprovou.
async function exigirAprovada(db, pecaId) {
  const p = await buscar(db, pecaId);
  if (!['aprovada', 'publicada'].includes(p.status)) throw falha(409, `A peça "${p.nome}" está em "${p.status}". Só publica peça aprovada pelo dono.`);
  return p;
}

const LINK = /^https:\/\/(www\.)?(instagram\.com|tiktok\.com|facebook\.com)\//;
// O mesmo post chega como /p/, /reel/, com o @ na frente ou com ?igsh=. O código é o que identifica.
function arrumarLink(v) {
  if (!v) return { link: null, codigo: null };
  if (!LINK.test(v)) throw falha(400, 'Link inválido.');
  const m = v.match(/^https:\/\/(?:www\.)?instagram\.com\/(?:(?!share\/)[\w.]+\/)?(p|reels?|tv)\/([\w-]+)/);
  if (!m && /^https:\/\/(www\.)?facebook\.com\//.test(v)) { // no Facebook, quem identifica o post pode estar depois do "?"
    const u = new URL(v); const q = new URLSearchParams();
    for (const k of ['story_fbid', 'fbid', 'v', 'id']) if (u.searchParams.get(k)) q.set(k, u.searchParams.get(k));
    return { link: u.origin + u.pathname + (q.size ? `?${q}` : ''), codigo: null };
  }
  return m ? { link: `https://www.instagram.com/${m[1] === 'reels' ? 'reel' : m[1]}/${m[2]}/`, codigo: m[2] } : { link: v.replace(/[?#].*$/, ''), codigo: null };
}
function lerPublicacao(b) {
  const conta = txt(b.conta, 60, 'conta').replace(/^@/, '').toLowerCase();
  const mediaId = txt(b.mediaId, 40, 'id do post', false);
  const { link, codigo } = arrumarLink(txt(b.link, 300, 'link', false));
  if (!mediaId && !link) throw falha(400, 'Faltou o link ou o id do post.');
  return {
    // Legenda comprida é cortada, nunca recusada: o post já saiu.
    chave: `post:${mediaId || codigo || link}`, texto: Array.from(String(b.legenda || '').trim()).slice(0, 2200).join('') || null, quando: data(b.quando),
    dados: { conta, formato: txt(b.formato, 20, 'formato', false), link, mediaId, codigo, colaboradoras: (Array.isArray(b.colaboradoras) ? b.colaboradoras : []).slice(0, 10).map((x) => String(x).slice(0, 60)) },
  };
}

const acharPost = (db, d) => db.criacaoRegistro.findFirst({ where: { tipo: 'publicacao', OR: ['mediaId', 'codigo', 'link'].filter((k) => d[k]).map((k) => ({ dados: { path: [k], equals: d[k] } })) } });

async function publicar(db, pecaId, b, quem) {
  const x = lerPublicacao(b);
  // O post que saiu pela API entra no registro em qualquer situação da peça, até se ela foi reprovada
  // enquanto o Instagram processava. Só a anotação feita à mão exige peça aprovada.
  const jaSaiu = quem.canal === 'instagram';
  const p = !pecaId ? null : jaSaiu ? await buscar(db, pecaId).catch(() => null) : await exigirAprovada(db, pecaId);
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('criacao-post'))`; // o mesmo post por dois caminhos ao mesmo tempo
    const marcar = () => (p ? tx.criacaoPeca.updateMany({ where: { id: p.id, status: 'aprovada' }, data: { status: 'publicada', updatedAt: new Date() } }) : null);
    const ja = await acharPost(tx, x.dados);
    if (!ja) {
      const reg = registro(p ? p.id : null, 'publicacao', quem, x);
      await tx.criacaoRegistro.create({ data: reg });
      await marcar();
      return { registrado: true, id: reg.id };
    }
    // Já estava: completa o que faltava (id, link) e liga à peça, se ainda não tinha uma.
    const ligar = p && !ja.pecaId;
    const dados = { ...ja.dados };
    for (const k of ['link', 'mediaId', 'codigo', 'formato']) if (!dados[k] && x.dados[k]) dados[k] = x.dados[k];
    await tx.criacaoRegistro.update({ where: { id: ja.id }, data: { dados, ...(ligar ? { pecaId: p.id } : {}) } });
    if (ligar) await marcar();
    return ligar ? { registrado: true, id: ja.id, motivo: 'O post já estava registrado e agora está ligado à peça.' } : { registrado: false, motivo: 'Esse post já estava registrado.' };
  });
}

// Para os caminhos que publicam no Instagram sem peça: registra e nunca atrapalha o post, que já saiu.
const anotarPost = (db, pecaId, b, quem) => publicar(db, pecaId, b, { ...quem, canal: 'instagram' })
  .catch((e) => { console.error('[criacao] post saiu, mas não entrou no registro:', e.message); return { registrado: false, motivo: 'Saiu no Instagram, mas não entrou no registro.' }; });

// Post apagado pela API: a linha continua no histórico, com a data em que saiu do ar.
async function anotarApagado(db, mediaId, permalink) {
  try {
    const ja = await acharPost(db, { mediaId: String(mediaId), ...(permalink ? arrumarLink(permalink) : {}) });
    if (ja) await db.criacaoRegistro.update({ where: { id: ja.id }, data: { dados: { ...ja.dados, apagadoEm: new Date().toISOString() } } });
  } catch (e) { console.error('[criacao] post apagado, mas o registro não mudou:', e.message); }
}

// Peça que ficou pronta antes deste registro existir. Entra marcada como histórico, com o resultado
// verdadeiro do conferidor, sem fingir que passou pela sequência.
async function importar(db, b, quem) {
  const ctx = txt(b.contexto, 20000, 'contexto');
  const pasta = txt(b.pasta, 120, 'pasta');
  if (!['aprovada', 'reprovada', 'publicada'].includes(b.status)) throw falha(400, 'Histórico: aprovada, reprovada ou publicada.');
  const q = { ...quem, canal: 'importacao' };
  const t = b.texto ? lerTexto(b.texto, ctx) : null;
  const c = t ? conferirTexto(ctx, t, b.marca) : null;
  const cena = txt(b.ideia, 2000, 'ideia', false);
  const quando = data(b.quando);
  const id = novoId();
  const regs = [registro(id, 'contexto', q, { texto: ctx, quando })];
  if (cena) regs.push(registro(id, 'ideia', q, { texto: cena, quando }));
  if (t) regs.push(registro(id, 'texto', q, { texto: t.titulo, dados: { ...t, conferencia: c }, quando }));
  for (const d of (Array.isArray(b.falas) ? b.falas : []).slice(0, 20)) {
    const decisao = ['aprovada', 'reprovada'].includes(d.decisao) ? d.decisao : null;
    regs.push(registro(id, decisao ? 'decisao' : 'comentario', q, { texto: txt(d.fala, 4000, 'o que o dono disse'), dados: { decisao, regra: txt(d.regra, 2000, 'regra', false) }, quando }));
  }
  for (const x of (Array.isArray(b.publicacoes) ? b.publicacoes : []).slice(0, 30)) regs.push(registro(id, 'publicacao', q, lerPublicacao({ quando: b.quando, ...x })));
  // Só o dia é conhecido: um milésimo entre as linhas guarda a ordem em que foram contadas.
  regs.forEach((r, i) => { r.quando = new Date(r.quando.getTime() + i); });
  for (const r of regs) if (r.tipo === 'publicacao' && await acharPost(db, r.dados)) throw falha(409, `Um dos posts já estava registrado: ${r.dados.link || r.dados.mediaId}.`);
  try {
    await db.$transaction([
      db.criacaoPeca.create({ data: { id, pasta, marca: marcaValida(b.marca), nome: txt(b.nome, 160, 'nome'), status: b.status, contexto: ctx, ...(cena ? { ideia: { cena } } : {}), ...(t ? { texto: t } : {}), conferido: !!(c && c.ok), historico: true, criadoPor: quem.id || null, createdAt: quando, updatedAt: quando } }),
      db.criacaoRegistro.createMany({ data: regs }),
    ]);
  } catch (e) {
    if (e.code === 'P2002') throw falha(409, 'Essa peça ou um dos posts já estava registrado.');
    throw e;
  }
  return ver(db, id);
}

// Cursor com data e id: peças lançadas juntas têm a mesma data, e só a data pularia o resto delas.
function depoisDe(campo, v) {
  if (!v) return null;
  const [t, id] = String(v).split('_');
  const d = data(t);
  return { OR: [{ [campo]: { lt: d } }, ...(ehId(id) ? [{ [campo]: d, id: { lt: id } }] : [])] };
}
const cursor = (campo, linhas, mais) => (mais ? `${linhas[linhas.length - 1][campo].toISOString()}_${linhas[linhas.length - 1].id}` : null);

async function listar(db, { status, marca, busca, antes, limite } = {}) {
  const where = {};
  if (status) { if (!STATUS.includes(status)) throw falha(400, 'Situação inválida.'); where.status = status; }
  if (marca) where.marca = marcaValida(marca);
  if (busca) where.OR = ['nome', 'contexto'].map((k) => ({ [k]: { contains: String(busca).slice(0, 80), mode: 'insensitive' } }));
  if (antes) where.AND = [depoisDe('updatedAt', antes)];
  const take = Math.min(50, Math.max(1, Number(limite) || 20));
  const [pecas, grupos] = await Promise.all([
    db.criacaoPeca.findMany({ where, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], take: take + 1, select: { id: true, pasta: true, marca: true, nome: true, status: true, conferido: true, historico: true, createdAt: true, updatedAt: true } }),
    db.criacaoPeca.groupBy({ by: ['status'], _count: { _all: true } }),
  ]);
  const pagina = pecas.slice(0, take);
  const imgs = await db.criacaoImagem.findMany({ where: { pecaId: { in: pagina.map((p) => p.id) } }, orderBy: { createdAt: 'desc' }, select: { id: true, pecaId: true, formato: true } });
  const capa = (id) => { const m = imgs.filter((x) => x.pecaId === id); return (m.find((x) => x.formato === 'feed') || m[0] || {}).id || null; };
  return { pecas: pagina.map((p) => ({ ...p, capa: capa(p.id) })), mais: pecas.length > take, proximo: cursor('updatedAt', pagina, pecas.length > take), total: Object.fromEntries(grupos.map((g) => [g.status, g._count._all])), marcas: MARCAS };
}

async function ver(db, id) {
  const p = await buscar(db, id);
  const [registros, imagens] = await Promise.all([
    db.criacaoRegistro.findMany({ where: { pecaId: p.id }, orderBy: [{ quando: 'asc' }, { createdAt: 'asc' }], take: 300, select: { id: true, tipo: true, texto: true, dados: true, canal: true, autorId: true, quando: true } }),
    db.criacaoImagem.findMany({ where: { pecaId: p.id }, orderBy: { createdAt: 'asc' }, select: { id: true, formato: true, createdAt: true } }),
  ]);
  const ids = [...new Set(registros.map((r) => r.autorId).filter(Boolean))];
  const nomes = new Map((ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : []).map((u) => [u.id, u.name]));
  const reprovou = await ultimaDecisao(db, p.id, 'reprovada');
  return { ...p, imagens: imagens.map((x) => ({ ...x, antiga: !!(reprovou && !p.historico && x.createdAt <= reprovou) })), registros: registros.map(({ autorId, ...r }) => ({ ...r, autor: nomes.get(autorId) || null })) };
}

async function publicacoes(db, { antes, limite } = {}) {
  const take = Math.min(100, Math.max(1, Number(limite) || 40));
  const rows = await db.criacaoRegistro.findMany({ where: { tipo: 'publicacao', ...(depoisDe('quando', antes) || {}) }, orderBy: [{ quando: 'desc' }, { id: 'desc' }], take: take + 1, select: { id: true, pecaId: true, texto: true, dados: true, quando: true, canal: true } });
  const pagina = rows.slice(0, take);
  const ids = [...new Set(pagina.map((r) => r.pecaId).filter(Boolean))];
  const pecas = new Map((await db.criacaoPeca.findMany({ where: { id: { in: ids } }, select: { id: true, nome: true, marca: true } })).map((p) => [p.id, p]));
  return { publicacoes: pagina.map((r) => ({ ...r, peca: pecas.get(r.pecaId) || null })), mais: rows.length > take, proximo: cursor('quando', pagina, rows.length > take) };
}

// ---------- documentos: a skill e as regras, com todas as versões ----------
async function documentos(db) {
  const docs = await db.criacaoDocumento.findMany({ distinct: ['chave'], orderBy: [{ chave: 'asc' }, { versao: 'desc' }], select: { chave: true, versao: true, titulo: true, createdAt: true } });
  return { documentos: docs.sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR')) };
}
async function documento(db, chave, versao) {
  const d = await db.criacaoDocumento.findFirst({ where: { chave: String(chave), ...(versao ? { versao: Math.trunc(Number(versao)) || 0 } : {}) }, orderBy: { versao: 'desc' }, select: { chave: true, versao: true, titulo: true, conteudo: true, createdAt: true } });
  if (!d) throw falha(404, 'Documento não encontrado.');
  return d;
}
async function salvarDocumento(db, chave, b, quem) {
  if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(String(chave))) throw falha(400, 'Nome do documento inválido.');
  const conteudo = txt(b.conteudo, 1000000, 'conteúdo');
  const titulo = txt(b.titulo, 120, 'título', false) || ((conteudo.match(/^#\s+(.+)$/m) || [])[1] || chave).slice(0, 120);
  const hash = crypto.createHash('sha256').update(conteudo).digest('hex');
  const atual = await db.criacaoDocumento.findFirst({ where: { chave }, orderBy: { versao: 'desc' }, select: { versao: true, hash: true } });
  if (atual && atual.hash === hash) return { chave, versao: atual.versao, mudou: false };
  const versao = atual ? atual.versao + 1 : 1;
  try {
    await db.criacaoDocumento.create({ data: { id: novoId(), chave, versao, titulo, conteudo, hash, autorId: quem.id || null, canal: quem.canal || 'painel' } });
  } catch (e) {
    if (e.code === 'P2002') throw falha(409, 'O documento mudou agora há pouco. Tente de novo.');
    throw e;
  }
  return { chave, versao, mudou: true };
}

module.exports = { MARCAS, FORMATOS, STATUS, CAMPOS_IDEIA, MAX_IMAGEM, criar, contexto, ideia, texto, entregar, decidir, comentar, imagem, exigirAprovada, publicar, anotarPost, anotarApagado, importar, listar, ver, publicacoes, documentos, documento, salvarDocumento };
