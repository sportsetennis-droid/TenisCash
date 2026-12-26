// Mecanismo 4 — Calendário esportivo (seção 16).
'use strict';

const { has, pct, div, variacao, V } = require('../base/num');
const dados = require('../base/dados');

const BIGEYE = 'https://www.bigeyeagency.com/insights/seasonal-marketing-tips-for-outdoor-brands';

const itens = [
  {
    id: 'datas', nome: 'Datas comerciais',
    oQueE: 'as datas do ano em que a venda muda.',
    estudo: [
      { frase: 'Em vestuário e calçados, o último trimestre pode responder por até um terço do faturamento do ano.', fonte: 'https://diariodocomercio.com.br/economia/sazonalidade-impulsiona-vendas-varejo-mineiro/' },
      { frase: 'O pico é fácil de prever; o difícil é gerir o período entre um pico e outro.', fonte: 'https://lightspeedhq.com/blog/how-sporting-goods-retailers-can-weather-the-storm-of-seasonality' },
    ],
    dadoDaLoja: 'Calendário editável, já carregado com as datas de 2027. Os eventos esportivos (item 2) entram no mesmo cadastro, com o tipo "Evento esportivo".',
  },
  {
    id: 'eventos', nome: 'Eventos esportivos',
    oQueE: 'competições e provas que mexem com a procura.',
    estudo: [{ frase: 'Na Copa de 2026, a Centauro faturou R$ 1,12 bilhão no 2º trimestre (alta de 19,2%) e vendeu mais de 1 milhão de artigos do torneio, 60% deles camisas da seleção.', fonte: 'https://maquinadoesporte.com.br/?p=240243' }],
    dadoDaLoja: 'Lista de eventos (nome, data, modalidade, produtos ligados), no cadastro do item 1 com o tipo "Evento esportivo".',
  },
  {
    id: 'preparacao', nome: 'Preparação da data',
    oQueE: 'o que precisa estar pronto antes de cada data: produto, vitrine, equipe e campanha.',
    estudo: [{ frase: 'Marcas de outdoor revisam o resultado em até duas semanas depois de cada janela de venda.', fonte: BIGEYE }],
    dadoDaLoja: 'Para cada data: produtos e quantidade, data de chegada do estoque, vitrine, escala, campanha no TenisCash, meta de venda, responsável. A preparação se liga à data pelo dia de início.',
  },
  {
    id: 'saida', nome: 'Regra de saída',
    oQueE: 'o que fazer com o que sobrar depois da data.',
    estudo: [
      { frase: 'Uma rede americana passou a remarcar antes de a temporada acabar, enquanto ainda havia procura.', fonte: 'https://www.supplychaindive.com/news/sportsmans-warehouse-inventory-management-timing-/816728/' },
      { frase: 'O cliente aprende o padrão de remarcação da loja, por isso a regra deve ser sempre a mesma.', fonte: 'https://www.rainpos.com/blog/off-season-inventory-planning' },
    ],
    dadoDaLoja: 'Para cada data: data da remarcação e percentual, quantidade recebida e estoque restante (no formulário da preparação, item 3).',
  },
  {
    id: 'revisao', nome: 'Revisão depois da data',
    oQueE: 'comparar o que aconteceu com o planejado.',
    estudo: [{ frase: 'Revisar em até duas semanas depois da janela de venda.', fonte: BIGEYE }],
    dadoDaLoja: 'Venda da data no TenisCash; venda da mesma data no ano anterior. A correção manual (formulário da preparação) vence a do sistema.',
  },
];

