// Gestão (seção 16) — monta a página de um mecanismo: título, definição, resumo por item,
// itens (o que é, o que o estudo diz, dado da loja, situação) e lista de fontes.
// Todo resultado é calculado na consulta (regra 11): nada calculado é gravado.
'use strict';

const dados = require('./dados');
const tabelas = require('./tabelas');

// período escolhido na tela; padrão: últimos 30 dias até hoje. O anterior tem o mesmo tamanho.
function periodo(query = {}, now) {
  const hoje = dados.hojeFortaleza(now);
  const ok = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(new Date(s + 'T12:00:00Z').getTime());
  let ate = ok(query.ate) ? query.ate : hoje;
  let de = ok(query.de) ? query.de : dados.somaDias(ate, -29);
  if (de > ate) [de, ate] = [ate, de];
  const dias = dados.diasEntre(de, ate) + 1;
  const ateAnt = dados.somaDias(de, -1);
  const deAnt = dados.somaDias(ateAnt, -(dias - 1));
  return { hoje, de, ate, dias, deAnt, ateAnt };
}

function fontesDe(mod) {
  const vistas = new Map();
  const add = (e) => { if (e && e.fonte && !vistas.has(e.fonte)) vistas.set(e.fonte, e.fonte); };
  (mod.abertura || []).forEach(add);
  for (const it of mod.itens) (it.estudo || []).forEach(add);
  return [...vistas.keys()];
}

function falta(motivo) { return [{ t: 'falta', motivo: motivo || null }]; }

// montagem pura (testável sem banco)
function montar(mod, { loja, ctx, registros = {}, calc = {}, vendedores = [] }) {
  const resumo = calc.resumo || {};
  const sit = calc.itens || {};
  return {
    slug: mod.slug, titulo: mod.titulo, definicao: mod.definicao,
    abertura: mod.abertura || [], topo: calc.topo || [],
    loja, periodo: ctx,
    resumo: mod.itens.map((it) => ({ id: it.id, nome: it.nome, valor: resumo[it.id] == null ? null : resumo[it.id] })),
    itens: mod.itens.map((it) => ({
      id: it.id, nome: it.nome, oQueE: it.oQueE, estudo: it.estudo || [], formula: it.formula || null, decisao: it.decisao || null,
      dadoDaLoja: it.dadoDaLoja || null,
      forms: (mod.tabelas || []).filter((t) => t.item === it.id).map((t) => Object.assign(tabelas.formMeta(t), { registros: registros[t.nome] || [] })),
      situacao: sit[it.id] && sit[it.id].length ? sit[it.id] : falta(),
    })),
    opcoes: { vendedores },
    filtros: calc.filtros || [],
    fontes: fontesDe(mod),
  };
}

async function painel(db, mod, lojaId, query, now) {
  const loja = await dados.loja(db, lojaId);
  const ctx = periodo(query, now);
  // filtros próprios do mecanismo (ex.: esporte no Eixo do Esporte); só os que ele declara
  ctx.filtro = {};
  for (const k of mod.filtros || []) if (query && query[k]) ctx.filtro[k] = String(query[k]).slice(0, 80);
  if (mod.semente) await mod.semente(db, lojaId);
  const registros = {};
  await Promise.all((mod.tabelas || []).map(async (t) => { registros[t.nome] = await tabelas.listar(db, t, lojaId); }));
  const vendedores = await dados.vendedores(db, lojaId);
  ctx.vendedores = vendedores;
  const raw = mod.carregar ? await mod.carregar(db, lojaId, ctx, registros) : {};
  const calc = mod.calcular ? mod.calcular(Object.assign({ registros }, raw), ctx) : {};
  delete ctx.vendedores;
  return montar(mod, { loja, ctx, registros, calc, vendedores });
}

function tabelaDo(mod, nome) {
  const t = (mod.tabelas || []).find((x) => x.nome === nome);
  if (!t) { const e = new Error('tabela inválida'); e.status = 404; throw e; }
  return t;
}

module.exports = { periodo, montar, painel, fontesDe, tabelaDo, falta };
