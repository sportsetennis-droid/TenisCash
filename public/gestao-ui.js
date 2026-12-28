/* Gestão — utilidades compartilhadas do centro de comando (formatação, API, paleta Ctrl+K, toast). */
(function () {
  'use strict';
  var G = window.G = {};
  G.token = localStorage.getItem('tc_admin_token') || localStorage.getItem('tc_token');
  G.esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var esc = G.esc;

  G.negado = function (alvo, t) {
    alvo.innerHTML = '<div class="panel negado rv"><div class="kicker">Área restrita</div><h2>Acesso negado</h2><p class="sub" style="margin:0 auto 22px">' +
      esc(t || 'A Gestão é só para administrador.') + '</p><a class="btn pri" href="/admin.html">Entrar como administrador</a></div>';
  };
  G.api = function (path, opt) {
    opt = opt || {};
    var h = { Authorization: 'Bearer ' + G.token };
    if (opt.body && !(opt.body instanceof FormData)) { h['Content-Type'] = 'application/json'; opt.body = JSON.stringify(opt.body); }
    return fetch('/api/gestao' + path, Object.assign({ cache: 'no-store' }, opt, { headers: h })).then(function (r) {
      if (r.status === 401 || r.status === 403) { var e = new Error('acesso negado'); e.negado = true; throw e; }
      return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Erro'); return j; });
    });
  };

  // ------------------------------------------------ números (o servidor já arredonda meio para cima)
  G.nb = function (v, d) { return Number(v).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }); };
  G.dataBR = function (s) { s = String(s || ''); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) + (s.length > 10 ? ' ' + s.slice(11, 16) : '') : esc(s); };
  G.FD = '<span class="fd">falta dado</span>';
  var CASAS = { brl: 2, pct: 1, num1: 1, num2: 2, int: 0, dias: 0, horas: 1, semanas: 1, minutos: 1, pontos: 1 };
  // partes de um valor tipado: { pre, num, uni, prefixo, sufixo, cor, rotuloCor } — para montar telas ricas
  G.partes = function (x) {
    if (!x || x.v === null || x.v === undefined) return null;
    var v = x.v, p = { cor: x.cor || null, rotuloCor: x.rotuloCor || null, prefixo: x.prefixo || null, sufixo: x.sufixo || null, pre: '', uni: '', tipo: x.tipo, v: v };
    var sinal = x.sinal && v > 0 ? '+' : '';
    switch (x.tipo) {
      case 'brl': p.pre = 'R$ '; p.num = G.nb(v, 2); break;
      case 'pct': p.num = sinal + G.nb(v, 1); p.uni = '%'; break;
      case 'num1': p.num = sinal + G.nb(v, 1); break;
      case 'num2': p.num = sinal + G.nb(v, 2); break;
      case 'int': p.num = sinal + G.nb(v, 0); break;
      case 'dias': p.num = G.nb(v, 0); p.uni = Math.abs(v) === 1 ? ' dia' : ' dias'; break;
      case 'horas': p.num = G.nb(v, 1); p.uni = ' horas'; break;
      case 'semanas': p.num = G.nb(v, 1); p.uni = ' semanas'; break;
      case 'minutos': p.num = G.nb(v, 1); p.uni = ' minutos'; break;
      case 'pontos': p.num = (v > 0 ? '+' : '') + G.nb(v, 1); p.uni = ' pontos'; break;
      case 'data': p.num = G.dataBR(v); p.texto = true; break;
      default: p.num = esc(v); p.texto = true;
    }
    return p;
  };
  G.fv = function (x) {
    var p = G.partes(x); if (!p) return G.FD;
    var s = esc(p.pre) + p.num + esc(p.uni);
    if (p.prefixo) s = '<span class="pf">' + esc(p.prefixo) + ':</span> ' + s;
    if (p.sufixo) s = s + ' ' + esc(p.sufixo);
    return (p.cor ? '<span class="dot ' + esc(p.cor) + '"></span>' : '') + s + (p.rotuloCor ? ' <span class="muted">' + esc(p.rotuloCor) + '</span>' : '');
  };
  // contagem animada até o valor (respeita reduzir movimento)
  var reduz = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  G.countUp = function (raiz) {
    (raiz || document).querySelectorAll('[data-cu]').forEach(function (el) {
      var alvo = Number(el.getAttribute('data-cu')), d = Number(el.getAttribute('data-d') || 0), sinal = el.getAttribute('data-s') === '1';
      el.removeAttribute('data-cu');
      if (reduz || !isFinite(alvo)) return;
      var t0 = null, dur = 900;
      function f(t) { if (!t0) t0 = t; var k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 4), v = alvo * e;
        el.textContent = (sinal && v > 0 ? '+' : '') + G.nb(v, d); if (k < 1) requestAnimationFrame(f); }
      requestAnimationFrame(f);
    });
  };
  // número grande com contagem animada
  G.bigNum = function (x) {
    var p = G.partes(x); if (!p) return '<span class="fd">falta dado</span>';
    if (p.texto) return '<span class="bn-t">' + p.num + '</span>';
    var d = CASAS[p.tipo] == null ? 0 : CASAS[p.tipo];
    return (p.pre ? '<span class="bn-u">' + esc(p.pre) + '</span>' : '') + '<span class="num" data-cu="' + Math.abs(p.v) * Math.sign(p.v) + '" data-d="' + d + '" data-s="' + (p.num.charAt(0) === '+' ? 1 : 0) + '">' + p.num + '</span>' +
      (p.uni ? '<span class="bn-u">' + esc(p.uni) + '</span>' : '');
  };

  G.STATUS = { alerta: 'Alerta', atencao: 'Atenção', bom: 'No alvo', dado: 'Com dado', falta: 'Falta dado' };
  G.stPill = function (s) { return '<span class="st ' + s + '"><i></i>' + G.STATUS[s] + '</span>'; };
  G.lojaNome = function (l) { return (l && (l.nome || l.name || l.code)) || ''; };
  G.lojaCurta = function (l) { var n = G.lojaNome(l); var c = n.replace(/^Sports\s*&\s*Tennis\s*/i, '').replace(/^Loja\s*\d+\s*[-–:]\s*/i, '').trim(); return c || n; };

  // período: atalhos que viram de/até (Fortaleza = UTC−3)
  G.hoje = function () { var d = new Date(Date.now() - 3 * 3600e3); return d.toISOString().slice(0, 10); };
  G.somaDias = function (s, n) { var d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  G.PRESETS = [
    { id: '7', rot: '7 dias', f: function (h) { return [G.somaDias(h, -6), h]; } },
    { id: '30', rot: '30 dias', f: function (h) { return [G.somaDias(h, -29), h]; } },
    { id: '90', rot: '90 dias', f: function (h) { return [G.somaDias(h, -89), h]; } },
    { id: 'mes', rot: 'Este mês', f: function (h) { return [h.slice(0, 8) + '01', h]; } },
    { id: 'ano', rot: 'Este ano', f: function (h) { return [h.slice(0, 5) + '01-01', h]; } },
  ];
  // estado na URL: #loja=<id>&de=&ate=&p=<preset>&item=<id>  (aceita o formato antigo #<id>)
  G.lerHash = function () {
    var h = location.hash.slice(1), o = {};
    if (h && h.indexOf('=') < 0) { o.loja = decodeURIComponent(h); return o; }
    h.split('&').forEach(function (kv) { var i = kv.indexOf('='); if (i > 0) o[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); });
    return o;
  };
  G.gravarHash = function (o) {
    var s = Object.keys(o).filter(function (k) { return o[k]; }).map(function (k) { return k + '=' + encodeURIComponent(o[k]); }).join('&');
    history.replaceState(null, '', location.pathname + (s ? '#' + s : ''));
  };
  G.lembrarLoja = function (id) { try { localStorage.setItem('gestao_loja', id); } catch (e) { /* sem armazenamento */ } };
  G.lojaLembrada = function () { try { return localStorage.getItem('gestao_loja'); } catch (e) { return null; } };

  G.toast = function (t, tipo) {
    var m = document.getElementById('toast');
    if (!m) { m = document.createElement('div'); m.id = 'toast'; m.className = 'toast'; document.body.appendChild(m); }
    m.textContent = t; m.className = 'toast on ' + (tipo || '');
    clearTimeout(G.toast.t); G.toast.t = setTimeout(function () { m.className = 'toast ' + (tipo || ''); }, 3200);
  };
  G.dominio = function (u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return u; } };

  // ------------------------------------------------ paleta de comandos (Ctrl+K ou /)
  var PAL = { itens: [], fontes: [], sel: 0, vis: [] };
  G.paleta = { registrar: function (fn) { PAL.fontes.push(fn); }, abrir: abrirPal };
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  function montarPal() {
    if (document.getElementById('pal')) return;
    var bg = document.createElement('div'); bg.className = 'pal-bg'; bg.id = 'pal';
    bg.innerHTML = '<div class="pal" role="dialog" aria-label="Buscar"><input id="palIn" placeholder="Buscar mecanismo, item, loja ou ação…" autocomplete="off" spellcheck="false">' +
      '<div class="res" id="palRes"></div><div class="pe"><span><span class="kbd">↑↓</span> navegar</span><span><span class="kbd">Enter</span> abrir</span><span><span class="kbd">Esc</span> fechar</span></div></div>';
    document.body.appendChild(bg);
    bg.addEventListener('click', function (e) { if (e.target === bg) fecharPal(); });
    var inp = bg.querySelector('#palIn');
    inp.addEventListener('input', function () { PAL.sel = 0; filtrar(inp.value); });
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); PAL.sel = Math.min(PAL.vis.length - 1, PAL.sel + 1); pintar(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); PAL.sel = Math.max(0, PAL.sel - 1); pintar(); }
      else if (e.key === 'Enter') { e.preventDefault(); var it = PAL.vis[PAL.sel]; if (it) { fecharPal(); it.acao(); } }
      else if (e.key === 'Escape') fecharPal();
    });
  }
  function abrirPal() {
    montarPal();
    PAL.itens = []; PAL.fontes.forEach(function (fn) { PAL.itens = PAL.itens.concat(fn() || []); });
    var bg = document.getElementById('pal'); bg.classList.add('on');
    var inp = document.getElementById('palIn'); inp.value = ''; PAL.sel = 0; filtrar(''); setTimeout(function () { inp.focus(); }, 10);
  }
  function fecharPal() { var bg = document.getElementById('pal'); if (bg) bg.classList.remove('on'); }
  function filtrar(q) {
    var t = norm(q).split(/\s+/).filter(Boolean);
    PAL.vis = PAL.itens.filter(function (it) { var h = norm(it.titulo + ' ' + (it.sub || '') + ' ' + it.grupo); return t.every(function (w) { return h.indexOf(w) >= 0; }); }).slice(0, 60);
    pintar();
  }
  function pintar() {
    var res = document.getElementById('palRes'), g = null, h = '';
    if (!PAL.vis.length) h = '<div class="op">Nada encontrado.</div>';
    PAL.vis.forEach(function (it, i) {
      if (it.grupo !== g) { g = it.grupo; h += '<div class="gr">' + esc(g) + '</div>'; }
      h += '<div class="op' + (i === PAL.sel ? ' on' : '') + '" data-i="' + i + '"><span class="ico">' + esc(it.ico || '›') + '</span><b>' + esc(it.titulo) + '</b>' + (it.sub ? '<small>' + esc(it.sub) + '</small>' : '') + '</div>';
    });
    res.innerHTML = h;
    res.querySelectorAll('.op[data-i]').forEach(function (el) {
      el.addEventListener('click', function () { var it = PAL.vis[+el.getAttribute('data-i')]; fecharPal(); it.acao(); });
      el.addEventListener('mousemove', function () { var i = +el.getAttribute('data-i'); if (i !== PAL.sel) { PAL.sel = i; pintar(); } });
    });
    var on = res.querySelector('.op.on'); if (on) on.scrollIntoView({ block: 'nearest' });
  }
  G.digitando = function (e) { var t = e.target; return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable); };
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); abrirPal(); }
    else if (e.key === '/' && !G.digitando(e)) { e.preventDefault(); abrirPal(); }
  });
  // mecanismos e lojas na paleta (as páginas registram o resto)
  G.carregarIndice = function () {
    if (G._indice) return G._indice;
    G._indice = Promise.all([G.api('/mecanismos'), G.api('/lojas')]).then(function (r) {
      G.MECS = r[0].mecanismos || []; G.LOJAS = r[1].lojas || [];
      G.paleta.registrar(function () {
        var loja = G.lojaAtual ? '#loja=' + G.lojaAtual : '';
        return [{ grupo: 'Ir para', titulo: 'Centro de comando', sub: 'visão geral', ico: '◎', acao: function () { location.href = '/gestao' + loja; } }]
          .concat(G.MECS.map(function (m, i) {
            return { grupo: 'Mecanismos', titulo: m.titulo, sub: (i + 1) + ' · ' + m.itens.length + ' itens', ico: String(i + 1),
              acao: function () { location.href = m.href + (m.id === 'avaliacao-de-ponto' ? '' : loja); } };
          }))
          .concat(G.MECS.filter(function (m) { return m.id !== 'avaliacao-de-ponto' && m.id !== 'fluxo-e-atendimento'; }).reduce(function (acc, m) {
            return acc.concat(m.itens.map(function (nome, j) {
              return { grupo: 'Itens', titulo: nome, sub: m.titulo, ico: '·', acao: function () { location.href = m.href + '#' + (G.lojaAtual ? 'loja=' + G.lojaAtual + '&' : '') + 'pos=' + j; } };
            }));
          }, []));
      });
      return r;
    });
    return G._indice;
  };
})();
