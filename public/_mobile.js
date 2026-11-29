// Camada de celular comum a todas as telas (par do _mobile.css). Até 768px de largura, toda
// tabela mais larga que o quadro dela ganha uma moldura que rola para o lado, em vez de empurrar
// a página inteira para fora da tela. Vale também para tabelas montadas depois, com os dados.
(function () {
  if (window.__tcMobileLayer) return;
  window.__tcMobileLayer = true;
  var mq = window.matchMedia ? window.matchMedia('(max-width: 768px)') : null;
  if (!mq) return;

  function insideScroller(el) {
    for (var p = el; p && p !== document.body; p = p.parentElement) {
      var o = getComputedStyle(p).overflowX;
      if (o === 'auto' || o === 'scroll') return true;
    }
    return false;
  }

  function wrapTables() {
    if (!mq.matches) return;
    var W = document.documentElement.clientWidth;
    var tables = document.querySelectorAll('table');
    for (var i = 0; i < tables.length; i++) {
      var t = tables[i];
      if (t.parentElement && t.parentElement.classList.contains('tc-mtable')) continue;
      if (!t.offsetWidth) continue; // escondida: confere quando aparecer
      var par = t.parentElement;
      if (!par) continue;
      var wide = t.scrollWidth > par.clientWidth + 2 || t.getBoundingClientRect().right > W + 1;
      if (!wide || insideScroller(t)) continue;
      var box = document.createElement('div');
      box.className = 'tc-mtable';
      par.insertBefore(box, t);
      box.appendChild(t);
    }
  }

  var timer = null;
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(wrapTables, 150);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule);
  else schedule();
  window.addEventListener('load', schedule);
  window.addEventListener('resize', schedule);
  document.addEventListener('click', schedule, true);
  if (mq.addEventListener) mq.addEventListener('change', schedule);
  if (window.MutationObserver) {
    new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  }
})();
