// Seção 22 — Avaliação do vendedor: contas puras (sem banco).
// Regra 1: sem dado, "falta dado" com o motivo, nunca zero. Regra 3: dinheiro 2 casas,
// percentual e variação 1 casa, meio para cima (num.js da Gestão: a conta de arredondar é uma só).
'use strict';

const { has, div, pct, variacao, V } = require('../gestao/base/num');
const eixoR = require('../eixo/regras');

const CONFIG_PADRAO = {
  janelaOfertaVendaDias: 7,
  mesesMedia: 3,
  // mapa de categorias (o Douglas confere na tela "Mapa de categorias"): texto contido na categoria do produto
  calcado: ['tenis', 'chuteira'],
  meiaAcessorio: ['meia', 'acessorio'],
  roupa: ['roupa', 'vestuario'],
  marcaPropria: ['sports & tennis', 'sports e tennis', 'sports&tennis', 'esportes e tenis'],
  // cadastro completo: ainda não existe regra no TenisCash; proposta a confirmar pelo Douglas
  camposCadastro: ['nome', 'telefone', 'cpf'],
};

const CAMPOS_CADASTRO = { nome: 'Nome', telefone: 'Telefone (WhatsApp)', cpf: 'CPF', nascimento: 'Data de nascimento', email: 'E-mail', cidade: 'Cidade' };

const fold = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const contem = (txt, lista) => { const t = fold(txt); return !!t && (lista || []).some((x) => t.includes(fold(x))); };

// grupo do item: 'calcado' | 'meiaAcessorio' | 'roupa' | null. A meia que vem como categoria de roupa
// ou sem categoria é reconhecida pelo nome ("MEIA ...").
function grupoItem(item, cfg = CONFIG_PADRAO) {
  if (contem(item.categoria, cfg.calcado)) return 'calcado';
  if (contem(item.categoria, cfg.meiaAcessorio) || /^meias?\b/.test(fold(item.nome))) return 'meiaAcessorio';
  if (contem(item.categoria, cfg.roupa)) return 'roupa';
  return null;
}
const ehMarcaPropria = (marca, cfg = CONFIG_PADRAO) => contem(marca, cfg.marcaPropria);

// ---------------------------------------------------------------- períodos
const iso = (d) => d.toISOString().slice(0, 10);
const ultimoDia = (ano, mes0) => new Date(Date.UTC(ano, mes0 + 1, 0)).getUTCDate();
function mesDe(ymd, delta) { const [a, m] = ymd.split('-').map(Number); const d = new Date(Date.UTC(a, m - 1 + delta, 1)); return { ano: d.getUTCFullYear(), mes0: d.getUTCMonth() }; }
function intervaloMes({ ano, mes0 }, ateDia) {
  const fim = Math.min(ateDia || 99, ultimoDia(ano, mes0));
  return { de: iso(new Date(Date.UTC(ano, mes0, 1))), ate: iso(new Date(Date.UTC(ano, mes0, fim))) };
}
// regra 2: mês atual (dia 1 até hoje) contra o anterior pelos mesmos dias; e os N meses fechados antes
function periodos(hoje, mesesMedia = 3) {
  const dia = Number(hoje.slice(8, 10));
  const atual = intervaloMes(mesDe(hoje, 0), dia);
  const anterior = intervaloMes(mesDe(hoje, -1), dia);
  const fechados = [];
  for (let i = 1; i <= mesesMedia; i++) fechados.push(intervaloMes(mesDe(hoje, -i)));
  return { atual, anterior, fechados };
}

// ---------------------------------------------------------------- pedaços das contas
// vendas: [{ id, valor, cliente, itens: [{ productId, categoria, nome, marca, qtd, valor, precoTabela, eixo }] }]
function pecasTicket(vendas) {
  const n = vendas.length;
  if (!n) return { pecasPorVenda: null, ticket: null, precoPeca: null, n: 0, pecas: null, valor: null };
  const valor = vendas.reduce((s, v) => s + (Number(v.valor) || 0), 0);
  const pecas = vendas.reduce((s, v) => s + (v.itens || []).reduce((a, i) => a + (Number(i.qtd) || 0), 0), 0);
  return { n, pecas, valor, pecasPorVenda: div(pecas, n), ticket: div(valor, n), precoPeca: div(valor, pecas) };
}

