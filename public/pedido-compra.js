'use strict';
/* Pedido de compra pelo catálogo do fornecedor. API: /api/pedido-compra. Conta: /pedido-calc.js (a mesma do servidor). */
var QS = new URLSearchParams(location.search);
var CAT = null, PEDS = [], P = null, POR = {}, aberto = null, foco = null, LJ = '';
var F = { cat: '', sec: '', q: '', ord: '', so: '' };
var timer = null, salvando = null, sujo = false, travado = false;

function $(i) { return document.getElementById(i); }
function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function rs(v) { return 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function nu(v) { return Number(v || 0).toLocaleString('pt-BR'); }
function pl(n, a, b) { return nu(n) + ' ' + (n === 1 ? a : b); }
function tk() { try { return localStorage.getItem('pc_token') || localStorage.getItem('tc_admin_token') || localStorage.getItem('loja_token') || localStorage.getItem('tc_token') || ''; } catch (e) { return ''; } }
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
      throw Object.assign(new Error(r.status === 401 ? 'Entre com seu WhatsApp e sua senha.' : j.error || 'Não foi possível concluir. Tente de novo.'), { status: r.status });
    });
  });
}

// ---------- contas da tela ----------
// dono 10/12/2026: "Proibido colocar custo" — esta tela só mostra preço de venda.
// linha do pedido: "LOJA02|código|cor" (sem loja: "código|cor", só em pedido feito antes da escolha por loja)
function chave(loja, cod, cor) { return (loja ? loja + '|' : '') + cod + '|' + cor; }
function qtdCor(loja, cod, cor) { var l = P.linhas[chave(loja, cod, cor)] || {}; return Object.keys(l).reduce(function (s, z) { return s + l[z]; }, 0); }
function qtdLoja(loja, i) { return i.cores.reduce(function (s, c) { return s + qtdCor(loja, i.codigo, c.codigo); }, 0); }
function qtd(i) { return CAT.lojas.reduce(function (s, l) { return s + qtdLoja(l.codigo, i); }, qtdLoja('', i)); }
function loja(c) { return CAT.lojas.find(function (l) { return l.codigo === c; }); }
function tamCor(i, c) { return c.refs ? i.tamanhos.filter(function (t) { return c.refs[t]; }) : i.tamanhos; }
function codCor(c) { if (!c.refs) return c.codigo + ' - ' + c.sigla; return Object.keys(c.refs).map(function (t) { return c.refs[t]; }).filter(function (r, n, a) { return a.indexOf(r) === n; }).join(' · '); }
function marca() { return CAT.marca === CAT.marca.toUpperCase() ? CAT.marca.charAt(0) + CAT.marca.slice(1).toLowerCase() : CAT.marca; }
function preco(i) { return i.pdv || 0; }

