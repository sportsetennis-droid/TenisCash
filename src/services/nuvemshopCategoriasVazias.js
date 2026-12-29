// =====================================================================
// CATEGORIAS VAZIAS DA LOJA ONLINE (dono 2026-12-29: "Tira.")
// Categoria sem nenhum produto publicado (nem nas subcategorias) sai do menu:
// fica OCULTA, nunca é apagada. Quando receber produto, volta sozinha.
// Só reexibe o que ELE ocultou; categoria ocultada à mão continua oculta.
// Fora da regra: "ofertas-placa-*" (o QR das placas das lojas abre essas páginas)
// categoria criada há menos de 24 h (o produto pode estar subindo) e a gêmea vazia
// de uma categoria cheia no mesmo endereço (a loja abre a cheia; o menu pode apontar para a vazia).
// A API não devolve categoria oculta na lista (conferido em 29/12), por isso guardamos
// {id, caminho, dentro: [ids das subcategorias]} de cada uma que ocultamos.
// Liga com NS_OCULTAR_VAZIAS=1; sem isso só calcula e mostra em /api/health.
// =====================================================================
const cron = require('node-cron');
const TZ = 'America/Fortaleza';
const CHAVE = 'ns_categorias_vazias_ocultas';
const MAX_PRODUTOS = 20000;
const DIA = 24 * 60 * 60 * 1000;
const state = { ligado: process.env.NS_OCULTAR_VAZIAS === '1', rodando: false, ultimaEm: null, erro: null, resultado: null };

const texto = (v) => String((v && typeof v === 'object' ? v.pt || Object.values(v)[0] : v) || '');

// Conta pura: recebe a árvore, os produtos e o que já foi ocultado aqui; devolve o que fazer.
function planejar(categorias, produtos, ocultadasAqui = [], agora = Date.now()) {
  const porId = new Map(categorias.map((c) => [String(c.id), c]));
  const pai = (c) => (c.parent ? porId.get(String(c.parent)) : null);
  const cadeia = (c) => { const r = []; const visto = new Set(); while (c && !visto.has(c)) { visto.add(c); r.unshift(c); c = pai(c); } return r; };
  const caminho = (c) => cadeia(c).map((x) => texto(x.handle)).join('/');
  const cheias = new Set();
  const novas = new Set();
  for (const p of produtos) {
    if (p.published === false) continue;
    for (const k of p.categories || []) for (const c of cadeia(porId.get(String(k && typeof k === 'object' ? k.id : k)))) cheias.add(String(c.id));
  }
  for (const c of categorias) if (agora - new Date(c.created_at || 0).getTime() < DIA) for (const x of cadeia(c)) novas.add(String(x.id));
  const nossas = new Map(ocultadasAqui.map((o) => [String(o.id), o]));
  const comProduto = new Set(cheias);
  for (const p of produtos) if (p.published !== false) for (const k of p.categories || []) comProduto.add(String(k && typeof k === 'object' ? k.id : k));
  const mostrar = ocultadasAqui.filter((o) => [o.id, ...(o.dentro || [])].some((id) => comProduto.has(String(id))));
  const vaiMostrar = new Set(mostrar.map((o) => String(o.id)));
  const protegida = (c) => cadeia(c).some((x) => /^ofertas-placa/.test(texto(x.handle)));
  const caminhosCheios = new Set(categorias.filter((c) => cheias.has(String(c.id))).map(caminho));
  const podeOcultar = (c) => !caminhosCheios.has(caminho(c)) && !cheias.has(String(c.id)) && !novas.has(String(c.id)) && !protegida(c);
  const oculta = (c) => (c.visibility === 'hidden' || nossas.has(String(c.id))) && !vaiMostrar.has(String(c.id));
  // Só a ponta do ramo: categoria oculta abre a de cima, mas a filha de uma oculta dá 404,
  // e o menu do computador (fixo no tema) ainda leva a ela. Os ramos inteiros ocultados
  // em 29/12 têm redirecionamento 301 no painel.
  const temFilha = (c) => categorias.some((x) => String(x.parent || '') === String(c.id))
    || ocultadasAqui.some((o) => !vaiMostrar.has(String(o.id)) && String(o.caminho || '').startsWith(`${caminho(c)}/`));
  const ocultar = categorias.filter((c) => podeOcultar(c) && !oculta(c) && !temFilha(c) && !cadeia(c).slice(0, -1).some(oculta));
  const jaOcultas = categorias.filter((c) => c.visibility === 'hidden' && !nossas.has(String(c.id)));
  const resumo = (c) => ({ id: c.id, caminho: caminho(c) });
  return { ocultar: ocultar.map((c) => ({ ...resumo(c), dentro: categorias.filter((x) => x !== c && cadeia(x).includes(c)).map((x) => x.id) })), mostrar, ocultasAMao: jaOcultas.map(resumo), comProduto: cheias.size };
}

