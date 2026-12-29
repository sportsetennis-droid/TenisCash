// Seção 19 — Roteiro de vídeo do produto. Regras puras, sem banco e sem IA.
// Tudo que é conferido ou montado pelo servidor fica aqui, para ser testado sem rede.
'use strict';

const FASES = ['COMECAR', 'PRATICAR', 'PERFORMAR'];
const ORDEM = { COMECAR: 1, PRATICAR: 2, PERFORMAR: 3 };
const BLOCOS = ['conexao', 'empatia', 'cena', 'dificuldade', 'prazer', 'ganho_social', 'oferta', 'chamada'];
const BLOCOS_IA = ['cena', 'dificuldade', 'prazer', 'ganho_social'];
const TITULO = {
  conexao: 'Conexão', empatia: 'Empatia', cena: 'Imaginar praticando', dificuldade: 'Dificuldade do início',
  prazer: 'Prazer ao fazer', ganho_social: 'Ganho social', oferta: 'Oferta', chamada: 'Chamada',
};

// Item 2.3: marcos. Corrida em Começar é do Douglas ("o primeiro km", da arte dele); o resto é proposta.
const MARCOS_COMECAR = {
  corrida: ['o primeiro km', 'DOUGLAS'],
  caminhada: ['a primeira caminhada'], academia: ['o primeiro treino na academia'],
  musculacao: ['o primeiro treino de musculação'], 'futebol-de-campo': ['a primeira pelada'], society: ['a primeira pelada'],
  futsal: ['a primeira pelada'], 'beach-tennis': ['o primeiro jogo de beach tennis'], tenis: ['a primeira aula de tênis'],
  volei: ['o primeiro jogo de vôlei'], 'volei-de-praia': ['o primeiro jogo de vôlei de praia'], futevolei: ['o primeiro jogo de futevôlei'],
  basquete: ['o primeiro jogo de basquete'], ciclismo: ['o primeiro pedal'], 'treino-funcional': ['o primeiro treino funcional'],
  crossfit: ['o primeiro treino de crossfit'], yoga: ['a primeira aula de yoga'], natacao: ['a primeira aula de natação'],
};
const PROVA = new Set(['corrida', 'caminhada', 'ciclismo', 'natacao', 'crossfit']);
function marcoPadrao(esporteId, eixo, nomeEsporte) {
  if (eixo === 'PRATICAR') return { texto: 'o treino de hoje', origem: 'PROPOSTA' };
  if (eixo === 'PERFORMAR') return { texto: PROVA.has(esporteId) ? 'a próxima prova' : 'o próximo campeonato', origem: 'PROPOSTA' };
  const m = MARCOS_COMECAR[esporteId];
  if (m) return { texto: m[0], origem: m[1] || 'PROPOSTA' };
  return { texto: `o primeiro treino de ${String(nomeEsporte || esporteId).toLowerCase()}`, origem: 'PROPOSTA' };
}
// lista inicial completa da tabela EsporteMarco
function marcosIniciais() {
  const out = [];
  for (const id of Object.keys(MARCOS_COMECAR)) for (const eixo of FASES) out.push({ esporteId: id, eixo, ...marcoPadrao(id, eixo) });
  return out;
}

// Item 2.2: a fase mais baixa marcada no esporte principal.
function eixoDoRoteiro(fases) {
  const f = (fases || []).filter((x) => FASES.includes(x)).sort((a, b) => ORDEM[a] - ORDEM[b]);
  return f[0] || null;
}