// ---------- abrir ----------
function iniciar(qual) {
  var lembra = ''; try { lembra = localStorage.getItem('pc_catalogo') || ''; LJ = localStorage.getItem('pc_loja') || ''; } catch (e) { /* sem armazenamento */ }
  api('/catalogos').then(function (j) {
    if (!j.catalogos.length) { $('info').textContent = 'Nenhum catálogo carregado ainda.'; throw null; }
    var id = [qual, QS.get('c'), lembra].find(function (x) { return x && j.catalogos.some(function (c) { return c.id === x; }); }) || j.catalogos[0].id;
    $('lmarca').hidden = j.catalogos.length < 2;
    $('marca').innerHTML = j.catalogos.map(function (c) { return '<option value="' + esc(c.id) + '"' + (c.id === id ? ' selected' : '') + '>Catálogo ' + esc(c.marca) + '</option>'; }).join('');
    try { localStorage.setItem('pc_catalogo', id); } catch (e) { /* sem armazenamento */ }
    return Promise.all([api('/catalogos/' + id), api('/catalogos/' + id + '/pedidos')]);
  }).then(function (r) {
    CAT = r[0]; PEDS = r[1].pedidos; POR = {};
    if (!loja(LJ)) LJ = '';
    if (CAT.lojas.length === 1) LJ = CAT.lojas[0].codigo; // vendedor: a loja dele já vem escolhida
    $('adm').hidden = !CAT.admin; $('sair').hidden = !!CAT.admin && !temLogin();
    CAT.itens.forEach(function (i) { POR[i.codigo] = i; });
    if (!PEDS.length) return api('/catalogos/' + CAT.id + '/pedidos', 'POST', {}).then(function (p) { PEDS = [p]; });
  }).then(function () {
    $('tit').textContent = $('lmarca').hidden ? 'Pedido ' + marca() : 'Pedido de compra';
    var u = ''; try { u = localStorage.getItem('pc_pedido'); } catch (e) { /* sem armazenamento */ }
    abrirPedido(PEDS.some(function (p) { return p.id === u; }) ? u : PEDS[0].id);
  }).catch(function (e) {
    if (!e) return;
    if (e.status === 401 || e.status === 403) return entrar(e.message);
    $('info').innerHTML = '<span class="erro">' + esc(e.message) + '</span>';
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
  var q = qtd(i), t = i.tamanhos;
  var tam = t.length > 1 ? ' · ' + esc(t[0]) + ' a ' + esc(t[t.length - 1]) : t[0] !== 'Único' ? ' · ' + esc(t[0]) : '';
  return '<button class="c' + (q ? ' on' : '') + '" data-i="' + esc(i.codigo) + '">' + (i.lancamento ? '<span class="lan">Lançamento</span>' : '') + (q ? '<span class="q">' + nu(q) + '</span>' : '') +
    '<img loading="lazy" alt="" src="' + foto(i.cores[0].foto) + '"><span class="n">' + esc(i.nome) + '</span>' +
    '<span class="s">' + esc(i.codigo) + ' · ' + pl(i.cores.length, 'cor', 'cores') + tam + (i.estoque || i.vendidos ? '<br>Tem ' + nu(i.estoque) + ' · vendeu ' + nu(i.vendidos) + ' em 12 meses' : '') + '</span>' +
    '<span class="p">' + (i.pdv ? rs(i.pdv) : 'Sem preço') + '</span>' +
    (i.ficha.ENTREGA && !/^DISP/.test(i.ficha.ENTREGA) ? '<span class="v">Entrega: ' + esc(i.ficha.ENTREGA) + '</span>' : '') +
    (i.pdv ? '<span class="v">Preço de venda</span>' : '<span class="v">Sem preço de venda no catálogo</span>') + '</button>';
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
    cmenor: function (a, b) { return (preco(a) || 1e9) - (preco(b) || 1e9); },
    cmaior: function (a, b) { return preco(b) - preco(a); },
    vend: function (a, b) { return b.vendidos - a.vendidos; },
  }[F.ord];
  if (o) l.sort(o);
  $('info').textContent = pl(l.length, 'produto', 'produtos') + ' · toque para escolher loja, cor, tamanho e quantidade';
  $('g').innerHTML = l.map(card).join('') || '<p>Nenhum produto neste filtro.</p>';
}
function barra() {
  var t = PedidoCalc.totais(CAT.itens, P);
  $('tt').textContent = rs(t.venda);
  $('tp').textContent = t.pecas ? 'Pelo preço de venda · ' + pl(t.pecas, 'peça', 'peças') + ' · ' + pl(t.produtos, 'produto', 'produtos') + (t.semVenda ? ' · ' + nu(t.semVenda) + ' sem preço de venda' : '') + (t.semLoja ? ' · ' + nu(t.semLoja) + ' sem loja' : '') : 'Nenhuma peça escolhida';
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
  salvando = api('/pedidos/' + a.id, 'PUT', { versao: a.versao, nome: a.nome, observacao: a.observacao, linhas: a.linhas, precos: a.precos, desconto: a.desconto })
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
  return '<div style="flex:1"><b style="font-size:19px">' + (i.pdv ? rs(q * i.pdv) : 'Sem preço de venda') + '</b><br><small>' + pl(q, 'peça', 'peças') + ' deste produto' + (LJ && q ? ' · ' + nu(qtdLoja(LJ, i)) + ' para ' + esc(loja(LJ).nome) : '') + '</small></div><button class="btn" data-a="ok">Pronto</button>';
}
function precos(i) {
  return '<dl class="kv"><dt>Preço de venda</dt><dd class="big">' + (i.pdv ? rs(i.pdv) : 'não tem no catálogo') + '</dd></dl>';
}
function corHtml(i, c) {
  var l = P.linhas[chave(LJ, i.codigo, c.codigo)] || {}, nome = c.nome || c.sigla, ts = tamCor(i, c), n = (c.lojas || {})[LJ] || { estoque: 0, vendidos: 0 };
  return '<div class="cor" data-k="' + esc(c.codigo) + '"><div class="ch"><button class="ft" data-z="' + esc(c.codigo) + '" aria-label="Ampliar foto: ' + esc(nome) + '"><img loading="lazy" alt="" src="' + foto(c.foto) + '"></button><div class="ct"><b>' + esc(nome) + '</b><span>' + esc(codCor(c)) + '</span>' +
    (c.estoque || c.vendidos ? (LJ ? '<span>' + esc(loja(LJ).nome) + ': tem ' + nu(n.estoque) + ' · vendeu ' + nu(n.vendidos) + ' em 12 meses</span>' : '') + (CAT.admin ? '<span>Todas as lojas: tem ' + nu(c.estoque) + ' · vendeu ' + nu(c.vendidos) + '</span>' : '') : '') + '</div></div>' +
    (!LJ ? '</div>' : '<div class="tz">' + ts.map(function (t) {
      var q = l[t] || 0;
      return '<div class="z' + (q ? ' on' : '') + '"><button data-d="-1" aria-label="Tirar um: ' + esc(nome + ', ' + t) + '">−</button><label>' + esc(t) + '<input type="number" inputmode="numeric" min="0" max="9999" data-t="' + esc(t) + '" value="' + q + '"></label><button data-d="1" aria-label="Pôr um: ' + esc(nome + ', ' + t) + '">+</button></div>';
    }).join('') + '</div><div class="rap">' + (ts.length === 1 ? '<button data-r="6">+6</button><button data-r="12">+12</button>' : '<button data-r="1">+1 de cada tamanho</button>') + '<button data-r="0">Limpar cor</button></div></div>');
}
// foto em tela cheia, passando pelas cores do produto
var Z = 0;
function zoom(n) {
  var cs = POR[aberto].cores; Z = (n + cs.length) % cs.length; var c = cs[Z];
  $('zi').src = foto(c.foto); $('zi').alt = c.nome || c.sigla;
  $('zn').textContent = (c.nome || c.sigla) + (cs.length > 1 ? ' · ' + (Z + 1) + ' de ' + cs.length : '');
  $('za').disabled = $('zp').disabled = cs.length < 2;
  if ($('zoom').hidden) { $('zoom').hidden = false; $('zx').focus(); }
}
function fecharZoom() {
  $('zoom').hidden = true;
  var b = $('shb').querySelectorAll('.ft')[Z]; if (b) { b.focus({ preventScroll: true }); b.scrollIntoView({ block: 'nearest' }); }
}
function botoesLoja(atr, i) {
  return '<div class="ljs">' + CAT.lojas.map(function (l) {
    var q = i ? qtdLoja(l.codigo, i) : 0;
    return '<button ' + atr + '="' + esc(l.codigo) + '"' + (i ? ' aria-pressed="' + (LJ === l.codigo) + '"' : '') + '>' + esc(l.nome) + (q ? '<i>' + nu(q) + '</i>' : '') + '</button>';
  }).join('') + '</div>';
}
function lojasHtml(i) {
  var s = qtdLoja('', i);
  return '<b>' + (LJ ? 'Vai para: ' + esc(loja(LJ).nome) : 'Para qual loja vai? Escolha para liberar as quantidades') + '</b>' + botoesLoja('data-l', i) +
    (s ? '<p class="av" style="margin:8px 0 0">' + pl(s, 'peça deste produto está', 'peças deste produto estão') + ' sem loja. Defina em "Ver pedido".</p>' : '');
}
function coresHtml(i) { return i.cores.map(function (c) { return corHtml(i, c); }).join(''); }
function produto(cod) {
  var i = POR[cod], fx = i.ficha || {};
  var f = Object.keys(fx).map(function (k) { return '<dt>' + esc(k.charAt(0) + k.slice(1).toLowerCase()) + '</dt><dd>' + esc(fx[k]) + '</dd>'; }).join('');
  var av = [fx.ENTREGA && !/^DISPON[IÍ]VEL$/.test(fx.ENTREGA) ? 'Entrega: ' + fx.ENTREGA : '', fx.VENDA ? 'O fornecedor vende em: ' + fx.VENDA.toLowerCase() + '. Confirme com o representante se o preço é por unidade.' : '', fx['OBSERVAÇÃO'] || ''].filter(Boolean);
  abrir(i.nome, '<div id="pr">' + precos(i) + '</div>' + (av.length ? '<p class="av">' + av.map(esc).join('<br>') + '</p>' : '') + 
    '<div class="lj" id="lj">' + lojasHtml(i) + '</div><div id="cores">' + coresHtml(i) + '</div>' + (f ? '<details><summary>Ficha do produto</summary><dl class="kv ficha">' + f + '</dl></details>' : ''), subtotal(i));
  aberto = cod;
}
function trocarLoja(c) {
  LJ = c; try { localStorage.setItem('pc_loja', c); } catch (e) { /* sem armazenamento */ }
  var i = POR[aberto]; $('lj').innerHTML = lojasHtml(i); $('cores').innerHTML = coresHtml(i); $('shf').innerHTML = subtotal(i);
  $('lj').querySelector('[aria-pressed=true]').focus({ preventScroll: true });
}
function por(cor, t, q) {
  if (!LJ) return 0;
  var k = chave(LJ, aberto, cor), l = P.linhas[k] || (P.linhas[k] = {});
  q = Math.max(0, Math.min(9999, Math.floor(Number(q) || 0)));
  if (q) l[t] = q; else delete l[t];
  if (!Object.keys(l).length) delete P.linhas[k];
  return q;
}
// peças escolhidas antes de existir a escolha por loja
function darLoja(c) {
  Object.keys(P.linhas).forEach(function (k) {
    if (k.split('|').length !== 2) return;
    var d = P.linhas[c + '|' + k] || (P.linhas[c + '|' + k] = {}), o = P.linhas[k];
    Object.keys(o).forEach(function (t) { d[t] = Math.min(9999, (d[t] || 0) + o[t]); });
    delete P.linhas[k];
  });
  mudou(); pedido(); msg('Peças passadas para ' + loja(c).nome);
}
function pinta(cx) { cx.querySelectorAll('.z').forEach(function (z) { z.classList.toggle('on', Number(z.querySelector('input').value) > 0); }); }

// ---------- resumo e envio ----------
function linhasPedido(lj) {
  var r = [];
  CAT.itens.forEach(function (i) {
    i.cores.forEach(function (c) {
      var l = P.linhas[chave(lj, i.codigo, c.codigo)];
      if (l) r.push({ i: i, c: c, l: l, q: qtdCor(lj, i.codigo, c.codigo), t: i.tamanhos.filter(function (t) { return l[t]; }) });
    });
  });
  return r;
}
function grupos() {
  return [{ codigo: '', nome: 'Sem loja definida', titulo: 'Sem loja definida' }].concat(CAT.lojas).map(function (l) { return { l: l, ls: linhasPedido(l.codigo) }; }).filter(function (g) { return g.ls.length; });
}
function totalPecas(ls) { return pl(ls.reduce(function (a, x) { return a + x.q; }, 0), 'peça', 'peças'); }
function tams(x) { return x.t.map(function (t) { return t + ': ' + x.l[t]; }).join(' · '); }
function pedido() {
  var gs = grupos(), tt = PedidoCalc.totais(CAT.itens, P);
  abrir('Resumo do pedido', '<label>Nome do pedido<input class="in" id="pn" maxlength="80" value="' + esc(P.nome) + '"></label><div id="res" style="margin-top:14px"></div>' +
    '<h3>Mandar para o representante</h3><p class="info" style="margin:0">Vai separado por loja, só com código, cor, tamanho e quantidade.</p>' +
    '<div class="ac"><button class="btn b2" data-a="cop">Copiar texto</button><button class="btn b2" data-a="csv">Baixar planilha</button><button class="btn b2" data-a="pdf">Imprimir ou PDF</button>' + (CAT.admin ? '<button class="btn b3" data-a="del">Apagar pedido</button>' : '') + '</div>' +
    (gs.map(function (g) {
      return '<h4><span>' + esc(g.l.nome) + '</span><span>' + totalPecas(g.ls) + ' · <span data-tl="' + esc(g.l.codigo) + '">' + rs(tt.lojas[g.l.codigo].venda) + '</span></span></h4>' + g.ls.map(function (x) {
        return '<button class="li" data-i="' + esc(x.i.codigo) + '" data-lj="' + esc(g.l.codigo) + '"><img alt="" loading="lazy" src="' + foto(x.c.foto) + '"><div><b>' + esc(x.i.nome) + '</b><span>' + esc((x.c.refs ? '' : x.i.codigo + ' · ') + codCor(x.c) + (x.c.nome || x.c.refs ? ' · ' + (x.c.nome || x.c.sigla) : '')) + '</span><span>' + esc(tams(x)) + '</span></div><strong>' + (x.i.pdv ? rs(x.q * x.i.pdv) : 'sem preço') + '</strong></button>';
      }).join('');
    }).join('') || '<p>Nenhuma peça escolhida.</p>'), '<button class="btn" data-a="ok" style="flex:1">Continuar escolhendo</button>');
  aberto = 'ped'; resumo(barra());
}
function resumo(t) {
  var lin = function (n, g) { return '<dt>' + esc(n) + ' (' + pl(g.pecas, 'peça', 'peças') + ')</dt><dd>' + (g.venda ? rs(g.venda) : 'sem preço') + '</dd>'; };
  $('res').innerHTML = '<dl class="kv"><dt>Total pelo preço de venda</dt><dd class="big">' + rs(t.venda) + '</dd><dt>Peças</dt><dd>' + nu(t.pecas) + '</dd>' +
    CAT.lojas.filter(function (l) { return t.lojas[l.codigo]; }).map(function (l) { return lin(l.nome, t.lojas[l.codigo]); }).join('') + '</dl><dl class="kv">' +
    Object.keys(t.categorias).map(function (c) { return lin(c, t.categorias[c]); }).join('') + '</dl>' +
    (t.semLoja ? '<div class="av">' + pl(t.semLoja, 'peça está', 'peças estão') + ' sem loja. Para qual loja vão?' + botoesLoja('data-dar') + '</div>' : '') +
    (t.semVenda ? '<p class="av">' + pl(t.semVenda, 'peça não tem', 'peças não têm') + ' preço de venda no catálogo e ' + (t.semVenda === 1 ? 'está' : 'estão') + ' fora do total.</p>' : '');
  $('shb').querySelectorAll('[data-tl]').forEach(function (e) { e.textContent = rs((t.lojas[e.dataset.tl] || {}).venda); });
}
function cab(l) { return l.titulo + (l.cnpj ? ' · CNPJ ' + l.cnpj : ''); }
function texto() {
  var gs = grupos(), s = '*' + P.nome + ' — ' + marca() + '*\n';
  gs.forEach(function (g) {
    var u = '';
    s += '\n*LOJA: ' + cab(g.l) + '*\n';
    g.ls.forEach(function (x) {
      if (u !== x.i.codigo) { s += '\n' + (x.c.refs ? '*' + x.i.nome + '*' : '*' + x.i.codigo + '* ' + x.i.nome) + '\n'; u = x.i.codigo; }
      if (x.c.refs) x.t.forEach(function (t) { s += x.c.refs[t] + ' · ' + (x.c.nome || x.c.sigla) + (t === 'Único' ? '' : ' · tam. ' + t) + ' → ' + pl(x.l[t], 'peça', 'peças') + '\n'; });
      else s += 'Cor ' + x.c.codigo + ' - ' + x.c.sigla + ' → ' + (x.i.tamanhos[0] === 'Único' ? pl(x.q, 'peça', 'peças') : tams(x) + ' (' + pl(x.q, 'peça', 'peças') + ')') + '\n';
    });
    s += '\nTotal desta loja: ' + totalPecas(g.ls) + '\n';
  });
  return s + '\n*Total do pedido: ' + pl(gs.reduce(function (a, g) { return a + g.ls.reduce(function (b, x) { return b + x.q; }, 0); }, 0), 'peça', 'peças') + '*';
}
function planilha() {
  var l = [['Loja', 'CNPJ', 'Código', 'Produto', 'Código da cor', 'Cor', 'Tamanho', 'Quantidade']];
  grupos().forEach(function (g) { g.ls.forEach(function (x) { x.t.forEach(function (t) { l.push([g.l.titulo, g.l.cnpj || '', x.c.refs ? x.c.refs[t] : x.i.codigo, x.i.nome, x.c.refs ? '' : x.c.codigo, x.c.refs ? x.c.nome || x.c.sigla : x.c.sigla, t.replace(/^(\d+)-(\d+)$/, '$1 a $2'), x.l[t]]); }); }); });
  var c = '﻿' + l.map(function (r) { return r.map(function (v) { v = /^\d{11,}$/.test(v) ? '="' + v + '"' : v; /* o Excel estraga código comprido */ return '"' + String(v).replace(/"/g, '""') + '"'; }).join(';'); }).join('\r\n');
  var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([c], { type: 'text/csv;charset=utf-8' }));
  a.download = P.nome.replace(/[^\wÀ-ú -]/g, '-') + '.csv'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
}
function imprimir() {
  $('papel').innerHTML = grupos().map(function (g) {
    return '<section><h2>' + esc(P.nome) + ' — ' + esc(marca()) + '</h2><p><b>' + esc(cab(g.l)) + '</b></p><table><tr><th></th><th>Código</th><th>Produto</th><th>Cor</th><th>Tamanhos</th><th>Qtd</th></tr>' +
      g.ls.map(function (x) { return '<tr><td><img src="' + foto(x.c.foto) + '"></td><td>' + esc(x.c.refs ? x.t.map(function (t) { return x.c.refs[t]; }).filter(function (r, n, a) { return a.indexOf(r) === n; }).join(' / ') : x.i.codigo) + '</td><td>' + esc(x.i.nome) + '</td><td>' + esc(x.c.refs ? x.c.nome || x.c.sigla : x.c.codigo + ' - ' + x.c.sigla) + '</td><td>' + esc(tams(x)) + '</td><td>' + x.q + '</td></tr>'; }).join('') + '</table><p><b>Total desta loja: ' + totalPecas(g.ls) + '</b></p></section>';
  }).join('');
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
$('zx').onclick = $('zi').onclick = fecharZoom;
$('za').onclick = function () { zoom(Z - 1); };
$('zp').onclick = function () { zoom(Z + 1); };
document.addEventListener('keydown', function (e) {
  if (!aberto) return;
  var zz = !$('zoom').hidden;
  if (e.key === 'Escape') return zz ? fecharZoom() : fechar();
  if (zz && e.key === 'ArrowLeft') return zoom(Z - 1);
  if (zz && e.key === 'ArrowRight') return zoom(Z + 1);
  if (e.key !== 'Tab') return;
  var f = [].filter.call($(zz ? 'zoom' : 'veu').querySelectorAll('button,input,summary,textarea'), function (x) { return x.offsetParent && !x.disabled; });
  if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
  else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
});
$('marca').onchange = function () {
  var v = this.value; clearTimeout(timer);
  salvar().then(function () { if (sujo) { $('marca').value = CAT.id; return; } F = { cat: '', sec: '', q: '', ord: F.ord, so: '' }; $('q').value = ''; scrollTo(0, 0); iniciar(v); });
};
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
  if (b.dataset.i) { if (b.dataset.lj) LJ = b.dataset.lj; return produto(b.dataset.i); }
  if (b.dataset.z) return zoom(POR[aberto].cores.findIndex(function (c) { return c.codigo === b.dataset.z; }));
  if (b.dataset.l) return trocarLoja(b.dataset.l);
  if (b.dataset.dar) return darLoja(b.dataset.dar);
  if (b.dataset.a) return ({ cop: copiar, csv: planilha, pdf: imprimir, del: apagar })[b.dataset.a](b);
  var cx = b.closest('.cor'); if (!cx) return;
  var k = cx.dataset.k;
  if (b.dataset.d) { var n = b.parentNode.querySelector('input'); n.value = por(k, n.dataset.t, Number(n.value) + Number(b.dataset.d)); }
  else cx.querySelectorAll('input').forEach(function (x) { x.value = por(k, x.dataset.t, b.dataset.r === '0' ? 0 : Number(x.value) + Number(b.dataset.r)); });
  pinta(cx); $('lj').innerHTML = lojasHtml(POR[aberto]); $('shf').innerHTML = subtotal(POR[aberto]); mudou();
};
$('shb').oninput = function (e) {
  var n = e.target;
  if (n.dataset.t) { por(n.closest('.cor').dataset.k, n.dataset.t, n.value); pinta(n.closest('.cor')); $('lj').innerHTML = lojasHtml(POR[aberto]); $('shf').innerHTML = subtotal(POR[aberto]); return mudou(); }
  if (n.id === 'pn') { P.nome = n.value.trim() || P.nome; $('ped').selectedOptions[0].textContent = P.nome; }
  else return;
  mudou(); resumo(barra());
};
$('shb').addEventListener('focusin', function (e) { if (e.target.dataset.t) e.target.select(); });
$('shb').addEventListener('focusout', function (e) {
  var n = e.target; if (!n.dataset.t || !aberto) return;
  n.value = (P.linhas[chave(LJ, aberto, n.closest('.cor').dataset.k)] || {})[n.dataset.t] || 0;
});
$('shf').onclick = function (e) { if (e.target.closest('[data-a=ok]')) fechar(); };
$('imp').onchange = function () {
  var fs = [].slice.call(this.files), r = []; if (!fs.length) return;
  fs.reduce(function (p, f, i) {
    return p.then(function () { $('info').textContent = 'Carregando ' + (i + 1) + ' de ' + fs.length + '…'; return f.text(); })
      .then(function (t) { return api('/catalogos', 'POST', t); }).then(function (j) { r.id = j.catalogo; r.push(j.categoria + ': ' + j.produtos); });
  }, Promise.resolve()).then(function () { msg('Catálogo carregado: ' + r.join(', ')); iniciar(r.id); })
    .catch(function (e) { $('info').textContent = 'Não carregou: ' + e.message; });
  this.value = '';
};

// ---------- entrar (vendedor) ----------
// Dono 10/12/2026: cada vendedor abre /pedidos e escolhe só para a loja dele. Login = o mesmo da loja (WhatsApp ou e-mail + senha).
function temLogin() { try { return !!localStorage.getItem('pc_token'); } catch (e) { return false; } }
function entrar(motivo) {
  $('g').innerHTML = '';
  $('info').innerHTML = '<form id="lg" class="lg"><b>Pedido de compra</b><span>' + esc(motivo || 'Entre com seu WhatsApp e sua senha.') + '</span>' +
    '<label>WhatsApp ou e-mail<input class="in" id="lu" autocomplete="username" inputmode="email" required></label>' +
    '<label>Senha<input class="in" id="lp" type="password" autocomplete="current-password" required></label>' +
    '<button class="btn" id="lb">Entrar</button><span class="erro" id="le"></span></form>';
  $('lg').onsubmit = function (ev) {
    ev.preventDefault();
    var u = $('lu').value.trim(), cred = /@/.test(u) ? { email: u.toLowerCase() } : { phone: u.replace(/\D/g, '') };
    $('lb').disabled = true; $('le').textContent = '';
    fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign(cred, { password: $('lp').value })) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || !j.token) throw new Error(j.error || 'Não foi possível entrar.'); return j; }); })
      .then(function (j) { try { localStorage.setItem('pc_token', j.token); localStorage.removeItem('pc_pedido'); } catch (e) { /* sem armazenamento */ } $('info').textContent = 'Carregando…'; iniciar(); })
      .catch(function (e) { $('le').textContent = e.message; $('lb').disabled = false; });
  };
}
$('sair').onclick = function () {
  salvar().then(function () { try { localStorage.removeItem('pc_token'); localStorage.removeItem('pc_pedido'); localStorage.removeItem('pc_loja'); } catch (e) { /* sem armazenamento */ } location.reload(); });
};
if (QS.get('carregar') === '1') $('imp').style.display = 'block';
iniciar();
