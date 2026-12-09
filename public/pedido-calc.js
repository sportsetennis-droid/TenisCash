/* Conta do pedido de compra (usada na tela e no teste do servidor — uma conta só).
   O total do pedido é pelo PREÇO DE VENDA do catálogo (dono 08/12/2026: "tira esse estimado, deixa só o preço de venda").
   Custo só entra quando é real, nesta ordem:
     rep      = preço que o dono digitou (o que o representante passou)
     catalogo = PVL escrito no catálogo (preço para o lojista)
     nota     = custo da última NF-e de entrada do mesmo código */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PedidoCalc = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function r2(v) { return Math.round((num(v) + Number.EPSILON) * 100) / 100; }

  function custo(item, order) {
    var o = order || {};
    var manual = o.precos && num(o.precos[item.codigo]);
    if (manual > 0) return { valor: r2(manual), fonte: 'rep' };
    if (num(item.pvl) > 0) return { valor: r2(item.pvl), fonte: 'catalogo' };
    if (item.nota && num(item.nota.custo) > 0) return { valor: r2(item.nota.custo), fonte: 'nota', data: item.nota.data };
    return { valor: 0, fonte: 'sem' };
  }

  function totais(itens, order) {
    // venda/semVenda: todas as peças. custo/pecasCusto: só as que têm custo real, já com o desconto.
    var o = order || {}, porCod = {}, t = { pecas: 0, produtos: 0, cores: 0, venda: 0, semVenda: 0, custo: 0, pecasCusto: 0, semLoja: 0, categorias: {}, lojas: {} };
    itens.forEach(function (i) { porCod[i.codigo] = i; });
    var vistos = {}, vendaComCusto = 0, custoComVenda = 0, fator = 1 - Math.min(90, Math.max(0, num(o.desconto))) / 100;
    function soma(g, k, q, v) { var x = g[k] || (g[k] = { pecas: 0, venda: 0 }); x.pecas += q; x.venda = r2(x.venda + v); }
    Object.keys(o.linhas || {}).forEach(function (k) {
      var p = k.split('|'), loja = p.length === 3 ? p.shift() : '', it = porCod[p[0]]; // "LOJA02|código|cor" ou, sem loja, "código|cor"
      if (!it) return;
      var q = Object.keys(o.linhas[k] || {}).reduce(function (s, z) { return s + Math.max(0, Math.floor(num(o.linhas[k][z]))); }, 0);
      if (!q) return;
      var c = custo(it, o).valor * fator * q, v = Math.max(0, num(it.pdv)) * q;
      t.pecas += q; t.venda += v;
      if (!v) t.semVenda += q;
      if (!loja) t.semLoja += q;
      if (!vistos[p.join('|')]) { vistos[p.join('|')] = 1; t.cores += 1; }
      if (!vistos[p[0]]) { vistos[p[0]] = 1; t.produtos += 1; }
      if (c) { t.custo += c; t.pecasCusto += q; if (v) { vendaComCusto += v; custoComVenda += c; } }
      soma(t.lojas, loja, q, v); soma(t.categorias, it.categoria, q, v);
    });
    t.venda = r2(t.venda); t.custo = r2(t.custo);
    t.markup = custoComVenda > 0 ? Math.round((vendaComCusto / custoComVenda - 1) * 100) : null;
    return t;
  }
  return { custo: custo, totais: totais, r2: r2 };
}));
