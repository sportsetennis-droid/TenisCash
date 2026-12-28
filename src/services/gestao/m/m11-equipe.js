// Mecanismo 11 — Equipe (seção 16).
'use strict';

const { has, div, pct, V } = require('../base/num');
const dados = require('../base/dados');
const tabelas = require('../base/tabelas');
const { FUNCIONARIO, FOLHA_MENSAL, custoPessoal } = require('./compartilhadas');
const ATENDIMENTO = require('./m02-caminho-do-cliente').tabelas[0];

const MCK_SELL = 'https://www.mckinsey.com/industries/retail/our-insights/rediscovering-the-art-of-selling';
const FAIXAS = [['manha', 'Manhã (até 12h)', 0, 720], ['tarde', 'Tarde (12h às 18h)', 720, 1080], ['noite', 'Noite (depois das 18h)', 1080, 1440]];
const DIAS = [['todos', 'Todos os dias'], ['seg', 'Segunda'], ['ter', 'Terça'], ['qua', 'Quarta'], ['qui', 'Quinta'], ['sex', 'Sexta'], ['sab', 'Sábado'], ['dom', 'Domingo']];
const DIA_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];
const REGRA_ESCOLA = 'Regra da Seção 14: a ação vira "automática" quando passa de 80% por 3 semanas e vem com alta de conversão.';

const itens = [
  {
    id: 'escala', nome: 'Escala pelo fluxo',
    oQueE: 'montar a escala pela quantidade de gente que entra em cada horário.',
    estudo: [
      { frase: 'Em mais de 500 lojas, cada US$ 1 a mais de folha trouxe de US$ 4 a US$ 28 de venda, conforme o nível de pessoal da loja; só redistribuir a folha entre as lojas renderia de 2% a 3% mais venda sem custo extra.', fonte: 'https://knowledge.wharton.upenn.edu/?p=6178' },
      { frase: 'Para testar a escala, comparar a venda dos dias com equipe completa e com falta.', fonte: 'https://almanac.upenn.edu/articles/retails-big-mistake-slashing-payroll-cuts-into-profits/' },
    ],
    dadoDaLoja: 'Escala por dia e hora (quem está no salão) e entradas por hora da contagem da Avaliação de ponto (Seção 15).',
  },
  {
    id: 'pico', nome: 'Cobertura do pico',
    oQueE: 'ter gente suficiente no horário de maior movimento.',
    estudo: [
      { frase: 'Em 41 lojas de uma rede, todas estavam com gente de menos num pico de 3 horas por dia.', fonte: 'https://kenaninstitute.unc.edu/?p=3239' },
      { frase: 'Numa rede de vestuário, reforçar o atendimento em certos horários multiplicou a conversão por 1,5 a 2.', fonte: MCK_SELL },
    ],
    dadoDaLoja: 'O admin define, por loja, quantos vendedores são necessários em cada faixa de horário. Os vendedores no salão vêm da escala (média dos dias escalados no período).',
  },
  {
    id: 'venda-hora', nome: 'Venda por hora',
    oQueE: 'quanto a loja vende por hora de equipe no salão.',
    estudo: [{ frase: 'Com preço médio de US$ 200 e margem de 10%, o vendedor se paga vendendo um produto a mais por hora.', fonte: MCK_SELL }],
    dadoDaLoja: 'Venda do TenisCash e horas de cada vendedor no salão (escala; sem escala, o ponto da loja).',
  },
  {
    id: 'treinamento', nome: 'Treinamento',
    oQueE: 'as lições da Escola aplicadas no atendimento.',
    estudo: [{ frase: 'Lojas com mais rotatividade, menos treino e menos gente tinham mais problemas de operação.', fonte: 'https://www.leanblog.org/wp-content/uploads/2017/09/LeanBlog228_HR_09272017.pdf' }],
    dadoDaLoja: 'Ações da Escola marcadas pelo vendedor (botão "fiz a ação" da Seção 14) e atendimentos lançados no Caminho do cliente.',
  },
  {
    id: 'rotatividade', nome: 'Rotatividade',
    oQueE: 'quantas pessoas saem da equipe e quanto tempo ficam.',
    estudo: [
      { frase: 'Em São Paulo, lojas de vestuário, tecidos e calçados têm a maior rotatividade do comércio: 79,1% em 2026, contra 65,8% em 2022.', fonte: 'https://sbtnews.sbt.com.br/noticia/brasil/comercio-de-sp-tem-alta-rotatividade-e-falta-de-mao-de-obra' },
      { frase: 'Repor um funcionário pode custar de 4 a 8 salários mensais.', fonte: 'https://mercadoeconsumo.com.br/03/04/2025/destaque-do-dia/como-reduzir-a-alta-rotatividade-no-setor-supermercadista-e-qualificar-a-mao-de-obra/' },
    ],
    dadoDaLoja: 'Cada funcionário: data de entrada, data de saída e motivo da saída.',
  },
  {
    id: 'folha', nome: 'Peso da folha',
    oQueE: 'quanto custa a equipe em relação à venda.',
    estudo: [{ nota: 'O estudo não traz um número de referência para esta conta. A medida é da própria loja.' }],
    dadoDaLoja: 'Custo mensal de pessoal (salários, encargos, benefícios) por loja; venda do mês no TenisCash.',
  },
];