const TIPOS = [['data_comercial', 'Data comercial'], ['evento_esportivo', 'Evento esportivo']];
const tabelas = [
  {
    nome: 'GestaoDataComercial', titulo: 'Data comercial ou evento esportivo', item: 'datas', ordem: '"dataInicio"',
    campos: [
      { k: 'tipo', t: 'enum', rot: 'Tipo', obrig: true, ops: TIPOS, padrao: 'data_comercial' },
      { k: 'nome', t: 'text', rot: 'Nome / momento', obrig: true },
      { k: 'dataInicio', t: 'date', rot: 'Data (início)', obrig: true },
      { k: 'dataFim', t: 'date', rot: 'Fim (se for período)' },
      { k: 'modalidade', t: 'text', rot: 'Modalidade' },
      { k: 'produtos', t: 'text', rot: 'Produtos ligados' },
    ],
    validar: (r) => (r.dataFim && r.dataFim < r.dataInicio ? 'O fim não pode ser antes do início.' : null),
  },
  {
    nome: 'GestaoPreparacaoData', titulo: 'Preparação, saída e revisão da data', item: 'preparacao', ordem: '"dataInicio" DESC',
    ajuda: 'Informe o dia de início da data (igual ao do calendário). Se houver duas datas no mesmo dia, informe o nome.',
    campos: [
      { k: 'dataInicio', t: 'date', rot: 'Dia de início da data', obrig: true },
      { k: 'nomeData', t: 'text', rot: 'Nome da data (se houver duas no dia)' },
      { k: 'produtos', t: 'text', rot: 'Produtos' },
      { k: 'quantidade', t: 'int', rot: 'Quantidade planejada', min: 0 },
      { k: 'chegadaEstoque', t: 'date', rot: 'Chegada do estoque' },
      { k: 'vitrine', t: 'bool', rot: 'Vitrine pronta' },
      { k: 'escala', t: 'bool', rot: 'Escala pronta' },
      { k: 'campanha', t: 'bool', rot: 'Campanha no TenisCash' },
      { k: 'metaVenda', t: 'brl', rot: 'Meta de venda', min: 0 },
      { k: 'responsavel', t: 'text', rot: 'Responsável' },
      { k: 'remarcacaoData', t: 'date', rot: 'Data da remarcação' },
      { k: 'remarcacaoPct', t: 'pct', rot: 'Remarcação (%)', min: 0, max: 100 },
      { k: 'quantidadeRecebida', t: 'int', rot: 'Quantidade recebida', min: 0 },
      { k: 'estoqueRestante', t: 'int', rot: 'Estoque restante', min: 0 },
      { k: 'vendaManual', t: 'brl', rot: 'Venda da data (correção manual)', min: 0 },
      { k: 'vendaAnoAnteriorManual', t: 'brl', rot: 'Venda no ano anterior (correção manual)', min: 0 },
    ],
  },
];

// calendário de 2027 (prompt, item 1)
const DATAS_2027 = [
  ['Volta às aulas e férias', '2027-01-01', '2027-02-28'],
  ['Carnaval', '2027-02-09', null],
  ['Dia do Consumidor', '2027-03-15', null],
  ['Páscoa', '2027-03-28', null],
  ['Dia das Mães', '2027-05-09', null],
  ['Dia dos Namorados', '2027-06-12', null],
  ['São João', '2027-06-24', null],
  ['Dia dos Pais', '2027-08-08', null],
  ['Dia das Crianças', '2027-10-12', null],
  ['Black Friday', '2027-11-26', null],
  ['Natal', '2027-12-25', null],
];

// carrega as datas de 2027 na loja que ainda não tem nenhuma data comercial (idempotente)
async function semente(db, lojaId) {
  const vals = []; const ph = [];
  DATAS_2027.forEach(([nome, ini, fim], i) => {
    const b = 2 + i * 3;
    ph.push(`($${b}, $${b + 1}::date, $${b + 2}::date)`);
    vals.push(nome, ini, fim);
  });
  await db.$executeRawUnsafe(
    `INSERT INTO "GestaoDataComercial" ("lojaId", "tipo", "nome", "dataInicio", "dataFim", "createdBy", "updatedBy")
     SELECT $1, 'data_comercial', v.nome, v.ini, v.fim, 'calendário 2027', 'calendário 2027' FROM (VALUES ${ph.join(', ')}) AS v(nome, ini, fim)
     WHERE NOT EXISTS (SELECT 1 FROM "GestaoDataComercial" WHERE "lojaId" = $1 AND "tipo" = 'data_comercial')`,
    lojaId, ...vals).catch(() => 0);
}