async function rodar({ prisma, ns, connection, aplicar = state.ligado } = {}) {
  if (state.rodando) return { pulou: true };
  state.rodando = true;
  try {
    prisma = prisma || require('../middleware').prisma;
    ns = ns || require('./nuvemshop');
    const conn = connection || await prisma.nuvemshopConnection.findFirst({ where: { status: 'active' }, orderBy: { createdAt: 'desc' } });
    if (!conn) throw new Error('sem conexão ativa com a Nuvemshop');
    const categorias = await ns.fetchAllPages(conn, '/categories', { perPage: 100, max: 3000 });
    const produtos = await ns.fetchAllPages(conn, '/products?fields=id,published,categories', { perPage: 200, max: MAX_PRODUTOS });
    // Leitura incompleta esconderia categoria cheia: na dúvida, não mexe em nada.
    if (!categorias.length || !produtos.length || produtos.length >= MAX_PRODUTOS) throw new Error(`leitura incompleta (${categorias.length} categorias, ${produtos.length} produtos)`);
    if (!categorias.some((c) => c.visibility)) throw new Error('a API não devolveu a visibilidade das categorias');
    const linha = await prisma.config.findUnique({ where: { key: CHAVE } });
    const nossas = new Map((linha ? JSON.parse(linha.value) : []).map((o) => [String(o.id), o]));
    const plano = planejar(categorias, produtos, [...nossas.values()]);
    const falhas = [];
    const salvar = () => prisma.config.upsert({ where: { key: CHAVE }, update: { value: JSON.stringify([...nossas.values()]) }, create: { id: CHAVE, key: CHAVE, value: JSON.stringify([...nossas.values()]) } });
    if (aplicar) {
      for (const [lista, visibility] of [[plano.mostrar, 'visible'], [plano.ocultar, 'hidden']]) {
        for (const c of lista) {
          const id = String(c.id);
          try {
            // Registra antes de ocultar: se cair no meio, ainda sabe que foi ele e consegue reexibir.
            if (visibility === 'hidden') { nossas.set(id, c); await salvar(); }
            const depois = await ns.nuvemshopApi(conn, 'PUT', `/categories/${id}`, { visibility });
            if (!depois || depois.visibility !== visibility) throw new Error(`a loja respondeu visibilidade "${depois && depois.visibility}"`);
            if (visibility === 'visible') { nossas.delete(id); await salvar(); }
          } catch (e) { falhas.push({ id: c.id, caminho: c.caminho, erro: String(e.message).slice(0, 200) }); }
          if (falhas.length >= 3) break; // algo mudou na API: para em vez de insistir
        }
      }
    }
    state.erro = null;
    state.resultado = { aplicou: !!aplicar, categorias: categorias.length, produtos: produtos.length, ...plano, ocultadasAqui: nossas.size, falhas };
    return state.resultado;
  } catch (e) {
    state.erro = String(e.message).slice(0, 300);
    return { erro: state.erro };
  } finally {
    state.rodando = false;
    state.ultimaEm = new Date().toISOString();
  }
}

function iniciar() {
  setTimeout(() => rodar().catch(() => {}), 90 * 1000);
  cron.schedule('*/30 * * * *', () => rodar().catch(() => {}), { timezone: TZ });
  console.log(`[ns-categorias-vazias] a cada 30 min (${state.ligado ? 'ligado' : 'só calcula'})`);
}

module.exports = { planejar, rodar, iniciar, estado: () => JSON.parse(JSON.stringify(state)) };