function vendaCasada(vendas, cfg = CONFIG_PADRAO) {
  let comCalcado = 0; let casadas = 0;
  for (const v of vendas) {
    const g = new Set((v.itens || []).map((i) => grupoItem(i, cfg)));
    if (!g.has('calcado')) continue;
    comCalcado++; if (g.has('meiaAcessorio')) casadas++;
  }
  return { comCalcado, casadas, pct: comCalcado ? pct(casadas, comCalcado) : null };
}

// (preço de tabela − preço vendido) ÷ preço de tabela × 100, somando os itens. Item sem preço de tabela fica fora.
function descontoMedio(vendas) {
  let tab = 0; let vend = 0; let semTabela = 0; let comTabela = 0;
  for (const v of vendas) for (const i of v.itens || []) {
    if (!has(i.precoTabela) || !(Number(i.precoTabela) > 0)) { semTabela++; continue; }
    comTabela++; tab += Number(i.precoTabela) * (Number(i.qtd) || 0); vend += Number(i.valor) || 0;
  }
  return { comTabela, semTabela, pct: comTabela && tab > 0 ? ((tab - vend) / tab) * 100 : null };
}

function eixo(vendas) {
  const itens = [];
  for (const v of vendas) for (const i of v.itens || []) itens.push({ qtd: i.qtd, valor: i.valor, principal: i.eixo || null });
  return eixoR.vendaPorEixo(itens);
}

function roupaPropria(vendas, cfg = CONFIG_PADRAO) {
  let roupa = 0; let propria = 0;
  for (const v of vendas) for (const i of v.itens || []) {
    if (grupoItem(i, cfg) !== 'roupa') continue;
    const q = Number(i.qtd) || 0; roupa += q; if (ehMarcaPropria(i.marca, cfg)) propria += q;
  }
  return { roupa, propria, pct: roupa ? pct(propria, roupa) : null };
}

// cliente: { nome, telefone, cpf, nascimento, email, cidade } ou null (venda sem cliente)
function cadastroCompleto(cliente, campos = CONFIG_PADRAO.camposCadastro) {
  if (!cliente) return false;
  const ok = {
    nome: (x) => { const t = fold(x); return t.length >= 2 && t !== 'cliente' && t !== 'consumidor'; },
    telefone: (x) => String(x || '').replace(/\D/g, '').length >= 10,
    cpf: (x) => String(x || '').replace(/\D/g, '').length === 11,
    nascimento: (x) => !!String(x || '').trim(),
    email: (x) => /.+@.+\..+/.test(String(x || '')),
    cidade: (x) => !!String(x || '').trim(),
  };
  return campos.every((c) => (ok[c] ? ok[c](cliente[c]) : true));
}

// oferta que virou venda: o cliente comprou o produto oferecido em até N dias depois do clique
// compras: [{ clienteId, produtoId, ts(ms), saleId }]
function virouVenda(oferta, compras, dias = CONFIG_PADRAO.janelaOfertaVendaDias) {
  const ini = Number(oferta.ts); const fim = ini + dias * 86400000;
  const c = (compras || []).filter((x) => x.clienteId === oferta.clienteId && x.produtoId === oferta.produtoId && Number(x.ts) > ini && Number(x.ts) <= fim)
    .sort((a, b) => a.ts - b.ts)[0];
  return c ? c.saleId : null;
}

// janelas: [{ deadline, recompraDay }] da recompra.js. Conta as que terminaram no período.
function taxaRecompra(janelas, de, ate) {
  const venc = (janelas || []).filter((j) => j.deadline >= de && j.deadline <= ate);
  const voltaram = venc.filter((j) => j.recompraDay).length;
  return { vencidas: venc.length, voltaram, pct: venc.length ? pct(voltaram, venc.length) : null };
}

// ---------------------------------------------------------------- os indicadores (item 1)
const FALTA = (motivo) => ({ falta: motivo });
const val = (tipo, v, motivo, extra) => (has(v) ? V(tipo, v, extra) : FALTA(motivo));