// ---------------------------------------------------------------- contas puras
const contraAnoAnterior = (venda, anterior) => variacao(venda, anterior);
const pesoDaData = (semanaData, mediaSemanal) => div(semanaData, mediaSemanal);
const sobra = (restante, recebido) => pct(restante, recebido);
const antecedencia = (chegada, data) => (chegada && data ? dados.diasEntre(chegada, data) : null);
const somaVendas = (porDia, de, ate) => { const v = porDia.filter((d) => d.dia >= de && d.dia <= ate); return v.length ? v.reduce((s, d) => s + d.valor, 0) : null; };
function trimestre(dia) {
  const a = Number(dia.slice(0, 4)); const q = Math.floor((Number(dia.slice(5, 7)) - 1) / 3);
  const ini = new Date(Date.UTC(a, q * 3, 1)).toISOString().slice(0, 10);
  const fim = dados.somaDias(new Date(Date.UTC(a, q * 3 + 3, 1)).toISOString().slice(0, 10), -1);
  return { ini, fim };
}
const CHECK = [['produtos', 'Produtos'], ['quantidade', 'Quantidade'], ['chegadaEstoque', 'Chegada do estoque'], ['vitrine', 'Vitrine'], ['escala', 'Escala'], ['campanha', 'Campanha no TenisCash'], ['metaVenda', 'Meta de venda'], ['responsavel', 'Responsável']];
function checklist(p) { return CHECK.map(([k, rot]) => ({ rot, feito: p[k] === true || (p[k] !== false && has(p[k])) })); }
function prepDa(data, preps) {
  return preps.find((p) => p.dataInicio === data.dataInicio && (!p.nomeData || p.nomeData.trim().toLowerCase() === String(data.nome).trim().toLowerCase())) || null;
}

