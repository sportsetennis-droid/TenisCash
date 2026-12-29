// Prévia da nova página inicial da loja online (dono 29/12/2026): /previa-site mostra a home real da
// Nuvemshop com a página única por cima. Só leitura: não altera a loja; os links abrem a loja de verdade.
const fs = require('fs');
const path = require('path');
const router = require('express').Router();

const LOJA = 'https://www.sportsetennis.com.br';
const MODULO = path.join(__dirname, '..', 'previa-site', 'pagina-unica.html');
const F = '/tenis/feminino-1s3pk/';
const M = '/tenis/homem1/';
// Só estes caminhos podem ser buscados (a rota não é um proxy aberto).
const LISTAS = new Set([
  F, M,
  ...['corrida-soqy7/', 'musculacao-crossfit-6ltwo/', 'estilo-de-vida-4qb5y/'].map((x) => F + x),
  ...['corrida/', 'musculacao-crossfit/', 'estilo-de-vida1/'].map((x) => M + x),
  '/chuteiras/homem5/', '/chuteiras/menino2/', '/roupas/mulher2/', '/roupas/homem2/', '/acessorios/',
]);

const VALIDADE_MS = 2 * 60 * 1000;
const guardado = new Map();

function caminhoDaLista(u) {
  const m = /^(\/[a-z0-9/-]+\/)(?:\?Tamanho=(\d{2}))?$/.exec(String(u || ''));
  if (!m || !LISTAS.has(m[1])) return null;
  if (m[2] && (+m[2] < 33 || +m[2] > 48)) return null;
  return `${m[1]}?${m[2] ? `Tamanho=${m[2]}&` : ''}results_only=true&limit=12`;
}

function buscar(caminho, celular) {
  const chave = (celular ? 'c' : 'd') + caminho;
  const g = guardado.get(chave);
  if (g && Date.now() - g.em < VALIDADE_MS) return g.html;
  const html = fetch(LOJA + caminho, {
    headers: {
      accept: 'text/html',
      'user-agent': celular
        ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'
        : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36',
    },
    signal: AbortSignal.timeout(15000),
  }).then((r) => {
    if (!r.ok) throw new Error(`loja respondeu ${r.status}`);
    return r.text();
  });
  guardado.set(chave, { em: Date.now(), html });
  html.catch(() => guardado.delete(chave));
  return html;
}

function montar(home, modulo, origem) {
  const fim = home.lastIndexOf('</body>');
  if (fim < 0 || !/<head[^>]*>/i.test(home)) throw new Error('home da loja em formato inesperado');
  const corpo = home.slice(0, fim) + modulo.split('__ORIGEM__').join(origem) + home.slice(fim);
  return corpo.replace(/<head[^>]*>/i, (h) => `${h}<base href="${LOJA}/"><meta name="robots" content="noindex,nofollow">`);
}

const celular = (req) => /Mobi|Android|iPhone/i.test(req.get('user-agent') || '');

router.get('/', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.set('X-Robots-Tag', 'noindex, nofollow');
  // O código da loja roda isolado: sem acesso ao login nem aos dados do TenisCash.
  res.set('Content-Security-Policy', 'sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox');
  try {
    const host = req.get('host') || '';
    if (!/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return res.status(400).send('Endereço inválido');
    const local = /^(localhost|127\.0\.0\.1)(:|$)/.test(host);
    const home = await buscar('/', celular(req));
    res.type('html').send(montar(home, fs.readFileSync(MODULO, 'utf8'), `${local ? 'http' : 'https'}://${host}`));
  } catch (e) {
    console.error('[previa-site]', e.message);
    res.status(502).type('text').send('A loja não respondeu agora. Tente de novo em um minuto.');
  }
});

router.get('/lista', async (req, res) => {
  const caminho = caminhoDaLista(req.query.u);
  if (!caminho) return res.status(400).type('text').send('Lista inválida');
  // A página isolada tem origem "null"; a lista é pública (os mesmos produtos do site).
  res.set({ 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store', 'Content-Security-Policy': 'sandbox' });
  res.removeHeader('Access-Control-Allow-Credentials');
  try {
    res.type('text').send(await buscar(caminho, celular(req)));
  } catch (e) {
    console.error('[previa-site]', e.message);
    res.status(502).type('text').send('A loja não respondeu agora.');
  }
});

module.exports = router;
module.exports._teste = { caminhoDaLista, montar };