const tabelasM11 = [
  {
    nome: 'GestaoEscala', titulo: 'Escala no salão', item: 'escala', ordem: '"data" DESC, "horaInicio"',
    campos: [
      { k: 'data', t: 'date', rot: 'Data', obrig: true },
      { k: 'vendedor', t: 'vendedor', rot: 'Vendedor' },
      { k: 'horaInicio', t: 'time', rot: 'Entra no salão', obrig: true },
      { k: 'horaFim', t: 'time', rot: 'Sai do salão', obrig: true },
    ],
    validar: (r) => (r.horaFim <= r.horaInicio ? 'A saída tem que ser depois da entrada.' : null),
  },
  {
    nome: 'GestaoNecessidadeVendedor', titulo: 'Vendedores necessários', item: 'pico', unico: ['faixa', 'diaSemana'],
    campos: [
      { k: 'faixa', t: 'enum', rot: 'Faixa de horário', obrig: true, ops: FAIXAS.map((f) => [f[0], f[1]]) },
      { k: 'diaSemana', t: 'enum', rot: 'Dia da semana', obrig: true, ops: DIAS, padrao: 'todos' },
      { k: 'necessarios', t: 'int', rot: 'Vendedores necessários', obrig: true, min: 0, max: 50 },
    ],
  },
  FUNCIONARIO,
  FOLHA_MENSAL,
];

// ---------------------------------------------------------------- contas puras
const minutos = (hhmm) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const vendaPorHora = (venda, horas) => div(venda, horas);
const coberturaPico = (noSalao, necessarios) => pct(noSalao, necessarios);
const rotatividade = (desligamentos, mediaFuncionarios) => pct(desligamentos, mediaFuncionarios);
const pctAcoes = (acoes, atendimentos) => pct(acoes, atendimentos);
const pesoFolha = (custo, venda) => pct(custo, venda);

// horas no salão por vendedor (escala) e horas do ponto (entrada → saída no mesmo dia, até 16 h).
// Usadas também na Avaliação do vendedor (seção 22): a conta é uma só.
function horasEscala(escala) {
  const m = new Map();
  for (const e of escala || []) { const a = minutos(e.horaInicio); const b = minutos(e.horaFim); if (a == null || b == null || b <= a) continue; const k = e.vendedor || '?'; m.set(k, (m.get(k) || 0) + (b - a) / 60); }
  return m;
}
function horasPonto(ponto) {
  const m = new Map(); const aberto = new Map();
  for (const p of ponto || []) {
    const k = p.userId + '|' + p.dia;
    if (p.type === 'entry') aberto.set(k, p.ts);
    else if (p.type === 'exit' && aberto.has(k)) { const h = (p.ts - aberto.get(k)) / 3600000; aberto.delete(k); if (h > 0 && h < 16) m.set(p.userId, (m.get(p.userId) || 0) + h); }
  }
  return m;
}

// média de funcionários ativos no fim de cada um dos 12 meses até hoje
function mediaAtivos(funcs, hoje) {
  const fins = [];
  for (let i = 0; i < 12; i++) {
    const d = new Date(hoje + 'T12:00:00Z'); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - i + 1); d.setUTCDate(0);
    const fim = d.toISOString().slice(0, 10);
    fins.push(i === 0 ? hoje : fim);
  }
  const ativos = fins.map((f) => funcs.filter((x) => x.entrada <= f && (!x.saida || x.saida > f)).length);
  return ativos.reduce((s, x) => s + x, 0) / ativos.length;
}

// vendedores escalados no salão em cada faixa de um dia
function noSalao(escalaDia, ini, fim) {
  const quem = new Set();
  for (const e of escalaDia) { const a = minutos(e.horaInicio); const b = minutos(e.horaFim); if (a != null && b != null && a < fim && b > ini) quem.add(e.vendedor || e.id); }
  return quem.size;
}