function calcular(raw, ctx) {
  const { registros = {}, porDia = [] } = raw;
  const datas = registros.GestaoDataComercial || [];
  const preps = registros.GestaoPreparacaoData || [];
  const out = {}; const resumo = {};
  const fimDe = (d) => d.dataFim || d.dataInicio;

  for (const [item, tipo] of [['datas', 'data_comercial'], ['eventos', 'evento_esportivo']]) {
    const lista = datas.filter((d) => d.tipo === tipo);
    if (!lista.length) continue;
    const prox = lista.filter((d) => fimDe(d) >= ctx.hoje).sort((a, b) => (a.dataInicio < b.dataInicio ? -1 : 1));
    const falt = (d) => Math.max(0, dados.diasEntre(ctx.hoje, d.dataInicio));
    out[item] = prox.length
      ? [{ t: 'tabela', cols: [{ rot: 'Data' }, { rot: item === 'datas' ? 'Momento' : 'Evento' }, { rot: 'Modalidade' }, { rot: 'Faltam', n: true }],
        linhas: prox.map((d) => [V('texto', d.dataFim ? d.dataInicio.split('-').reverse().join('/') + ' a ' + d.dataFim.split('-').reverse().join('/') : d.dataInicio.split('-').reverse().join('/')), V('texto', d.nome), V('texto', d.modalidade), V('dias', falt(d))]) }]
      : [{ t: 'texto', v: 'Nenhuma data à frente no cadastro.' }];
    resumo[item] = prox.length ? V('dias', falt(prox[0]), { prefixo: prox[0].nome }) : null;
  }

  // 3 Preparação — antecedência do estoque e checklist
  const comPrep = datas.map((d) => ({ d, p: prepDa(d, preps) })).filter((x) => x.p);
  if (comPrep.length) {
    out.preparacao = comPrep.sort((a, b) => (a.d.dataInicio < b.d.dataInicio ? -1 : 1)).map(({ d, p }) => {
      const ck = checklist(p);
      return { t: 'kv', linhas: [
        { rot: d.nome + ' (' + d.dataInicio.split('-').reverse().join('/') + '): antecedência do estoque', v: V('dias', antecedencia(p.chegadaEstoque, d.dataInicio)) },
        { rot: 'Feito', v: V('texto', ck.filter((c) => c.feito).map((c) => c.rot).join(', ') || null) },
        { rot: 'Falta', v: V('texto', ck.filter((c) => !c.feito).map((c) => c.rot).join(', ') || 'nada') },
      ] };
    });
    const futura = comPrep.filter((x) => fimDe(x.d) >= ctx.hoje);
    const alvo = futura.length ? futura[0] : null;
    resumo.preparacao = alvo ? V('int', checklist(alvo.p).filter((c) => c.feito).length, { prefixo: alvo.d.nome, sufixo: 'de ' + CHECK.length + ' itens prontos' }) : null;
  }

  // 4 Regra de saída — sobra
  const comSobra = comPrep.filter((x) => has(x.p.quantidadeRecebida) || has(x.p.estoqueRestante) || has(x.p.remarcacaoData));
  if (comSobra.length) {
    out.saida = [{ t: 'tabela', cols: [{ rot: 'Data' }, { rot: 'Remarcação' }, { rot: '%', n: true }, { rot: 'Recebido', n: true }, { rot: 'Restante', n: true }, { rot: 'Sobra', n: true }],
      linhas: comSobra.map(({ d, p }) => [V('texto', d.nome), V('data', p.remarcacaoData), V('pct', p.remarcacaoPct), V('int', p.quantidadeRecebida), V('int', p.estoqueRestante), V('pct', sobra(p.estoqueRestante, p.quantidadeRecebida))]) }];
    const ult = comSobra.filter(({ p }) => sobra(p.estoqueRestante, p.quantidadeRecebida) != null).pop();
    resumo.saida = ult ? V('pct', sobra(ult.p.estoqueRestante, ult.p.quantidadeRecebida), { prefixo: ult.d.nome + ': sobra' }) : null;
  }

  // 5 Revisão — datas já começadas
  const passadas = datas.filter((d) => d.dataInicio <= ctx.hoje).sort((a, b) => (a.dataInicio < b.dataInicio ? -1 : 1));
  const linhas = []; let ultimo = null;
  for (const d of passadas) {
    const p = prepDa(d, preps) || {};
    const fim = d.dataFim || d.dataInicio;
    const venda = has(p.vendaManual) ? p.vendaManual : somaVendas(porDia, d.dataInicio, fim);
    const ant = has(p.vendaAnoAnteriorManual) ? p.vendaAnoAnteriorManual : somaVendas(porDia, dados.somaAnos(d.dataInicio, -1), dados.somaAnos(fim, -1));
    const sem = somaVendas(porDia, d.dataInicio, dados.somaDias(d.dataInicio, 6));
    const q = trimestre(d.dataInicio);
    const vq = somaVendas(porDia, q.ini, q.fim);
    const media = vq == null ? null : vq / ((dados.diasEntre(q.ini, q.fim) + 1) / 7);
    const v = contraAnoAnterior(venda, ant); const pe = pesoDaData(sem, media);
    if (venda == null && ant == null && pe == null) continue;
    linhas.push([V('texto', d.nome), V('brl', venda), V('brl', ant), V('pct', v, { sinal: true }), V('num1', pe)]);
    ultimo = { nome: d.nome, v };
  }
  if (linhas.length) {
    out.revisao = [{ t: 'tabela', cols: [{ rot: 'Data' }, { rot: 'Venda da data', n: true }, { rot: 'Ano anterior', n: true }, { rot: 'Contra o ano anterior', n: true }, { rot: 'Peso da data', n: true }], linhas },
      { t: 'texto', v: 'Peso da data = venda da semana da data ÷ média semanal do trimestre.' }];
    resumo.revisao = ultimo && ultimo.v != null ? V('pct', ultimo.v, { sinal: true, prefixo: ultimo.nome }) : null;
  }
  return { itens: out, resumo };
}

async function carregar(db, lojaId, ctx, registros) {
  const datas = registros.GestaoDataComercial || [];
  const passadas = datas.filter((d) => d.dataInicio <= ctx.hoje);
  if (!passadas.length) return { porDia: [] };
  const ini = passadas.reduce((m, d) => (d.dataInicio < m ? d.dataInicio : m), ctx.hoje);
  const de = dados.somaAnos(trimestre(ini).ini, -1);
  return { porDia: await dados.vendasPorDia(db, lojaId, de, ctx.hoje) };
}

module.exports = {
  slug: 'calendario-esportivo', titulo: 'Calendário esportivo',
  definicao: 'As datas que mudam a venda e o que precisa estar pronto antes de cada uma.',
  itens, tabelas, carregar, calcular, semente,
  contas: { contraAnoAnterior, pesoDaData, sobra, antecedencia, somaVendas, trimestre, checklist },
  DATAS_2027,
};
