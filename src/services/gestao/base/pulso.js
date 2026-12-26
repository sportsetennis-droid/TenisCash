// Gestão — pulso da loja: a saúde dos 15 mecanismos de uma vez, para o centro de comando.
// Não calcula nada novo: lê o painel que cada mecanismo já monta e só classifica cada item
// (tem dado, falta dado, alerta vermelho, atenção amarela, verde). Nada é gravado.
'use strict';

const engine = require('./engine');

// cores que vêm nos valores tipados (V) dos mecanismos
function coresDe(valor, acc) {
  if (!valor || typeof valor !== 'object') return acc;
  if (Array.isArray(valor)) { valor.forEach((v) => coresDe(v, acc)); return acc; }
  if (valor.cor) acc[valor.cor] = (acc[valor.cor] || 0) + 1;
  for (const k of ['v', 'variacao', 'linhas', 'nos']) if (valor[k] && typeof valor[k] === 'object') coresDe(valor[k], acc);
  return acc;
}

const temV = (x) => !!x && x.v !== null && x.v !== undefined;
// item tem dado quando algum bloco traz número de verdade; texto, aviso e simulador sozinhos não contam
function blocoComDado(b) {
  if (!b) return false;
  if (b.t === 'kv') return (b.linhas || []).some((l) => temV(l.v));
  if (b.t === 'tabela') return (b.linhas || []).length > 0;
  if (b.t === 'arvore') return (b.nos || []).some((n) => temV(n.v));
  return false;
}
function temDado(blocos) { return (blocos || []).some(blocoComDado); }

// status de um item: alerta > atencao > bom > dado > falta
function statusItem(resumoValor, situacao) {
  const cores = coresDe(situacao, coresDe(resumoValor, {}));
  const comDado = temV(resumoValor) || temDado(situacao);
  if (!comDado) return { status: 'falta', cores };
  if (cores.vermelho) return { status: 'alerta', cores };
  if (cores.amarelo) return { status: 'atencao', cores };
  if (cores.verde) return { status: 'bom', cores };
  return { status: 'dado', cores };
}

// resume o painel de um mecanismo (função pura, testável sem banco)
function resumir(p) {
  const itens = p.itens.map((it) => {
    const r = p.resumo.find((x) => x.id === it.id);
    const valor = r ? r.valor : null;
    const s = statusItem(valor, it.situacao);
    return { id: it.id, nome: it.nome, valor, status: s.status, registros: it.forms.reduce((n, f) => n + (f.registros || []).length, 0), lancavel: it.forms.length > 0 };
  });
  const conta = (st) => itens.filter((i) => i.status === st).length;
  const comDado = itens.length - conta('falta');
  return {
    slug: p.slug, titulo: p.titulo, definicao: p.definicao,
    total: itens.length, comDado, cobertura: itens.length ? Math.round((comDado / itens.length) * 1000) / 10 : null,
    alertas: conta('alerta'), atencao: conta('atencao'), bons: conta('bom'),
    itens,
  };
}

// roda os mecanismos com poucas consultas ao mesmo tempo para não esgotar o banco
async function emLotes(lista, n, fn) {
  const out = new Array(lista.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, lista.length) }, async () => {
    while (i < lista.length) { const k = i++; out[k] = await fn(lista[k], k); }
  }));
  return out;
}

const CACHE = new Map(); const TTL = 60 * 1000;

async function pulso(db, lista, lojaId, query = {}, { now, semCache = false } = {}) {
  const ctx = engine.periodo(query, now);
  const chave = [lojaId, ctx.de, ctx.ate].join('|');
  const c = CACHE.get(chave);
  if (!semCache && c && Date.now() - c.em < TTL) return Object.assign({}, c.v, { cache: true });
  const mecanismos = await emLotes(lista, 3, async (mod) => {
    try { return resumir(await engine.painel(db, mod, lojaId, query, now)); } catch (e) {
      if (e.status === 404 && /loja/i.test(e.message || '')) throw e;
      return { slug: mod.slug, titulo: mod.titulo, definicao: mod.definicao, erro: e.message || 'erro', total: mod.itens.length, comDado: 0, cobertura: null, alertas: 0, atencao: 0, bons: 0, itens: [] };
    }
  });
  const total = mecanismos.reduce((s, m) => s + m.total, 0);
  const comDado = mecanismos.reduce((s, m) => s + m.comDado, 0);
  const v = {
    lojaId, periodo: ctx, geradoEm: new Date().toISOString(),
    total, comDado, cobertura: total ? Math.round((comDado / total) * 1000) / 10 : null,
    alertas: mecanismos.reduce((s, m) => s + m.alertas, 0), atencao: mecanismos.reduce((s, m) => s + m.atencao, 0),
    mecanismos,
  };
  CACHE.set(chave, { em: Date.now(), v });
  if (CACHE.size > 200) CACHE.delete(CACHE.keys().next().value);
  return v;
}

function limparCache(lojaId) { for (const k of CACHE.keys()) if (!lojaId || k.startsWith(lojaId + '|')) CACHE.delete(k); }

module.exports = { pulso, resumir, statusItem, limparCache };