function calcular(raw, ctx) {
  const { registros = {}, contagens = [], vendasDetalhe = [], itensPeriodo = [], atendimentos = [], ponto = [], escola = null, vendasMes = {}, vendedores = [] } = raw;
  const out = {}; const resumo = {};
  const nome = new Map(vendedores.map((v) => [v.id, v.nome]));
  const nomeDe = (id) => nome.get(id) || (id ? 'Vendedor ' + String(id).slice(0, 6) : 'Sem vendedor');
  const escala = (registros.GestaoEscala || []).filter((e) => e.data >= ctx.de && e.data <= ctx.ate);
  const porDia = new Map();
  for (const e of escala) { if (!porDia.has(e.data)) porDia.set(e.data, []); porDia.get(e.data).push(e); }

  // 1 Escala pelo fluxo: entradas por vendedor em cada faixa
  const cont = contagens.filter((c) => c.data >= ctx.de && c.data <= ctx.ate && has(c.entradas));
  if (escala.length && cont.length) {
    const linhas = FAIXAS.map(([k, rot, ini, fim]) => {
      let ent = 0; let vend = 0; let n = 0;
      for (const c of cont) {
        const a = minutos(c.horaInicio); if (a == null || a < ini || a >= fim) continue;
        const b = minutos(c.horaFim) || a + 60;
        const q = noSalao(porDia.get(c.data) || [], a, b);
        if (!q) continue;
        ent += c.entradas; vend += q; n++;
      }
      return { rot, v: n ? div(ent / n, vend / n) : null };
    });
    out.escala = [{ t: 'tabela', cols: [{ rot: 'Faixa' }, { rot: 'Entradas por vendedor', n: true }], linhas: linhas.map((l) => [V('texto', l.rot), V('num1', l.v)]) }];
    const top = linhas.filter((l) => l.v != null).sort((a, b) => b.v - a.v)[0];
    resumo.escala = top ? V('num1', top.v, { prefixo: 'mais entradas por vendedor: ' + top.rot.split(' (')[0] }) : null;
  } else if (escala.length || cont.length) out.escala = [{ t: 'falta', motivo: escala.length ? 'sem contagem de entradas no período' : 'sem escala no período' }];

  // 2 Cobertura do pico
  const nec = registros.GestaoNecessidadeVendedor || [];
  if (nec.length && porDia.size) {
    const linhas = [];
    for (const [k, rot, ini, fim] of FAIXAS) {
      const covs = [];
      for (const [dia, lista] of porDia) {
        const ds = DIA_SEMANA[new Date(dia + 'T12:00:00Z').getUTCDay()];
        const n = nec.find((x) => x.faixa === k && x.diaSemana === ds) || nec.find((x) => x.faixa === k && x.diaSemana === 'todos');
        if (!n || !(n.necessarios > 0)) continue;
        covs.push({ q: noSalao(lista, ini, fim), n: n.necessarios });
      }
      if (!covs.length) { linhas.push({ rot, cob: null }); continue; }
      const q = covs.reduce((s, x) => s + x.q, 0) / covs.length; const nn = covs.reduce((s, x) => s + x.n, 0) / covs.length;
      linhas.push({ rot, q, nn, cob: coberturaPico(q, nn) });
    }
    out.pico = [{ t: 'tabela', cols: [{ rot: 'Faixa' }, { rot: 'No salão (média)', n: true }, { rot: 'Necessários', n: true }, { rot: 'Cobertura', n: true }],
      linhas: linhas.map((l) => [V('texto', l.rot), V('num1', l.q), V('num1', l.nn), V('pct', l.cob)]) }];
    const pior = linhas.filter((l) => l.cob != null).sort((a, b) => a.cob - b.cob)[0];
    resumo.pico = pior ? V('pct', pior.cob, { prefixo: 'menor cobertura: ' + pior.rot.split(' (')[0] }) : null;
  } else if (nec.length || porDia.size) out.pico = [{ t: 'falta', motivo: nec.length ? 'sem escala no período' : 'defina os vendedores necessários por faixa' }];

  // 3 Venda por hora
  // com escala lançada a fonte é a escala (mesmo sem hora válida); sem escala, o ponto
  const hP = escala.length ? null : horasPonto(ponto);
  const horasV = escala.length ? horasEscala(escala) : hP; const fonteHoras = escala.length ? 'escala' : (hP.size ? 'ponto (sem escala lançada)' : null);
  const horasTot = horasV.size ? [...horasV.values()].reduce((s, x) => s + x, 0) : null;
  const vendaTot = vendasDetalhe.length ? vendasDetalhe.reduce((s, v) => s + v.valor, 0) : null;
  const vph = vendaPorHora(vendaTot, horasTot);
  if (vendaTot != null || horasTot != null) {
    const vend = new Map();
    for (const v of vendasDetalhe) { const k = v.vendedor || '?'; if (!vend.has(k)) vend.set(k, { valor: 0, n: 0, itens: 0, ids: new Set() }); const g = vend.get(k); g.valor += v.valor; g.n++; g.ids.add(v.id); }
    const doSale = new Map(vendasDetalhe.map((v) => [v.id, v.vendedor || '?']));
    for (const i of itensPeriodo) { const k = doSale.get(i.saleId); if (k && vend.has(k)) vend.get(k).itens += i.qtd; }
    const atPor = new Map(); for (const a of atendimentos) { const k = a.vendedor || '?'; atPor.set(k, (atPor.get(k) || 0) + (a.quantidade || 0)); }
    const ids = new Set([...vend.keys(), ...horasV.keys()]);
    out['venda-hora'] = [
      { t: 'kv', linhas: [{ rot: 'Venda por hora de equipe no salão', v: V('brl', vph) }, { rot: 'Venda no período', v: V('brl', vendaTot) },
        { rot: 'Horas de equipe no salão', v: V('horas', horasTot), nota: fonteHoras ? 'Fonte: ' + fonteHoras + '.' : 'lance a escala ou use o ponto da loja' }] },
      { t: 'tabela', titulo: 'Por vendedor', cols: [{ rot: 'Vendedor' }, { rot: 'Venda', n: true }, { rot: 'Horas', n: true }, { rot: 'Venda por hora', n: true }, { rot: 'Conversão', n: true }, { rot: 'Itens por venda', n: true }],
        linhas: [...ids].map((k) => { const g = vend.get(k); const h = horasV.get(k); const at = atPor.get(k);
          return [V('texto', nomeDe(k === '?' ? null : k)), V('brl', g ? g.valor : null), V('horas', h), V('brl', vendaPorHora(g ? g.valor : null, h)), V('pct', g && at ? pct(g.n, at) : null), V('num2', g && g.n ? div(g.itens, g.n) : null)]; }) },
    ];
    resumo['venda-hora'] = vph == null ? null : V('brl', vph, { sufixo: 'por hora' });
  }

  // 4 Treinamento: ações marcadas ÷ atendimentos
  if (escola && escola.length && atendimentos.length) {
    const atPor = new Map(); for (const a of atendimentos) if (a.vendedor) atPor.set(a.vendedor, (atPor.get(a.vendedor) || 0) + (a.quantidade || 0));
    const linhas = escola.map((e) => ({ k: e.sellerId, acoes: e.acoes, at: atPor.get(e.sellerId) || null }));
    const somaA = linhas.filter((l) => l.at).reduce((s, l) => s + l.acoes, 0); const somaAt = linhas.filter((l) => l.at).reduce((s, l) => s + l.at, 0);
    const geral = somaAt ? pctAcoes(somaA, somaAt) : null;
    out.treinamento = [
      { t: 'kv', linhas: [{ rot: 'Ações marcadas ÷ atendimentos (loja)', v: V('pct', geral) }] },
      { t: 'tabela', cols: [{ rot: 'Vendedor' }, { rot: 'Ações marcadas', n: true }, { rot: 'Atendimentos', n: true }, { rot: 'Aplicação', n: true }],
        linhas: linhas.map((l) => [V('texto', nomeDe(l.k)), V('int', l.acoes), V('int', l.at), V('pct', pctAcoes(l.acoes, l.at))]) },
      { t: 'texto', v: REGRA_ESCOLA },
    ];
    resumo.treinamento = geral == null ? null : V('pct', geral);
  } else if ((escola && escola.length) || atendimentos.length) out.treinamento = [{ t: 'falta', motivo: atendimentos.length ? 'sem ação da Escola marcada no período' : 'sem atendimento lançado no Caminho do cliente' }, { t: 'texto', v: REGRA_ESCOLA }];

  // 5 Rotatividade
  const funcs = registros.GestaoFuncionario || [];
  if (funcs.length) {
    const desde = dados.somaAnos(ctx.hoje, -1);
    const desl = funcs.filter((f) => f.saida && f.saida > desde && f.saida <= ctx.hoje).length;
    const media = mediaAtivos(funcs, ctx.hoje);
    const rot = rotatividade(desl, media);
    const venda = funcs.filter((f) => f.equipeVenda && f.entrada <= ctx.hoje && (!f.saida || f.saida > ctx.hoje));
    const tempo = venda.length ? venda.reduce((s, f) => s + dados.mesesEntre(f.entrada, ctx.hoje), 0) / venda.length : null;
    out.rotatividade = [{ t: 'kv', linhas: [
      { rot: 'Rotatividade nos últimos 12 meses', v: V('pct', rot) },
      { rot: 'Desligamentos nos últimos 12 meses', v: V('int', desl) },
      { rot: 'Média de funcionários no período', v: V('num1', media) },
      { rot: 'Tempo de casa médio da equipe de venda', v: V('num1', tempo, { sufixo: 'meses' }) },
    ] }];
    resumo.rotatividade = rot == null ? null : V('pct', rot);
  }

  // 6 Peso da folha (mês lançado mais recente com os três valores)
  const folhas = (registros.GestaoFolhaMensal || []).filter((f) => custoPessoal(f) != null).sort((a, b) => (a.mes < b.mes ? 1 : -1));
  if (folhas.length) {
    const linhas = folhas.slice(0, 12).map((f) => { const c = custoPessoal(f); const v = vendasMes[f.mes]; return { f, c, v, p: pesoFolha(c, v) }; });
    out.folha = [{ t: 'tabela', cols: [{ rot: 'Mês' }, { rot: 'Custo de pessoal', n: true }, { rot: 'Venda', n: true }, { rot: 'Peso da folha', n: true }],
      linhas: linhas.map((l) => [V('texto', l.f.mes.slice(5, 7) + '/' + l.f.mes.slice(0, 4)), V('brl', l.c), V('brl', l.v), V('pct', l.p)]) }];
    const ult = linhas.find((l) => l.p != null);
    resumo.folha = ult ? V('pct', ult.p, { prefixo: ult.f.mes.slice(5, 7) + '/' + ult.f.mes.slice(0, 4) }) : null;
  }
  return { itens: out, resumo };
}

