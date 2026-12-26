// Mecanismo 3 — Comunidade e serviço (seção 16).
'use strict';

const { has, pct, div, V } = require('../base/num');
const dados = require('../base/dados');
const { semana } = require('../avaliacaoPontoCalc');

const RI = 'https://www.runninginsight.com/best-running-stores-of-2024';
const FITT = 'https://insider.fitt.co/press-release/the-running-event-announces-the-2026-best-running-stores-honorees/';
const NOTA = 'O estudo não traz um número de referência para esta conta. A medida é da própria loja.';

const itens = [
  {
    id: 'tamanho', nome: 'Tamanho da comunidade',
    oQueE: 'quantas pessoas praticam e quantas provas acontecem na região.',
    estudo: [
      { frase: 'O Brasil teve 5.241 provas oficiais de corrida em 2025, contra 2.827 em 2024, alta de 85%.', fonte: 'https://maquinadoesporte.com.br/running/corridas-de-rua-crescem-85-no-brasil-em-2025/' },
      { frase: '45% dos inscritos em provas em 2025 estavam na primeira prova.', fonte: 'https://timesbrasil.com.br/brasil/esportes-corridas-rua-crescimento/' },
    ],
    dadoDaLoja: 'Lista de provas e eventos da região (nome, data, local, modalidade, número de inscritos se divulgado, fonte).',
  },
  {
    id: 'encontros', nome: 'Encontros da loja',
    oQueE: 'corridas, treinos e encontros organizados pela loja.',
    estudo: [
      { frase: 'Lojas premiadas oferecem corridas semanais gratuitas.', fonte: RI },
      { frase: 'Uma loja premiada oferece programas de treino de 5 km e de meia maratona, e um programa de caminhar para correr.', fonte: 'https://www.outsideonline.com/health/running/culture-running/ridgefield-running-company-named-2022-best-running-store-in-america/?scope=anon' },
      { frase: 'O prêmio Best Running Stores avalia excelência operacional, experiência do cliente, ações na comunidade e apoio à equipe; as 100 melhores recebem duas visitas de cliente oculto.', fonte: FITT },
    ],
    dadoDaLoja: 'Cada encontro: data, tipo, local, custo e a lista de participantes (cadastro do TenisCash, pelo telefone).',
  },
  {
    id: 'servico', nome: 'Serviço técnico',
    oQueE: 'serviço que só a loja física dá, como avaliação do pé e da pisada.',
    estudo: [
      { frase: 'Lojas premiadas oferecem análise de pisada e triagem do pé.', fonte: RI },
      { frase: 'Uma rede de três lojas com análise de passada, oficinas gratuitas e corrida semanal manteve vendas crescendo desde 2013, contra a tendência do setor.', fonte: 'https://sbdc.umkc.edu/?p=5414' },
    ],
    dadoDaLoja: 'Cada serviço feito: data, tipo de serviço, vendedor, cliente (cadastro do TenisCash, pelo telefone).',
  },
  {
    id: 'parcerias', nome: 'Parcerias',
    oQueE: 'assessorias, grupos de corrida e academias que trazem gente para a loja.',
    estudo: [{ frase: 'Lojas premiadas são avaliadas também pelas ações na comunidade.', fonte: FITT }],
    dadoDaLoja: 'Programa de parceiros que já existe: a venda feita com o código do parceiro (campo "código de indicação" do PDV) fica ligada a ele.',
  },
  {
    id: 'participacao', nome: 'Participação e compra',
    oQueE: 'quantos participantes de encontros e serviços compram depois.',
    estudo: [{ nota: 'O estudo não traz um número de referência para esta conta. A medida é da própria loja.' }],
    dadoDaLoja: 'Cruza a lista de participantes (itens 2 e 3) com as compras do TenisCash na loja, pelo telefone do cadastro.',
  },
];

