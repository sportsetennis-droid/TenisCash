'use strict';
/* Pedido de compra pelo catálogo do fornecedor. API: /api/pedido-compra. Conta: /pedido-calc.js (a mesma do servidor). */
var QS = new URLSearchParams(location.search);
var CAT = null, PEDS = [], P = null, POR = {}, aberto = null, foco = null;
var F = { cat: '', sec: '', q: '', ord: '', so: '' };
var timer = null, salvando = null, sujo = false, travado = false;

function $(i) { return document.getElementById(i); }
function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function rs(v) { return 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function nu(v) { return Number(v || 0).toLocaleString('pt-BR'); }
function pl(n, a, b) { return nu(n) + ' ' + (n === 1 ? a : b); }
function tk() { try { return localStorage.getItem('tc_admin_token') || localStorage.getItem('tc_token') || ''; } catch (e) { return ''; } }
function msg(t) { var m = $('msg'); m.textContent = t; m.style.display = 'block'; clearTimeout(msg.t); msg.t = setTimeout(function () { m.style.display = 'none'; }, 4000); }
function foto(id) { return id ? '/api/pedido-compra/foto/' + id : ''; }
function dt(d) { return d ? new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza' }) : ''; }
function norm(s) { return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
function numBR(v) { v = String(v).replace(/[^\d,.]/g, ''); if (v.indexOf(',') >= 0) v = v.replace(/\./g, '').replace(',', '.'); return Number(v) || 0; }
function br(v) { return String(v).replace('.', ','); }

function api(p, m, b) {
  var o = { method: m || 'GET', headers: { Authorization: 'Bearer ' + tk() }, cache: 'no-store' };
  if (b) { o.headers['Content-Type'] = 'application/json'; o.body = typeof b === 'string' ? b : JSON.stringify(b); }
  return fetch('/api/pedido-compra' + p, o).then(function (r) {
    return r.json().catch(function () { return {}; }).then(function (j) {
      if (r.ok) return j;
      throw Object.assign(new Error(r.status === 401 || r.status === 403 ? 'Entre no admin para abrir o pedido.' : j.error || 'Não foi possível concluir. Tente de novo.'), { status: r.status });
    });
  });
}

// ---------- contas da tela ----------
var FONTE = { rep: 'preço do representante', catalogo: 'preço de lojista do catálogo', nota: 'custo da última nota', estimado: 'custo estimado', sem: 'sem custo' };
var SELO = { rep: 'representante', catalogo: 'lojista', nota: 'nota', estimado: 'estimado', sem: 'sem custo' };
function custo(i) { return PedidoCalc.custo(i, P, CAT.pct); }
function qtdCor(cod, cor) { var l = P.linhas[cod + '|' + cor] || {}; return Object.keys(l).reduce(function (s, z) { return s + l[z]; }, 0); }
function qtd(i) { return i.cores.reduce(function (s, c) { return s + qtdCor(i.codigo, c.codigo); }, 0); }
function mk(i) { var c = custo(i).valor * (1 - (P.desconto || 0) / 100); return i.pdv && c ? Math.round((i.pdv / c - 1) * 100) : null; }

// ---------- abrir ----------
function iniciar() {
  api('/catalogos').then(function (j) {
    if (!j.catalogos.length) { $('info').textContent = 'Nenhum catálogo carregado ainda.'; throw null; }
    var id = encodeURIComponent(QS.get('c') || j.catalogos[0].id);
    return Promise.all([api('/catalogos/' + id), api('/catalogos/' + id + '/pedidos')]);
  }).then(function (r) {
    CAT = r[0]; PEDS = r[1].pedidos; POR = {};
    CAT.itens.forEach(function (i) { POR[i.codigo] = i; });
    if (!PEDS.length) return api('/catalogos/' + CAT.id + '/pedidos', 'POST', {}).then(function (p) { PEDS = [p]; });
  }).then(function () {
    $('tit').textContent = 'Pedido ' + CAT.marca.charAt(0) + CAT.marca.slice(1).toLowerCase();
    var u = ''; try { u = localStorage.getItem('pc_pedido'); } catch (e) { /* sem armazenamento */ }
    abrirPedido(PEDS.some(function (p) { return p.id === u; }) ? u : PEDS[0].id);
  }).catch(function (e) {
    if (e) $('info').innerHTML = '<span class="erro">' + esc(e.message) + ' <a href="/admin.html">Abrir admin</a></span>';
  });
}
function abrirPedido(id) {
  P = PEDS.find(function (p) { return p.id === id; }); travado = false;
  try { localStorage.setItem('pc_pedido', id); } catch (e) { /* sem armazenamento */ }
  $('ped').innerHTML = PEDS.map(function (p) { return '<option value="' + p.id + '"' + (p.id === id ? ' selected' : '') + '>' + esc(p.nome) + '</option>'; }).join('');
  filtros(); lista(); barra();
}

// ---------- lista ----------
function filtros() {
  var cs = [], ss = [];
  CAT.itens.forEach(function (i) {
    if (cs.indexOf(i.categoria) < 0) cs.push(i.categoria);
    if ((!F.cat || i.categoria === F.cat) && i.secao && ss.indexOf(i.secao) < 0) ss.push(i.secao);
  });
  $('cats').innerHTML = '<button class="chip" data-c="" aria-pressed="' + (!F.cat && !F.so) + '">Tudo</button>' +
    cs.map(function (c) { return '<button class="chip" data-c="' + esc(c) + '" aria-pressed="' + (F.cat === c) + '">' + esc(c) + '</button>'; }).join('') +
    [['ped', 'No pedido'], ['nota', 'Já comprei'], ['lan', 'Lançamentos']].map(function (x) { return '<button class="chip" data-s="' + x[0] + '" aria-pressed="' + (F.so === x[0]) + '">' + x[1] + '</button>'; }).join('');
  if (ss.indexOf(F.sec) < 0) F.sec = '';
  $('sec').innerHTML = '<option value="">Todas as linhas</option>' + ss.map(function (s) { return '<option' + (F.sec === s ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('');
}
function card(i) {
  var c = custo(i), q = qtd(i), t = i.tamanhos;
  var tam = t.length > 1 ? ' · ' + esc(t[0]) + ' a ' + esc(t[t.length - 1]) : t[0] !== 'Único' ? ' · ' + esc(t[0]) : '';
  return '<button class="c' + (q ? ' on' : '') + '" data-i="' + esc(i.codigo) + '">' + (i.lancamento ? '<span class="lan">Lançamento</span>' : '') + (q ? '<span class="q">' + nu(q) + '</span>' : '') +
    '<img loading="lazy" alt="" src="' + foto(i.cores[0].foto) + '"><span class="n">' + esc(i.nome) + '</span>' +
    '<span class="s">' + esc(i.codigo) + ' · ' + pl(i.cores.length, 'cor', 'cores') + tam + (i.estoque || i.vendidos ? '<br>Tem ' + nu(i.estoque) + ' · vendeu ' + nu(i.vendidos) + ' em 12 meses' : '') + '</span>' +
    '<span class="p">' + (c.valor ? rs(c.valor) : '—') + ' <span class="t ' + c.fonte + '">' + SELO[c.fonte] + '</span></span>' +
    '<span class="v">' + (i.pdv ? 'Vende a ' + rs(i.pdv) : 'Sem preço de venda no catálogo') + '</span></button>';
}
function lista() {
  var q = norm(F.q).split(/\s+/).filter(Boolean);
  var l = CAT.itens.filter(function (i) {
    if ((F.cat && i.categoria !== F.cat) || (F.sec && i.secao !== F.sec)) return false;
    if ((F.so === 'nota' && !i.nota) || (F.so === 'lan' && !i.lancamento) || (F.so === 'ped' && !qtd(i))) return false;
    var t = norm(i.nome + ' ' + i.codigo + ' ' + (i.secao || ''));
    return q.every(function (w) { return t.indexOf(w) >= 0; });
  });
  var o = {
    cmenor: function (a, b) { return (custo(a).valor || 1e9) - (custo(b).valor || 1e9); },
    cmaior: function (a, b) { return custo(b).valor - custo(a).valor; },
    vend: function (a, b) { return b.vendidos - a.vendidos; },
    mk: function (a, b) { return (mk(b) || -1) - (mk(a) || -1); },
  }[F.ord];
  if (o) l.sort(o);
  $('info').textContent = pl(l.length, 'produto', 'produtos') + ' · toque para escolher cor, tamanho e quantidade';
  $('g').innerHTML = l.map(card).join('') || '<p>Nenhum produto neste filtro.</p>';
}
function barra() {
  var t = PedidoCalc.totais(CAT.itens, P, CAT.pct);
  $('tt').textContent = rs(t.total);
  $('tp').textContent = t.pecas ? pl(t.pecas, 'peça', 'peças') + ' · ' + pl(t.produtos, 'produto', 'produtos') + (t.venda ? ' · vende por ' + rs(t.venda) : '') + (t.estimado ? ' · parte estimada' : '') : 'Nenhuma peça escolhida';
  return t;
}

// ---------- salvar sozinho ----------
function mudou() {
  barra(); sujo = true;
  var e = aberto && aberto !== 'ped' && document.querySelector('.c[data-i="' + aberto + '"]');
  if (e) { var d = document.createElement('div'); d.innerHTML = card(POR[aberto]); e.replaceWith(d.firstChild); }
  clearTimeout(timer); timer = setTimeout(salvar, 700);
}
function salvar() {
  if (salvando) return salvando.then(salvar);
  if (travado || !sujo) return Promise.resolve();
  sujo = false; var a = P;
  salvando = api('/pedidos/' + a.id, 'PUT', { versao: a.versao, nome: a.nome, observacao: a.observacao, linhas: a.linhas, precos: a.precos, pct: a.pct, desconto: a.desconto })
    .then(function (r) { a.versao = r.versao; salvando = null; })
    .catch(function (e) {
      salvando = null;
      if (e.status === 409) { travado = true; msg(e.message); return; }
      msg('Não salvou: ' + e.message); sujo = true;
      clearTimeout(timer); timer = setTimeout(salvar, 5000);
    });
  return salvando;
}
window.addEventListener('beforeunload', function (e) { if ((sujo || salvando) && !travado) { salvar(); e.preventDefault(); e.returnValue = ''; } });

// ---------- painel ----------
function abrir(t, b, f) {
  if (!$('veu').classList.contains('on')) foco = document.activeElement;
  $('sht').textContent = t; $('shb').innerHTML = b; $('shf').innerHTML = f; $('shb').scrollTop = 0;
  $('veu').classList.add('on'); document.body.style.overflow = 'hidden'; $('fx').focus();
}
function fechar() {
  if (!aberto) return;
  var c = aberto; aberto = null;
  $('veu').classList.remove('on'); document.body.style.overflow = '';
  if (F.so === 'ped' || c === 'ped') lista();
  var e = document.querySelector('.c[data-i="' + c + '"]') || foco;
  if (e && e.focus) e.focus({ preventScroll: true });
}
function subtotal(i) {
  var q = qtd(i);
  return '<div style="flex:1"><b style="font-size:19px">' + rs(q * custo(i).valor) + '</b><br><small>' + pl(q, 'peça', 'peças') + ' deste produto</small></div><button class="btn" data-a="ok">Pronto</button>';
}
function precos(i) {
  var c = custo(i), m = mk(i);
  return '<dl class="kv"><dt>Custo por peça<br><small>' + FONTE[c.fonte] + (c.fonte === 'nota' ? ' de ' + dt(c.data) : c.fonte === 'estimado' ? ' (' + br(c.pct) + '% do preço de venda)' : '') + '</small></dt><dd class="big">' + (c.valor ? rs(c.valor) : '—') + '</dd>' +
    (i.pdv ? '<dt>Preço de venda do catálogo</dt><dd>' + rs(i.pdv) + '</dd>' : '') +
    (m != null ? '<dt>Markup' + (P.desconto ? ' já com o desconto' : '') + '</dt><dd' + (m < 100 ? ' style="color:var(--bad)"' : '') + '>' + m + '%</dd>' : '') + '</dl>' +
    (m != null && m < 100 ? '<p class="av">Vendendo pelo preço do catálogo, o markup fica abaixo do mínimo de 100%.</p>' : '');
}
function corHtml(i, c) {
  var l = P.linhas[i.codigo + '|' + c.codigo] || {}, nome = c.nome || c.sigla;
  return '<div class="cor" data-k="' + esc(c.codigo) + '"><div class="ch"><img loading="lazy" alt="' + esc(nome) + '" src="' + foto(c.foto) + '"><div class="ct"><b>' + esc(nome) + '</b><span>' + esc(c.codigo + ' - ' + c.sigla) + '</span>' +
    (c.estoque || c.vendidos ? '<span>Tem ' + nu(c.estoque) + ' nas lojas · vendeu ' + nu(c.vendidos) + ' em 12 meses</span>' : '') + '</div></div><div class="tz">' +
    i.tamanhos.map(function (t) {
      var q = l[t] || 0;
      return '<div class="z' + (q ? ' on' : '') + '"><button data-d="-1" aria-label="Tirar um: ' + esc(nome + ', ' + t) + '">−</button><label>' + esc(t) + '<input type="number" inputmode="numeric" min="0" max="9999" data-t="' + esc(t) + '" value="' + q + '"></label><button data-d="1" aria-label="Pôr um: ' + esc(nome + ', ' + t) + '">+</button></div>';
    }).join('') + '</div><div class="rap">' + (i.tamanhos.length === 1 ? '<button data-r="6">+6</button><button data-r="12">+12</button>' : '<button data-r="1">+1 de cada tamanho</button>') + '<button data-r="0">Limpar cor</button></div></div>';
}
function produto(cod) {
  var i = POR[cod];
  var f = Object.keys(i.ficha || {}).map(function (k) { return '<dt>' + esc(k.charAt(0) + k.slice(1).toLowerCase()) + '</dt><dd>' + esc(i.ficha[k]) + '</dd>'; }).join('');
  abrir(i.nome, '<div id="pr">' + precos(i) + '</div><div class="pc"><label for="pm">Preço que o representante passou</label><input class="in" id="pm" inputmode="decimal" placeholder="R$" value="' + (P.precos[cod] ? br(P.precos[cod].toFixed(2)) : '') + '"></div>' +
    i.cores.map(function (c) { return corHtml(i, c); }).join('') + (f ? '<details><summary>Ficha do produto</summary><dl class="kv ficha">' + f + '</dl></details>' : ''), subtotal(i));
  aberto = cod;
}
function por(cor, t, q) {
  var k = aberto + '|' + cor, l = P.linhas[k] || (P.linhas[k] = {});
  q = Math.max(0, Math.min(9999, Math.floor(Number(q) || 0)));
  if (q) l[t] = q; else delete l[t];
  if (!Object.keys(l).length) delete P.linhas[k];
  return q;
}
function pinta(cx) { cx.querySelectorAll('.z').forEach(function (z) { z.classList.toggle('on', Number(z.querySelector('input').value) > 0); }); }

// ---------- resumo e envio ----------
function linhasPedido() {
  var r = [];
  CAT.itens.forEach(function (i) {
    i.cores.forEach(function (c) {
      var l = P.linhas[i.codigo + '|' + c.codigo];
      if (l) r.push({ i: i, c: c, l: l, q: qtdCor(i.codigo, c.codigo), t: i.tamanhos.filter(function (t) { return l[t]; }) });
    });
  });
  return r;
}
function totalPecas(ls) { return pl(ls.reduce(function (a, x) { return a + x.q; }, 0), 'peça', 'peças'); }
function tams(x) { return x.t.map(function (t) { return t + ': ' + x.l[t]; }).join(' · '); }
function pedido() {
  var ls = linhasPedido();
  abrir('Resumo do pedido', '<label>Nome do pedido<input class="in" id="pn" maxlength="80" value="' + esc(P.nome) + '"></label><div id="res" style="margin-top:14px"></div>' +
    '<div class="pc"><label for="ds">Desconto do representante (%)</label><input class="in" id="ds" inputmode="decimal" value="' + br(P.desconto || 0) + '"></div>' +
    '<details><summary>Como o custo estimado é calculado</summary><p class="info">O catálogo traz o preço de venda ao consumidor. Onde já existe nota da marca, vale o custo da última nota. No resto, vale o percentual que as ' + nu(CAT.notas) + ' referências com nota mostram. Se o representante passar outro, mude aqui.</p>' +
    Object.keys(CAT.pct).map(function (c, n) { return '<div class="pc"><label for="pp' + n + '">' + esc(c) + ' (%)</label><input class="in" id="pp' + n + '" inputmode="decimal" data-p="' + esc(c) + '" value="' + br(P.pct[c] || CAT.pct[c]) + '"></div>'; }).join('') + '</details>' +
    '<h3>Mandar para o representante</h3><p class="info" style="margin:0">Vai só código, cor, tamanho e quantidade. Seus custos não aparecem.</p>' +
    '<div class="ac"><button class="btn b2" data-a="cop">Copiar texto</button><button class="btn b2" data-a="csv">Baixar planilha</button><button class="btn b2" data-a="pdf">Imprimir ou PDF</button><button class="btn b3" data-a="del">Apagar pedido</button></div>' +
    '<h3>Itens</h3>' + (ls.map(function (x) {
      return '<button class="li" data-i="' + esc(x.i.codigo) + '"><img alt="" loading="lazy" src="' + foto(x.c.foto) + '"><div><b>' + esc(x.i.nome) + '</b><span>' + esc(x.i.codigo + ' · ' + x.c.codigo + ' - ' + (x.c.nome || x.c.sigla)) + '</span><span>' + esc(tams(x)) + '</span></div><strong>' + rs(x.q * custo(x.i).valor) + '</strong></button>';
    }).join('') || '<p>Nenhuma peça escolhida.</p>'), '<button class="btn" data-a="ok" style="flex:1">Continuar escolhendo</button>');
  aberto = 'ped'; resumo(barra());
}
function resumo(t) {
  $('res').innerHTML = '<dl class="kv"><dt>Total do pedido</dt><dd class="big">' + rs(t.total) + '</dd><dt>Peças</dt><dd>' + nu(t.pecas) + '</dd>' + (t.desconto ? '<dt>Desconto</dt><dd>− ' + rs(t.desconto) + '</dd>' : '') +
    Object.keys(t.categorias).map(function (c) { return '<dt>' + esc(c) + ' (' + pl(t.categorias[c].pecas, 'peça', 'peças') + ')</dt><dd>' + rs(t.categorias[c].total) + '</dd>'; }).join('') +
    (t.venda ? '<dt>Venda pelo preço do catálogo</dt><dd>' + rs(t.venda) + '</dd><dt>Markup médio</dt><dd>' + t.markup + '%</dd>' : '') + '</dl>' +
    (t.estimado ? '<p class="av">' + rs(t.estimado) + ' deste total são custo estimado. Confirme com o representante antes de fechar.</p>' : '');
}
function texto() {
  var ls = linhasPedido(), u = '', s = '*' + P.nome + ' — ' + CAT.marca + '*\n';
  ls.forEach(function (x) {
    if (u !== x.i.codigo) { s += '\n*' + x.i.codigo + '* ' + x.i.nome + '\n'; u = x.i.codigo; }
    s += 'Cor ' + x.c.codigo + ' - ' + x.c.sigla + ' → ' + (x.i.tamanhos[0] === 'Único' ? pl(x.q, 'peça', 'peças') : tams(x) + ' (' + pl(x.q, 'peça', 'peças') + ')') + '\n';
  });
  return s + '\nTotal: ' + totalPecas(ls);
}
function planilha() {
  var l = [['Código', 'Produto', 'Código da cor', 'Cor', 'Tamanho', 'Quantidade']];
  linhasPedido().forEach(function (x) { x.t.forEach(function (t) { l.push([x.i.codigo, x.i.nome, x.c.codigo, x.c.sigla, t.replace(/^(\d+)-(\d+)$/, '$1 a $2'), x.l[t]]); }); });
  var c = '﻿' + l.map(function (r) { return r.map(function (v) { return '"' + String(v).replace(/"/g, '""') + '"'; }).join(';'); }).join('\r\n');
  var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([c], { type: 'text/csv;charset=utf-8' }));
  a.download = P.nome.replace(/[^\wÀ-ú -]/g, '-') + '.csv'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
}
function imprimir() {
  var ls = linhasPedido();
  $('papel').innerHTML = '<h2>' + esc(P.nome) + ' — ' + esc(CAT.marca) + '</h2><table><tr><th></th><th>Código</th><th>Produto</th><th>Cor</th><th>Tamanhos</th><th>Qtd</th></tr>' +
    ls.map(function (x) { return '<tr><td><img src="' + foto(x.c.foto) + '"></td><td>' + esc(x.i.codigo) + '</td><td>' + esc(x.i.nome) + '</td><td>' + esc(x.c.codigo + ' - ' + x.c.sigla) + '</td><td>' + esc(tams(x)) + '</td><td>' + x.q + '</td></tr>'; }).join('') + '</table><p><b>Total: ' + totalPecas(ls) + '</b></p>';
  Promise.all([].map.call($('papel').querySelectorAll('img'), function (m) { return m.decode().catch(function () { /* imprime sem a foto */ }); })).then(function () { window.print(); });
}
function copiar(b) {
  var t = texto(), manual = function () {
    var d = document.createElement('textarea'); d.className = 'in'; d.style.height = '200px'; d.value = t; b.parentNode.after(d); d.select(); msg('Selecione e copie o texto');
  };
  if (!navigator.clipboard) return manual();
  navigator.clipboard.writeText(t).then(function () { msg('Texto copiado. Cole no WhatsApp.'); }).catch(manual);
}
function apagar() {
  if (!confirm('Apagar "' + P.nome + '"?')) return;
  clearTimeout(timer); sujo = false;
  Promise.resolve(salvando).then(function () { return api('/pedidos/' + P.id, 'DELETE'); }).then(function () {
    PEDS = PEDS.filter(function (x) { return x !== P; }); fechar();
    if (PEDS.length) abrirPedido(PEDS[0].id); else iniciar();
  }).catch(function (x) { msg(x.message); });
}

// ---------- eventos ----------
$('g').onclick = function (e) { var c = e.target.closest('.c'); if (c) produto(c.dataset.i); };
$('cats').onclick = function (e) {
  var b = e.target.closest('.chip'); if (!b) return;
  if (b.dataset.s) F.so = F.so === b.dataset.s ? '' : b.dataset.s;
  else { F.cat = b.dataset.c; F.sec = ''; if (!F.cat) F.so = ''; }
  var x = $('cats').scrollLeft; filtros(); $('cats').scrollLeft = x; lista();
};
$('q').oninput = function () { F.q = this.value; if (CAT) lista(); };
$('sec').onchange = function () { F.sec = this.value; lista(); };
$('ord').onchange = function () { F.ord = this.value; if (CAT) lista(); };
$('verp').onclick = function () { if (P) pedido(); };
$('fx').onclick = fechar;
$('veu').onclick = function (e) { if (e.target === this) fechar(); };
document.addEventListener('keydown', function (e) {
  if (!aberto) return;
  if (e.key === 'Escape') return fechar();
  if (e.key !== 'Tab') return;
  var f = [].filter.call($('veu').querySelectorAll('button,input,summary,textarea'), function (x) { return x.offsetParent; });
  if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
  else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
});
$('ped').onchange = function () {
  var v = this.value; clearTimeout(timer);
  salvar().then(function () { if (sujo) { $('ped').value = P.id; return; } abrirPedido(v); });
};
$('novo').onclick = function () {
  if (!CAT) return;
  clearTimeout(timer);
  salvar().then(function () {
    if (sujo) return null;
    return api('/catalogos/' + CAT.id + '/pedidos', 'POST', { nome: 'Pedido ' + (PEDS.length + 1) + ' · ' + new Date().toLocaleDateString('pt-BR') });
  }).then(function (p) { if (p) { PEDS.unshift(p); abrirPedido(p.id); msg('Pedido novo aberto'); } }).catch(function (e) { msg(e.message); });
};
$('shb').onclick = function (e) {
  var b = e.target.closest('button'); if (!b) return;
  if (b.dataset.i) return produto(b.dataset.i);
  if (b.dataset.a) return ({ cop: copiar, csv: planilha, pdf: imprimir, del: apagar })[b.dataset.a](b);
  var cx = b.closest('.cor'); if (!cx) return;
  var k = cx.dataset.k;
  if (b.dataset.d) { var n = b.parentNode.querySelector('input'); n.value = por(k, n.dataset.t, Number(n.value) + Number(b.dataset.d)); }
  else cx.querySelectorAll('input').forEach(function (x) { x.value = por(k, x.dataset.t, b.dataset.r === '0' ? 0 : Number(x.value) + Number(b.dataset.r)); });
  pinta(cx); $('shf').innerHTML = subtotal(POR[aberto]); mudou();
};
$('shb').oninput = function (e) {
  var n = e.target;
  if (n.dataset.t) { por(n.closest('.cor').dataset.k, n.dataset.t, n.value); pinta(n.closest('.cor')); $('shf').innerHTML = subtotal(POR[aberto]); return mudou(); }
  if (n.id === 'pm') {
    var v = numBR(n.value);
    if (v > 0) P.precos[aberto] = PedidoCalc.r2(v); else delete P.precos[aberto];
    $('pr').innerHTML = precos(POR[aberto]); $('shf').innerHTML = subtotal(POR[aberto]); return mudou();
  }
  if (n.id === 'ds') P.desconto = Math.min(90, numBR(n.value));
  else if (n.dataset.p) { var p = numBR(n.value); if (p >= 1 && p <= 100) P.pct[n.dataset.p] = p; else delete P.pct[n.dataset.p]; }
  else if (n.id === 'pn') { P.nome = n.value.trim() || P.nome; $('ped').selectedOptions[0].textContent = P.nome; }
  else return;
  mudou(); resumo(barra());
};
$('shb').addEventListener('focusin', function (e) { if (e.target.dataset.t) e.target.select(); });
$('shb').addEventListener('focusout', function (e) {
  var n = e.target; if (!n.dataset.t || !aberto) return;
  n.value = (P.linhas[aberto + '|' + n.closest('.cor').dataset.k] || {})[n.dataset.t] || 0;
});
$('shf').onclick = function (e) { if (e.target.closest('[data-a=ok]')) fechar(); };
$('imp').onchange = function () {
  var fs = [].slice.call(this.files), r = []; if (!fs.length) return;
  fs.reduce(function (p, f, i) {
    return p.then(function () { $('info').textContent = 'Carregando ' + (i + 1) + ' de ' + fs.length + '…'; return f.text(); })
      .then(function (t) { return api('/catalogos', 'POST', t); }).then(function (j) { r.push(j.categoria + ': ' + j.produtos); });
  }, Promise.resolve()).then(function () { msg('Catálogo carregado: ' + r.join(', ')); iniciar(); })
    .catch(function (e) { $('info').textContent = 'Não carregou: ' + e.message; });
  this.value = '';
};
if (QS.get('carregar') === '1') $('imp').style.display = 'block';
iniciar();