async function carregar(db, lojaId, ctx, registros) {
  const sellers = (ctx.vendedores || []).map((v) => v.id);
  const meses = [...new Set((registros.GestaoFolhaMensal || []).map((f) => f.mes))].slice(0, 12);
  const [contagens, vendasDetalhe, itensPeriodo, atendimentos, ponto, escola, vm] = await Promise.all([
    dados.contagens(db, lojaId),
    dados.vendasDetalhe(db, lojaId, ctx.de, ctx.ate),
    dados.itensVendidos(db, lojaId, ctx.de, ctx.ate),
    tabelas.listar(db, ATENDIMENTO, lojaId).then((l) => l.filter((a) => a.data >= ctx.de && a.data <= ctx.ate)).catch(() => []),
    db.$queryRawUnsafe(
      `SELECT "userId", "type", "timestamp" ts, ${dados.DIA('"timestamp"')}::text dia FROM "ClockIn"
        WHERE "storeId" = $1 AND "type" IN ('entry','exit') AND ${dados.DIA('"timestamp"')} BETWEEN $2::date AND $3::date ORDER BY "timestamp"`, lojaId, ctx.de, ctx.ate)
      .then((rows) => rows.map((p) => ({ userId: p.userId, type: p.type, ts: new Date(p.ts).getTime(), dia: String(p.dia).slice(0, 10) }))).catch(() => []),
    sellers.length ? db.$queryRawUnsafe(
      `SELECT r."sellerId", SUM(g."value")::int acoes FROM "EscolaRegistro" g JOIN "EscolaRodada" r ON r.id = g."rodadaId"
        WHERE r."sellerId" = ANY($1::text[]) AND g."day" BETWEEN $2::date AND $3::date GROUP BY r."sellerId"`, sellers, ctx.de, ctx.ate)
      .then((rows) => rows.map((x) => ({ sellerId: x.sellerId, acoes: Number(x.acoes) || 0 }))).catch(() => null) : Promise.resolve(null),
    Promise.all(meses.map(async (m) => {
      const ini = m + '-01'; const d = new Date(ini + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0);
      const v = await dados.vendas(db, lojaId, ini, d.toISOString().slice(0, 10)).catch(() => ({ valor: null }));
      return [m, v.valor];
    })),
  ]);
  return { contagens, vendasDetalhe, itensPeriodo, atendimentos, ponto, escola, vendasMes: Object.fromEntries(vm), vendedores: ctx.vendedores || [] };
}

module.exports = {
  slug: 'equipe', titulo: 'Equipe',
  definicao: 'Gente certa, na hora certa, treinada, ficando na empresa.',
  itens, tabelas: tabelasM11, carregar, calcular,
  contas: { vendaPorHora, coberturaPico, rotatividade, pctAcoes, pesoFolha, mediaAtivos, minutos, horasEscala, horasPonto },
};