const tabelas = [
  {
    nome: 'GestaoEventoRegiao', titulo: 'Prova ou evento da região', item: 'tamanho', ordem: '"data" DESC',
    campos: [
      { k: 'nome', t: 'text', rot: 'Nome', obrig: true },
      { k: 'data', t: 'date', rot: 'Data', obrig: true },
      { k: 'local', t: 'text', rot: 'Local' },
      { k: 'modalidade', t: 'text', rot: 'Modalidade' },
      { k: 'inscritos', t: 'int', rot: 'Inscritos (se divulgado)', min: 0 },
      { k: 'fonte', t: 'text', rot: 'Fonte' },
    ],
  },
  {
    nome: 'GestaoEncontro', titulo: 'Encontro da loja', item: 'encontros', ordem: '"data" DESC',
    campos: [
      { k: 'data', t: 'date', rot: 'Data', obrig: true },
      { k: 'tipo', t: 'text', rot: 'Tipo (corrida, treino, oficina…)', obrig: true },
      { k: 'local', t: 'text', rot: 'Local' },
      { k: 'custo', t: 'brl', rot: 'Custo', min: 0 },
      { k: 'observacao', t: 'text', rot: 'Observação' },
    ],
  },
  {
    nome: 'GestaoEncontroParticipante', titulo: 'Participante de encontro', item: 'encontros', ordem: '"dataEncontro" DESC, "createdAt" DESC',
    ajuda: 'Ligue o participante ao encontro pela data do encontro (e o tipo, se houver dois no mesmo dia). O telefone é o do cadastro do TenisCash.',
    campos: [
      { k: 'dataEncontro', t: 'date', rot: 'Data do encontro', obrig: true },
      { k: 'tipoEncontro', t: 'text', rot: 'Tipo do encontro (se houver dois no dia)' },
      { k: 'nome', t: 'text', rot: 'Nome' },
      { k: 'telefone', t: 'text', rot: 'Telefone' },
    ],
    validar: (r) => (!r.nome && !r.telefone ? 'Informe o nome ou o telefone do participante.' : null),
  },
  {
    nome: 'GestaoServicoTecnico', titulo: 'Serviço técnico feito', item: 'servico', ordem: '"data" DESC',
    campos: [
      { k: 'data', t: 'date', rot: 'Data', obrig: true },
      { k: 'tipo', t: 'text', rot: 'Tipo de serviço', obrig: true },
      { k: 'vendedor', t: 'vendedor', rot: 'Vendedor' },
      { k: 'cliente', t: 'text', rot: 'Cliente' },
      { k: 'telefone', t: 'text', rot: 'Telefone do cliente' },
    ],
  },
];

// ---------------------------------------------------------------- contas puras
const conversaoEvento = (compraram, participantes) => (participantes ? pct(compraram, participantes) : null);
const custoPorParticipante = (custo, participantes) => (participantes ? div(custo, participantes) : null);
const participacaoParceiro = (vendasParceiro, vendasTotais) => pct(vendasParceiro, vendasTotais);
const fone = (s) => { const d = String(s || '').replace(/\D/g, ''); return d.length > 11 && d.startsWith('55') ? d.slice(2) : d; };

// participantes de um encontro: mesma data e, se o participante disser o tipo, o mesmo tipo
function participantesDo(enc, parts) {
  return parts.filter((p) => p.dataEncontro === enc.data && (!p.tipoEncontro || String(p.tipoEncontro).trim().toLowerCase() === String(enc.tipo || '').trim().toLowerCase()));
}
// comprou em até 30 dias depois da data
function comprouAte30(telefone, data, comprasPorFone) {
  const f = fone(telefone);
  if (!f) return false;
  const lim = dados.somaDias(data, 30);
  return (comprasPorFone[f] || []).some((d) => d >= data && d <= lim);
}

