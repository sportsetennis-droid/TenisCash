/* Conta do pedido de compra (usada na tela e no servidor — uma conta só).
   Custo de cada produto, nesta ordem:
     rep      = preço que o dono digitou (o que o representante passou)
     catalogo = PVL escrito no catálogo (preço para o lojista)
     nota     = custo da última NF-e de entrada do mesmo código
     estimado = PDV do catálogo × percentual (editável por categoria) — nunca se passa por custo real */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PedidoCalc = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function r2(v) { return Math.round((num(v) + Number.EPSILON) * 100) / 100; }

  function custo(item, order, pctPadrao) {
    var o = order || {};
    var manual = o.precos && num(o.precos[item.codigo]);
    if (manual > 0) return { valor: r2(manual), fonte: 'rep' };
    if (num(item.pvl) > 0) return { valor: r2(item.pvl), fonte: 'catalogo' };
    if (item.nota && num(item.nota.custo) > 0) return { valor: r2(item.nota.custo), fonte: 'nota', data: item.nota.data };
    var pct = num((o.pct || {})[item.categoria]) || num((pctPadrao || {})[item.categoria]);
    if (num(item.pdv) > 0 && pct > 0) return { valor: r2(item.pdv * pct / 100), fonte: 'estimado', pct: pct };
    return { valor: 0, fonte: 'sem' };
  }

  function totais(itens, order, pctPadrao) {
    var o = order || {}, porCod = {}, t = { pecas: 0, produtos: 0, cores: 0, bruto: 0, total: 0, venda: 0, custoComVenda: 0, estimado: 0, semCusto: 0, semLoja: 0, categorias: {}, lojas: {} };
    itens.forEach(function (i) { porCod[i.codigo] = i; });
    var vistos = {}, fator = 1 - Math.min(90, Math.max(0, num(o.desconto))) / 100;
    Object.keys(o.linhas || {}).forEach(function (k) {
      var p = k.split('|'), loja = p.length === 3 ? p.shift() : '', it = porCod[p[0]]; // "LOJA02|código|cor" ou, sem loja, "código|cor"
      if (!it) return;
      var q = Object.keys(o.linhas[k] || {}).reduce(function (s, z) { return s + Math.max(0, Math.floor(num(o.linhas[k][z]))); }, 0);
      if (!q) return;
      var c = custo(it, o, pctPadrao), v = c.valor * q;
      t.pecas += q; t.bruto += v;
      if (!vistos[p.join('|')]) { vistos[p.join('|')] = 1; t.cores += 1; }
      if (!loja) t.semLoja += q;
      var lj = t.lojas[loja] || (t.lojas[loja] = { pecas: 0, total: 0 });
      lj.pecas += q; lj.total += v * fator;
      if (!vistos[p[0]]) { vistos[p[0]] = 1; t.produtos += 1; }
      if (c.fonte === 'estimado') t.estimado += v * fator;
      if (c.fonte === 'sem') t.semCusto += q;
      if (num(it.pdv) > 0) { t.venda += it.pdv * q; t.custoComVenda += v * fator; }
      var g = t.categorias[it.categoria] || (t.categorias[it.categoria] = { pecas: 0, total: 0 });
      g.pecas += q; g.total += v * fator;
    });
    t.total = r2(t.bruto * fator); t.bruto = r2(t.bruto); t.desconto = r2(t.bruto - t.total);
    t.venda = r2(t.venda); t.estimado = r2(t.estimado); t.custoComVenda = r2(t.custoComVenda);
    t.markup = t.custoComVenda > 0 ? Math.round((t.venda / t.custoComVenda - 1) * 100) : null;
    Object.keys(t.lojas).forEach(function (l) { t.lojas[l].total = r2(t.lojas[l].total); });
    Object.keys(t.categorias).forEach(function (c) { t.categorias[c].total = r2(t.categorias[c].total); });
    return t;
  }
  return { custo: custo, totais: totais, r2: r2 };
}));