// ------------------------------------------------------------- dinheiro
const centavos = (v) => Math.round(Number(v) * 100);
// meio para cima, 2 casas (regra do TenisCash): 34995 / 10 = 3499,5 → 3500
function parcelaCentavos(precoCent, n) { return Math.floor((2 * precoCent + n) / (2 * n)); }
const reais = (cent) => {
  const s = (Math.abs(cent) / 100).toFixed(2).split('.');
  return (cent < 0 ? '-' : '') + s[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + s[1];
};

// Item 4.4: oferta montada pelo servidor (preço e lojas nunca passam pela IA).
function oferta({ nome, preco, parcelas = 0, semJuros = false, marca = 'Sports & Tennis' }) {
  const cent = centavos(preco);
  const lojas = `Nas lojas ${marca}.`;
  if (Number.isInteger(parcelas) && parcelas > 1) {
    const p = parcelaCentavos(cent, parcelas);
    return `${nome}. ${parcelas} vezes de R$ ${reais(p)}, total R$ ${reais(cent)}${semJuros ? ', sem juros' : ''}. ${lojas}`;
  }
  return `${nome}. R$ ${reais(cent)}. ${lojas}`;
}
// Abertura é AVISO, não pergunta (dono 28/12/2026): a frase crava e a pessoa se pergunta sozinha se está deixando.
// O marco do esporte continua na ficha/IA; a abertura é sempre a mesma.
const ABERTURA = 'Não deixe o esporte pra depois.';
const conexao = () => ABERTURA;

const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const hashtag = (s) => '#' + String(s || '').replace(/[^\p{L}\p{N}]/gu, '');

function legenda({ conexao: c, linhaLegenda, plano, chamada, lojas, cidades, esporteNome }) {
  const tags = [...new Set([...(cidades || []).filter(Boolean).map(hashtag), hashtag(String(esporteNome || '').toLowerCase())])].filter((t) => t.length > 1);
  return [c, linhaLegenda, '', plano, '', chamada, '', `📍 ${(lojas || []).join(' · ')}`, tags.join(' ')].join('\n');
}

// ------------------------------------------------------------- duração
const palavras = (t) => (String(t || '').match(/[\p{L}\p{N}]+(?:[-'][\p{L}\p{N}]+)*/gu) || []).length;
function duracao(blocos, { palavrasPorMinuto = 150, duracaoAlvoSegundos = 35 } = {}) {
  const total = BLOCOS.reduce((s, b) => s + palavras(blocos[b] && (blocos[b].texto != null ? blocos[b].texto : blocos[b])), 0);
  const segundos = Math.round((total / palavrasPorMinuto) * 60);
  return { palavras: total, segundos, alvo: duracaoAlvoSegundos, longo: segundos > duracaoAlvoSegundos * 1.15 };
}

// ------------------------------------------------------------- pesquisa: fato confirmado
function dominio(url) {
  try { return new URL(String(url)).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; }
}
const ehDoDominio = (host, dom) => !!host && !!dom && (host === dom || host.endsWith('.' + dom));
const FONTE_PROIBIDA = /(^|\.)(facebook|instagram|tiktok|twitter|x|reddit|youtube|pinterest|threads|kwai|quora)\.com$|reclameaqui|forum/;

// Item 3.4: confirmado = site oficial da marca OU 2 domínios diferentes.
// vistos (opcional): domínios que a busca de fato devolveu; fonte fora deles não conta (link inventado).
function confirmar(fontes, { dominiosOficiais = [], vistos = null } = {}) {
  const doms = [...new Set((fontes || []).map(dominio).filter(Boolean))]
    .filter((d) => !FONTE_PROIBIDA.test(d))
    .filter((d) => !vistos || !vistos.size || [...vistos].some((v) => ehDoDominio(d, v) || ehDoDominio(v, d)));
  const oficial = doms.some((d) => dominiosOficiais.some((o) => ehDoDominio(d, String(o).toLowerCase().replace(/^www\./, ''))));
  return { confirmado: oficial || doms.length >= 2, oficial, dominios: doms };
}

// Recebe o JSON da IA de pesquisa e devolve o que o servidor aceita (item 3.3 e 3.4).
function avaliarPesquisa(bruto, { dominiosOficiais = [], vistos = null, esporteId, esporteNome } = {}) {
  const b = bruto && typeof bruto === 'object' ? bruto : {};
  const alertas = (Array.isArray(b.alertas) ? b.alertas : []).map(String).filter(Boolean);
  const encontrado = b.produto_encontrado === true;
  const contradicoes = Array.isArray(b.contradicoes) ? b.contradicoes : [];
  const fatos = (Array.isArray(b.fatos) ? b.fatos : []).filter((f) => f && f.fato).map((f) => {
    const c = confirmar(f.fontes, { dominiosOficiais, vistos });
    const contradito = f.contradito === true;
    return { fato: String(f.fato).trim(), tipo: String(f.tipo || 'outro'), fontes: (f.fontes || []).map(String), confirmado: encontrado && c.confirmado && !contradito, contradito };
  });
  const usos = (Array.isArray(b.para_que_serve) ? b.para_que_serve : []).map((u) => (typeof u === 'string' ? { uso: u, fontes: [] } : u)).filter((u) => u && u.uso).map((u) => {
    const fontes = (u.fontes || []).map(String);
    const c = fontes.length ? confirmar(fontes, { dominiosOficiais, vistos }) : { confirmado: false };
    return { uso: String(u.uso).trim(), fontes, confirmado: encontrado && c.confirmado && u.contradito !== true };
  });
  if (!encontrado) alertas.unshift('A pesquisa não achou este modelo. O roteiro saiu sem dados técnicos.');
  for (const c of contradicoes) {
    const links = (c && c.fontes ? c.fontes : []).map(String);
    alertas.push(`As fontes se contradizem${c && c.assunto ? ` sobre ${c.assunto}` : ''}: ${links.join(' · ')}. Ficou como não confirmado.`);
  }
  const confirmadosUso = usos.filter((u) => u.confirmado).map((u) => u.uso);
  if (encontrado && confirmadosUso.length && esporteNome && !usoBate(confirmadosUso, esporteId, esporteNome)) {
    alertas.push(`A pesquisa indica ${confirmadosUso.join(', ')}, e o eixo diz ${esporteNome}. Confira a classificação.`);
  }
  return {
    produtoEncontrado: encontrado, modeloEncontrado: b.modelo_encontrado ? String(b.modelo_encontrado) : null,
    paraQueServe: confirmadosUso, usos, fatos, alertas,
  };
}
const SINONIMOS = {
  corrida: ['corrida', 'correr', 'running', 'run', 'maratona'], caminhada: ['caminhada', 'caminhar', 'walking', 'walk'],
  academia: ['academia', 'treino', 'gym', 'training', 'fitness', 'esteira'], musculacao: ['musculacao', 'forca', 'levantamento', 'gym', 'training'],
  'futebol-de-campo': ['futebol', 'campo', 'soccer', 'football'], society: ['society', 'futebol', 'grama sintetica', 'soccer'],
  futsal: ['futsal', 'indoor', 'quadra', 'salao'], 'beach-tennis': ['beach tennis', 'beach', 'areia'], tenis: ['tenis', 'tennis', 'quadra'],
  volei: ['volei', 'volleyball', 'indoor', 'quadra'], 'volei-de-praia': ['volei de praia', 'beach volleyball', 'areia'], futevolei: ['futevolei', 'areia'],
  basquete: ['basquete', 'basketball'], ciclismo: ['ciclismo', 'bike', 'cycling', 'pedal'], 'treino-funcional': ['funcional', 'treino', 'training', 'cross'],
  crossfit: ['crossfit', 'cross', 'training'], yoga: ['yoga', 'pilates'], natacao: ['natacao', 'swim', 'piscina'],
};
function usoBate(usos, esporteId, esporteNome) {
  const alvo = [semAcento(esporteNome), ...(SINONIMOS[esporteId] || [])].filter(Boolean);
  return usos.some((u) => { const s = semAcento(u); return alvo.some((a) => s.includes(a)); });
}

// Item 3.2: a ficha que vai para a escrita. Não leva nome, marca, preço nem lojas.
function ficha({ esporteNome, eixo, marco, produtoTipo, pesquisa, cadastro, sensacoes }) {
  const f = {
    esporte: String(esporteNome || '').toLowerCase(), eixo, marco, produto_tipo: produtoTipo || 'produto',
    para_que_serve: pesquisa ? pesquisa.paraQueServe : [],
    fatos_confirmados: pesquisa ? pesquisa.fatos.filter((x) => x.confirmado).map((x) => x.fato) : [],
    produto_cadastro: cadastro || '',
  };
  const s = (sensacoes || []).map((x) => String(x).trim()).filter(Boolean).slice(0, 3);
  if (s.length) f.sensacoes = s;
  return f;
}

// tipo do produto pela categoria/nome, sem marca
function tipoProduto(categoria, nome) {
  const t = semAcento(`${categoria || ''} ${nome || ''}`);
  if (/chuteira/.test(t)) return 'chuteira';
  if (/sandalia|chinelo/.test(t)) return 'sandália';
  if (/tenis|calcado/.test(t)) return 'tênis';
  if (/meia/.test(t)) return 'meia';
  if (/camis|regata|blusa|top\b|cropped/.test(t)) return 'camiseta';
  if (/short|bermuda/.test(t)) return 'short';
  if (/calca|legging/.test(t)) return 'calça';
  if (/bola/.test(t)) return 'bola';
  if (/raquete/.test(t)) return 'raquete';
  if (/mochila|bolsa/.test(t)) return 'mochila';
  if (/oculos/.test(t)) return 'óculos';
  return 'produto';
}

// ------------------------------------------------------------- conferência (item 4.3)
// Item 0.5: palavras proibidas da narrativa para o roteiro (Seção 19, 28/12/2026).
const PROIBIDAS = ['movimento', 'básico', 'cabe no bolso', 'custo-benefício', 'tuas primeiras semanas', 'preguiça', 'não faça isso', 'você precisa praticar'];
const PROIBIDAS_RX = [
  [/\bmovimentos?\b/, 'movimento'], [/\bbasic[oa]s?\b/, 'básico'], [/\bcabe no bolso\b/, 'cabe no bolso'], [/\bcusto[- ]beneficio\b/, 'custo-benefício'],
  [/\btuas primeiras semanas\b/, 'tuas primeiras semanas'], [/\bpreguic\w*/, 'preguiça'], [/\bnao faca isso\b/, 'não faça isso'],
];
// Item 0.6
const REGRA6_RX = [
  [/\bdescontos?\b/, 'desconto'], [/\bcashback\b/, 'cashback'], [/\bcomiss(ao|oes)\b/, 'comissão'], [/\bporcentage\w*|\bpor cento\b|%/, 'porcentagem'],
  [/\bpromoc(ao|oes)\b|\boferta\b|\bliquidac\w*/, 'promoção'], [/r\$|\breais\b|\bpreco\b/, 'preço'],
  [/\bemagrec\w*|\bperder peso\b|\bperda de peso\b|\bqueimar gordura\b|\bsecar\b/, 'promessa de corpo'],
  [/\bcura[rs]?\b|\bcurou\b|\bnunca mais dor\b|\bsem dor\b|\bacaba com a dor\b|\btratamento\b/, 'promessa de saúde'],
  [/\bvoce precisa\b/, 'você precisa'],
];
const NUM_PALAVRA = {
  dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12, treze: 13,
  catorze: 14, quatorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19, vinte: 20, trinta: 30, quarenta: 40,
  cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90, cem: 100, cento: 100, duzentos: 200, trezentos: 300, quinhentos: 500, mil: 1000, milhao: 1e6,
};
// números presentes num texto (algarismos e por extenso), como valores
function numerosDe(texto) {
  const s = semAcento(texto);
  const out = [];
  for (const m of s.matchAll(/\d+(?:[.,]\d+)?/g)) out.push({ trecho: m[0], valor: Number(m[0].replace(',', '.')), idx: m.index, fim: m.index + m[0].length });
  for (const m of s.matchAll(/\b[a-z]+\b/g)) if (NUM_PALAVRA[m[0]] != null) out.push({ trecho: m[0], valor: NUM_PALAVRA[m[0]], idx: m.index, fim: m.index + m[0].length });
  return { s, nums: out };
}
const HORA_DEPOIS = /^\s*(e (meia|quinze|trinta)\s*)?(da (manha|tarde|noite|madrugada)|horas?\b|h\b|em ponto)/;
const HORA_ANTES = /(\bas|\bate as|\bpor volta das|\bdas)\s*$/;

// termos técnicos: palavras de material/tecnologia + nomes próprios no meio da frase
const TECNICOS = ['espuma', 'eva', 'mesh', 'gel', 'carbono', 'placa', 'borracha', 'cabedal', 'solado', 'entressola', 'palmilha', 'tecnologia', 'drop', 'fibra',
  'nylon', 'poliuretano', 'knit', 'tpu', 'flyknit', 'primeknit', 'boost', 'zoom', 'react', 'amortecedor', 'gore-tex', 'goretex', 'dry', 'drifit', 'dri-fit',
  'microfibra', 'couro', 'sintetico', 'neoprene', 'elastano', 'poliester', 'algodao', 'tecido', 'malha', 'camadas', 'trava', 'travas', 'cravo', 'cravos'];
const LUGAR_RX = /\b(praia|orla|parque|lagoa|acude|rua|avenida|av\.|bairro|ginasio|estadio|arena|clube|morro|serra|ponta|cabo|ilha|cidade|centro|feira|mercado|shopping|via)\s+(de |do |da |dos |das )?([A-ZÀ-Ý][\p{L}]+)/u;
const LUGARES_CONHECIDOS = ['joao pessoa', 'tambau', 'manaira', 'bessa', 'cabo branco', 'campina grande', 'tambia', 'intermares', 'cabedelo', 'jacare', 'altiplano',
  'bancarios', 'mangabeira', 'recife', 'natal', 'acude velho', 'paraiba', 'parahyba', 'piramide', 'seixas', 'penha', 'coqueirinho', 'ibirapuera'];

// palavras com inicial maiúscula fora do começo da frase (juntando as vizinhas: "Hyper Burst")
function nomesProprios(texto) {
  const out = [];
  for (const frase of String(texto || '').split(/[.!?…:;\n]+/)) {
    const toks = frase.trim().split(/\s+/).filter(Boolean);
    let atual = [];
    toks.forEach((t, i) => {
      const w = t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
      const cap = i > 0 && /^[A-ZÀ-Ý][\p{L}\p{N}]*$/u.test(w) && !/^(Você|Voce|Seus?|Suas?)$/.test(w);
      if (cap) atual.push(w); else { if (atual.length) out.push(atual.join(' ')); atual = []; }
      if (/[,"”)]$/.test(t) && atual.length) { out.push(atual.join(' ')); atual = []; }
    });
    if (atual.length) out.push(atual.join(' '));
  }
  return out;
}

// conferência dos campos que a IA escreveu. ok = false bloqueia o Aprovar; avisos não bloqueiam.
function conferir(res, { marco = '', fatosConfirmados = [], cadastro = '', sensacoes = [], marcas = [], lugaresPermitidos = [] } = {}) {
  const erros = []; const avisos = [];
  const r = res && typeof res === 'object' ? res : {};
  const campos = [...BLOCOS_IA, 'linha_legenda'];
  for (const c of campos) if (!String(r[c] || '').trim()) erros.push({ campo: c, erro: 'campo vazio' });
  const tom = r.tomadas || {};
  for (const b of BLOCOS) if (!String(tom[b] || '').trim()) erros.push({ campo: 'tomadas.' + b, erro: 'tomada vazia' });

  const base = [marco, ...fatosConfirmados, cadastro, ...(sensacoes || []), ...lugaresPermitidos].join(' \n ');
  const permSem = lugaresPermitidos.map((l) => semAcento(l));
  const baseSem = semAcento(base);
  const valoresOk = new Set(numerosDe(base).nums.map((n) => n.valor));

  for (const c of campos) {
    const texto = String(r[c] || '');
    if (!texto.trim()) continue;
    const s = semAcento(texto);
    for (const [rx, nome] of PROIBIDAS_RX) if (rx.test(s)) erros.push({ campo: c, erro: `palavra proibida: "${nome}"` });
    for (const [rx, nome] of REGRA6_RX) if (rx.test(s)) erros.push({ campo: c, erro: `proibido: ${nome}` });
    for (const m of marcas) {
      const k = semAcento(m).trim();
      if (k.length >= 3 && new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(s)) erros.push({ campo: c, erro: `outra marca: "${m}"` });
    }
    // números (item 4.3.3)
    const { nums } = numerosDe(texto);
    for (const n of nums) {
      const depois = s.slice(n.fim, n.fim + 25); const antes = s.slice(Math.max(0, n.idx - 18), n.idx);
      if (HORA_DEPOIS.test(depois) || (HORA_ANTES.test(antes) && n.valor <= 24)) continue;
      if (valoresOk.has(n.valor)) continue;
      erros.push({ campo: c, erro: `número que não está no marco nem num fato confirmado: "${n.trecho}"` });
    }
    // lugar com nome próprio (item 4.1/teste 13): aviso
    const lugares = [];
    const lm = texto.match(LUGAR_RX);
    if (lm) lugares.push(lm[0]);
    for (const l of LUGARES_CONHECIDOS) if (new RegExp(`\\b${l}\\b`).test(s)) lugares.push(l);
    const revisar = lugares.filter((l) => !permSem.some((p) => p.includes(semAcento(l)) || semAcento(l).includes(p)));
    if (revisar.length) avisos.push({ campo: c, aviso: `nome de lugar para revisar: ${[...new Set(revisar)].join(', ')}` });
    const lugaresSem = semAcento(lugares.join(' '));
    // termos técnicos (item 4.3.4)
    for (const t of TECNICOS) {
      if (new RegExp(`\\b${t.replace('-', '[- ]?')}\\b`).test(s) && !new RegExp(`\\b${t.replace('-', '[- ]?')}\\b`).test(baseSem)) {
        erros.push({ campo: c, erro: `termo técnico sem fonte: "${t}"` });
      }
    }
    // nome próprio no meio da frase (tecnologia com nome de marca, ex. "Hyper Burst")
    for (const nome of nomesProprios(texto)) {
      const k = semAcento(nome);
      if (lugaresSem.includes(k) || baseSem.includes(k)) continue;
      erros.push({ campo: c, erro: `termo técnico sem fonte: "${nome}"` });
    }
  }
  if (r.cena && !/^\s*imagin/i.test(String(r.cena))) avisos.push({ campo: 'cena', aviso: 'a cena devia começar com "Imagina"' });
  return { ok: erros.length === 0, erros, avisos };
}

// legenda editada à mão: palavras proibidas e regra 6 (o resto da legenda é montado pelo servidor)
function conferirLegenda(texto) {
  const s = semAcento(texto); const erros = [];
  for (const [rx, nome] of PROIBIDAS_RX) if (rx.test(s)) erros.push({ campo: 'legenda', erro: `palavra proibida: "${nome}"` });
  for (const [rx, nome] of REGRA6_RX) if (nome !== 'preço' && rx.test(s)) erros.push({ campo: 'legenda', erro: `proibido: ${nome}` });
  return { ok: erros.length === 0, erros };
}

// ------------------------------------------------------------- medir (item 5)
function comparar(antes, depois) {
  const a = Number(antes) || 0; const d = Number(depois) || 0;
  const diff = d - a;
  const sinal = diff > 0 ? '+' : diff < 0 ? '−' : '';
  const un = `${sinal}${Math.abs(diff)} ${Math.abs(diff) === 1 ? 'unidade' : 'unidades'}`;
  if (a === 0) return { antes: a, depois: d, diferenca: diff, percentual: null, texto: `${un} (sem base)` };
  const pct = (diff / a) * 100;
  return { antes: a, depois: d, diferenca: diff, percentual: pct, texto: `${un} (${sinal}${Math.abs(pct).toFixed(1).replace('.', ',')}%)` };
}

module.exports = {
  FASES, BLOCOS, BLOCOS_IA, TITULO, PROIBIDAS, marcoPadrao, marcosIniciais, eixoDoRoteiro, centavos, parcelaCentavos, reais,
  oferta, conexao, ABERTURA, legenda, hashtag, palavras, duracao, dominio, confirmar, avaliarPesquisa, usoBate, ficha, tipoProduto,
  conferir, conferirLegenda, nomesProprios, numerosDe, comparar, semAcento,
};