function calcular(raw, ctx) {
  const { registros = {}, vendasPeriodo = {}, parceiros = [], comprasPorFone = {} } = raw;
  const out = {}; const resumo = {};

  // 1 Tamanho — provas nos próximos 90 dias
  const ev = registros.GestaoEventoRegiao || [];
  if (ev.length) {
    const lim = dados.somaDias(ctx.hoje, 90);
    const prox = ev.filter((e) => e.data >= ctx.hoje && e.data <= lim).sort((a, b) => (a.data < b.data ? -1 : 1));
    out.tamanho = [{ t: 'kv', linhas: [{ rot: 'Provas e eventos nos próximos 90 dias', v: V('int', prox.length) }] }];
    if (prox.length) {
      out.tamanho.push({ t: 'tabela', cols: [{ rot: 'Data' }, { rot: 'Nome' }, { rot: 'Local' }, { rot: 'Modalidade' }, { rot: 'Inscritos', n: true }, { rot: 'Faltam', n: true }],
        linhas: prox.map((e) => [V('data', e.data), V('texto', e.nome), V('texto', e.local), V('texto', e.modalidade), V('int', e.inscritos), V('dias', dados.diasEntre(ctx.hoje, e.data))]) });
    }
    resumo.tamanho = V('int', prox.length, { sufixo: 'nos próximos 90 dias' });
  }

  // 2 Encontros — no mês e participantes por encontro
  const enc = registros.GestaoEncontro || [];
  const parts = registros.GestaoEncontroParticipante || [];
  if (enc.length) {
    const mes = ctx.ate.slice(0, 7);
    const doMes = enc.filter((e) => e.data.slice(0, 7) === mes);
    const linhas = doMes.map((e) => { const n = participantesDo(e, parts).length; return [V('data', e.data), V('texto', e.tipo), V('texto', e.local), V('int', n || null)]; });
    const comLista = doMes.map((e) => participantesDo(e, parts).length).filter((n) => n > 0);
    out.encontros = [{ t: 'kv', linhas: [
      { rot: 'Encontros no mês ' + mes.slice(5) + '/' + mes.slice(0, 4), v: V('int', doMes.length) },
      { rot: 'Participantes por encontro (média)', v: V('num1', comLista.length ? comLista.reduce((s, x) => s + x, 0) / comLista.length : null) },
    ] }];
    if (linhas.length) out.encontros.push({ t: 'tabela', cols: [{ rot: 'Data' }, { rot: 'Tipo' }, { rot: 'Local' }, { rot: 'Participantes', n: true }], linhas });
    resumo.encontros = V('int', doMes.length, { sufixo: 'encontros no mês' });
  }

  // 3 Serviço técnico — por semana
  const serv = registros.GestaoServicoTecnico || [];
  if (serv.length) {
    const semanas = []; let d = ctx.ate;
    for (let i = 0; i < 5; i += 1) { semanas.push(semana(d)); d = dados.somaDias(d, -7); }
    const cont = {};
    for (const s of serv) { const w = semana(s.data); cont[w] = (cont[w] || 0) + 1; }
    out.servico = [{ t: 'tabela', cols: [{ rot: 'Semana' }, { rot: 'Serviços', n: true }], linhas: semanas.map((s, i) => [V('texto', s + (i === 0 ? ' (semana atual)' : '')), V('int', cont[s] || 0)]) }];
    resumo.servico = V('int', cont[semanas[0]] || 0, { sufixo: 'serviços na semana' });
  }

  // 4 Parcerias — vendas com código de parceiro ÷ vendas totais
  const totalP = parceiros.reduce((s, p) => s + p.vendas, 0);
  if (totalP > 0 && has(vendasPeriodo.vendas)) {
    out.parcerias = [{ t: 'kv', linhas: [{ rot: 'Vendas com código de parceiro', v: V('pct', participacaoParceiro(totalP, vendasPeriodo.vendas)), nota: totalP + ' de ' + vendasPeriodo.vendas + ' vendas do período' }] },
      { t: 'tabela', cols: [{ rot: 'Parceiro' }, { rot: 'Código' }, { rot: 'Vendas', n: true }, { rot: 'Participação', n: true }],
        linhas: parceiros.map((p) => [V('texto', p.nome), V('texto', p.codigo), V('int', p.vendas), V('pct', participacaoParceiro(p.vendas, vendasPeriodo.vendas))]) }];
    resumo.parcerias = V('pct', participacaoParceiro(totalP, vendasPeriodo.vendas));
  }

  // 5 Participação e compra — encontros e serviços do período
  const encP = enc.filter((e) => e.data >= ctx.de && e.data <= ctx.ate);
  const linhas5 = []; let baseT = 0; let compT = 0;
  for (const e of encP) {
    const ps = participantesDo(e, parts);
    const comFone = ps.filter((p) => fone(p.telefone));
    const comp = comFone.filter((p) => comprouAte30(p.telefone, e.data, comprasPorFone)).length;
    baseT += comFone.length; compT += comp;
    linhas5.push([V('data', e.data), V('texto', e.tipo), V('int', ps.length || null), V('pct', comFone.length ? conversaoEvento(comp, comFone.length) : null), V('brl', custoPorParticipante(e.custo, ps.length))]);
  }
  const servP = serv.filter((s) => s.data >= ctx.de && s.data <= ctx.ate && fone(s.telefone));
  const compS = servP.filter((s) => comprouAte30(s.telefone, s.data, comprasPorFone)).length;
  const blocos5 = [];
  if (linhas5.length) {
    blocos5.push({ t: 'tabela', titulo: 'Encontros do período', cols: [{ rot: 'Data' }, { rot: 'Tipo' }, { rot: 'Participantes', n: true }, { rot: 'Compraram em 30 dias', n: true }, { rot: 'Custo por participante', n: true }], linhas: linhas5 });
  }
  if (servP.length) blocos5.push({ t: 'kv', linhas: [{ rot: 'Serviço técnico: compraram em até 30 dias', v: V('pct', conversaoEvento(compS, servP.length)), nota: compS + ' de ' + servP.length + ' atendidos com telefone' }] });
  if (blocos5.length) {
    blocos5.push({ t: 'texto', v: 'Só entra na conversão quem tem telefone do cadastro. Compare o custo por participante com o CAC máximo da loja na Premissa (/premissa).' });
    out.participacao = blocos5;
  }
  const geral = baseT ? conversaoEvento(compT, baseT) : null;
  resumo.participacao = geral == null ? null : V('pct', geral, { prefixo: 'conversão dos encontros' });

  return { itens: out, resumo };
}