// raw: { vendas, horas:{valor,fonte}|null, camera:{ligada, atendimentos, ligadas}, clientes:{[vendaId]:cliente},
//        ofertas:{n, viraram}, janelas, de, ate }
function indicadores(raw, cfg = CONFIG_PADRAO) {
  const vendas = raw.vendas || [];
  const semVenda = 'sem venda no período';
  const pt = pecasTicket(vendas);
  const cam = raw.camera || { ligada: false };
  const clientesDiferentes = new Set(vendas.map((v) => v.cliente).filter(Boolean)).size;
  const horas = raw.horas && has(raw.horas.valor) && raw.horas.valor > 0 ? raw.horas : null;
  const casada = vendaCasada(vendas, cfg);
  const desc = descontoMedio(vendas);
  const ex = eixo(vendas);
  const roupa = roupaPropria(vendas, cfg);
  const completos = vendas.filter((v) => cadastroCompleto((raw.clientes || {})[v.id] || null, cfg.camposCadastro)).length;
  const rec = taxaRecompra(raw.janelas, raw.de, raw.ate);
  const of = raw.ofertas || null;

  const L = [];
  // Bloco 1 — Volume
  L.push({ id: 'vendas', bloco: 1, nome: 'Vendas (R$)', ...val('brl', pt.valor, semVenda) });
  if (cam.ligada) L.push({ id: 'clientes', bloco: 1, nome: 'Clientes atendidos', ...val('int', cam.atendimentos || null, 'nenhum atendimento atribuído pela câmera') });
  else L.push({ id: 'clientes', bloco: 1, nome: 'Clientes que compraram', ...val('int', clientesDiferentes || null, vendas.length ? 'venda sem cliente vinculado' : semVenda) });
  L.push({ id: 'vendaHora', bloco: 1, nome: 'Venda por hora trabalhada', ...(horas ? val('brl', div(pt.valor, horas.valor), semVenda, { nota: 'horas pelo ' + horas.fonte }) : FALTA('horas')) });
  L.push({ id: 'conversao', bloco: 1, nome: 'Conversão', ...(cam.ligada ? val('pct', pct(cam.ligadas, cam.atendimentos), 'nenhum atendimento atribuído pela câmera') : FALTA('câmera não ligada')) });
  // Bloco 2 — Qualidade da venda
  L.push({ id: 'pecasVenda', bloco: 2, nome: 'Peças por venda', ...val('num1', pt.pecasPorVenda, semVenda) });
  L.push({ id: 'ticket', bloco: 2, nome: 'Ticket médio', ...val('brl', pt.ticket, semVenda) });
  L.push({ id: 'precoPeca', bloco: 2, nome: 'Preço médio por peça', ...val('brl', pt.precoPeca, semVenda) });
  L.push({ id: 'casada', bloco: 2, nome: 'Venda casada', ...val('pct', casada.pct, vendas.length ? 'nenhuma venda com tênis ou chuteira' : semVenda) });
  L.push({ id: 'desconto', bloco: 2, nome: 'Desconto médio', ...val('pct', desc.pct, vendas.length ? 'a venda ainda não gravava o preço de tabela' : semVenda,
    desc.semTabela && desc.comTabela ? { nota: desc.semTabela + ' item(ns) sem preço de tabela ficaram fora' } : undefined) });
  const temFase = ex && ex.pecasFase;
  for (const f of ['COMECAR', 'PRATICAR', 'PERFORMAR']) {
    const x = temFase ? ex.fases.find((y) => y.eixo === f) : null;
    L.push({ id: 'eixo' + f, bloco: 2, nome: 'Eixo: ' + eixoR.CURTO[f], ...val('pct', x ? x.pct : null, ex ? 'nenhuma peça de fase classificada' : semVenda) });
  }
  // sem nenhuma peça classificada no eixo, Viver 0% seria zero inventado: falta dado
  const classificadas = ex ? ex.pecasFase + ex.viver.pecas : 0;
  L.push({ id: 'eixoVIVER', bloco: 2, nome: 'Eixo: Viver (do total)', ...val('pct', ex && classificadas ? ex.viver.pct : null, ex ? 'nenhuma peça classificada no eixo' : semVenda) });
  L.push({ id: 'roupaPropria', bloco: 2, nome: 'Roupa da marca própria', ...val('pct', roupa.pct, vendas.length ? 'nenhuma roupa vendida' : semVenda) });
  // Bloco 3 — Relacionamento
  L.push({ id: 'cadastro', bloco: 3, nome: 'Cadastros completos', ...val('pct', vendas.length ? pct(completos, vendas.length) : null, semVenda) });
  L.push({ id: 'ofertas', bloco: 3, nome: 'Ofertas no digital', ...(of ? V('int', of.n) : FALTA('botão de oferta ainda não usado')),
    ...(of ? { extra: { rot: 'ofertas que viraram venda', v: V('int', of.viraram) } } : {}) });
  L.push({ id: 'recompra', bloco: 3, nome: 'Recompra da carteira em 60 dias', ...val('pct', rec.pct, 'nenhuma janela de 60 dias terminou no período') });
  return { lista: L, base: { vendas: pt.n, pecas: pt.pecas, casada, desc, roupa, recompra: rec, completos, clientesDiferentes } };
}