async function carregar(db, lojaId, ctx, registros) {
  const telefones = new Set();
  for (const p of registros.GestaoEncontroParticipante || []) if (fone(p.telefone)) telefones.add(fone(p.telefone));
  for (const s of registros.GestaoServicoTecnico || []) if (fone(s.telefone)) telefones.add(fone(s.telefone));
  const [vendasPeriodo, parc, comp] = await Promise.all([
    dados.vendas(db, lojaId, ctx.de, ctx.ate),
    db.$queryRawUnsafe(
      `SELECT p."couponCode" codigo, u.name nome, COUNT(*)::int n FROM "Sale" s JOIN "Partner" p ON UPPER(p."couponCode") = UPPER(s."referralCode")
       LEFT JOIN "User" u ON u.id = p."userId"
       WHERE s."status" = 'completed' AND s."storeId" = $1 AND ${dados.DIA('s."createdAt"')} BETWEEN $2::date AND $3::date
       GROUP BY 1, 2 ORDER BY 3 DESC`, lojaId, ctx.de, ctx.ate).catch(() => []),
    telefones.size ? db.$queryRawUnsafe(
      `SELECT regexp_replace(u.phone, '\\D', '', 'g') fone, ${dados.DIA('s."createdAt"')} dia FROM "Sale" s JOIN "User" u ON u.id = s."customerUserId"
       WHERE s."status" = 'completed' AND s."storeId" = $1`, lojaId).catch(() => []) : [],
  ]);
  const comprasPorFone = {};
  for (const r of comp) {
    const f = fone(r.fone);
    if (!telefones.has(f)) continue;
    (comprasPorFone[f] = comprasPorFone[f] || []).push(dados.iso(r.dia));
  }
  return { vendasPeriodo, parceiros: parc.map((r) => ({ codigo: r.codigo, nome: r.nome || r.codigo, vendas: Number(r.n) })), comprasPorFone };
}

module.exports = {
  slug: 'comunidade-e-servico', titulo: 'Comunidade e serviço',
  definicao: 'A loja como ponto de encontro de quem pratica esporte na cidade.',
  itens, tabelas, carregar, calcular,
  contas: { conversaoEvento, custoPorParticipante, participacaoParceiro, participantesDo, comprouAte30, fone },
  NOTA,
};