// número cru de um indicador (para comparar, médias e meta)
const numero = (ind) => (ind && !ind.falta && has(ind.v) ? Number(ind.v) : null);

// regra 2: atual × anterior (variação) e média dos meses fechados
function comparar(atual, anterior, fechados) {
  return atual.lista.map((a) => {
    const b = anterior.lista.find((x) => x.id === a.id);
    const meses = (fechados || []).map((f) => numero(f.lista.find((x) => x.id === a.id))).filter(has);
    const media = meses.length ? meses.reduce((s, x) => s + x, 0) / meses.length : null;
    const va = variacao(numero(a), numero(b));
    return Object.assign({}, a, {
      anterior: b ? (b.falta ? { falta: b.falta } : { tipo: b.tipo, v: b.v }) : null,
      variacao: has(va) ? V('pct', va, { sinal: true }) : null,
      seta: has(va) ? (va > 0 ? 'sobe' : va < 0 ? 'desce' : 'igual') : null,
      media: has(media) ? V(a.tipo || (b && b.tipo) || 'num1', media) : null,
      mesesNaMedia: meses.length,
    });
  });
}

// ---------------------------------------------------------------- reunião (item 3)
const INDICADORES_META = ['vendas', 'clientes', 'vendaHora', 'conversao', 'pecasVenda', 'ticket', 'precoPeca', 'casada', 'desconto', 'eixoCOMECAR', 'eixoPRATICAR', 'eixoPERFORMAR', 'eixoVIVER', 'roupaPropria', 'cadastro', 'ofertas', 'recompra'];
class ReuniaoInvalida extends Error { constructor(m) { super(m); this.status = 400; } }
function validarReuniao(b, jaTemNoMes) {
  if (jaTemNoMes) throw new ReuniaoInvalida('Um ponto por vez: este vendedor já escolheu um indicador neste mês.');
  if (!INDICADORES_META.includes(b.indicadorEscolhido)) throw new ReuniaoInvalida('Escolha um indicador.');
  const meta = Number(String(b.metaValor == null ? '' : b.metaValor).replace(',', '.'));
  if (!Number.isFinite(meta)) throw new ReuniaoInvalida('A meta tem que ser um número.');
  const como = String(b.comoVaiFazer || '').trim();
  if (!como) throw new ReuniaoInvalida('Escreva em uma frase como vai fazer.');
  return { indicadorEscolhido: b.indicadorEscolhido, metaValor: meta, comoVaiFazer: como.slice(0, 300), notaAdmin: String(b.notaAdmin || '').trim().slice(0, 4000) || null };
}
// a meta vale para o mês seguinte ao da reunião
function periodoDaMeta(dataReuniao) { return intervaloMes(mesDe(dataReuniao, 1)); }
const diferenca = (resultado, meta) => (has(resultado) && has(meta) ? Number(resultado) - Number(meta) : null);

// mensagem pronta do botão "Oferecer produto" (preço em 10x sem juros, total pequeno)
function mensagemOferta({ cliente, vendedor, loja, produto, preco, link }) {
  const p = Number(preco) || 0;
  const parc = (p / 10).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const tot = p.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const primeiro = String(cliente || '').trim().split(/\s+/)[0] || '';
  return `Oi${primeiro ? ' ' + primeiro : ''}! Aqui é ${vendedor || 'o vendedor'} da ${loja || 'Sports & Tennis'}. Separei para você: ${produto}. ` +
    (p > 0 ? `Sai em 10x de R$ ${parc} sem juros (total R$ ${tot}). ` : '') + (link ? `Foto: ${link} ` : '') + 'Quer que eu guarde o seu número?';
}

module.exports = {
  CONFIG_PADRAO, CAMPOS_CADASTRO, INDICADORES_META, ReuniaoInvalida, fold, grupoItem, ehMarcaPropria,
  periodos, intervaloMes, pecasTicket, vendaCasada, descontoMedio, eixo, roupaPropria, cadastroCompleto,
  virouVenda, taxaRecompra, indicadores, numero, comparar, validarReuniao, periodoDaMeta, diferenca, mensagemOferta,
};
