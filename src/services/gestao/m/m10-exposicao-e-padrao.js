// Mecanismo 10 — Exposição e padrão (seção 16).
'use strict';

const { has, pct, variacao, V } = require('../base/num');
const dados = require('../base/dados');

const TYPESET = 'https://typeset.io/pdf/does-in-store-marketing-work-effects-of-the-number-and-11a5at623r.pdf';
const AREAS = [['vitrine', 'Vitrine'], ['torre', 'Torre'], ['paredes', 'Paredes'], ['mesa_entrada', 'Mesa da entrada'], ['caixa', 'Caixa'], ['outra', 'Outra']];
const AREAS_PADRAO = ['vitrine', 'torre', 'paredes', 'mesa_entrada', 'caixa'];
const LIMITE_PADRAO = 24; // horas — padrão da Gestão, não número de estudo

const itens = [
  {
    id: 'frentes', nome: 'Frentes e altura',
    oQueE: 'quantas vezes o produto aparece e em que altura ele está.',
    estudo: [
      { frase: 'O número de frentes de um produto muda a avaliação do consumidor, e todo esse efeito passa pela atenção visual.', fonte: TYPESET },
      { frase: 'As posições altas e do meio chamam mais atenção que as baixas.', fonte: TYPESET },
      { frase: 'A atenção visual na loja dobrou, em média, a chance de o produto ser considerado.', fonte: 'https://repository.upenn.edu/server/api/core/bitstreams/c6157063-0c25-4d1a-8b9f-dbf7f3f29f33/content' },
    ],
    dadoDaLoja: 'Foto-padrão de cada área (vitrine, torre, paredes, mesa da entrada, caixa), com os modelos e a posição de cada um.',
  },
  {
    id: 'entrada', nome: 'Entrada da loja',
    oQueE: 'os primeiros metros depois da porta.',
    estudo: [
      { frase: 'Os primeiros 3 a 5 metros depois da porta são uma zona de transição em que o consumidor quase não vê exposição.', fonte: 'https://bumbeelabs.com/insights/decompression-zone-store-entrance/' },
      { frase: 'A maioria segue para a direita, e o ponto mais valioso fica logo depois dessa zona.', fonte: 'https://foxbusiness.com/features/what-main-street-shops-can-learn-from-retail-giants' },
    ],
    dadoDaLoja: 'Planta simples da loja com a zona de entrada e o que está exposto logo depois dela (foto e descrição). Vale o registro mais recente.',
  },
  {
    id: 'execucao', nome: 'Execução do padrão',
    oQueE: 'a loja está igual à foto-padrão.',
    estudo: [
      { frase: 'Num estudo com sensores, 29% dos expositores promocionais nunca chegaram ao salão.', fonte: 'https://yoobic.com/blog/store-execution-compliance/' },
      { frase: 'Os que chegaram ficaram montados só 62% do período, cortando de 3,1% a 6,9% da venda promocional.', fonte: 'https://yoobic.com/?p=29303' },
    ],
    dadoDaLoja: 'Checklist diário na abertura: cada área conforme ou não conforme, com foto quando não conforme. Cada apontamento tem data e hora de abertura e de correção. O limite de correção começa em 24 horas e é editável (padrão da Gestão, não número de estudo).',
  },
  {
    id: 'auditoria', nome: 'Auditoria',
    oQueE: 'a conferência formal do padrão, uma vez por mês.',
    estudo: [
      { frase: 'Exposição conforme = posições corretas ÷ posições planejadas.', fonte: 'https://umbrex.com/resources/industry-analyses/how-to-analyze-a-retail-company/planogram-compliance-and-store-layout-efficiency-including-endcap-performance/' },
      { frase: 'Segundo a T-ROC, empresa de auditoria, lojas que começam entre 65% e 75% de conformidade chegam a mais de 90% em 6 a 12 meses de auditoria trimestral.', fonte: 'https://trocglobal.com/retail-compliance-audit/' },
    ],
    dadoDaLoja: 'Auditoria mensal com nota por item: exposição, etiqueta e preço, grade, limpeza, atendimento.',
  },
  {
    id: 'vitrine', nome: 'Vitrine',
    oQueE: 'a vitrine e a troca dela.',
    estudo: [{ frase: 'Quando a captura muda, a causa quase sempre está fora da loja: fachada, sinalização, vitrine.', fonte: 'https://auravision.ai/knowledge/analytics/footfall/capture-rate' }],
    dadoDaLoja: 'Cada troca de vitrine: data, tema, foto. A captura vem da contagem da Avaliação de ponto.',
  },
];

const tabelasM10 = [
  {
    nome: 'GestaoAreaPadrao', titulo: 'Foto-padrão da área', item: 'frentes', ordem: '"area", "createdAt" DESC',
    campos: [
      { k: 'area', t: 'enum', rot: 'Área', obrig: true, ops: AREAS },
      { k: 'nome', t: 'text', rot: 'Nome da área (se "outra")' },
      { k: 'foto', t: 'foto', rot: 'Foto-padrão' },
      { k: 'modelos', t: 'longtext', rot: 'Modelos e posição de cada um' },
    ],
  },
  {
    nome: 'GestaoEntradaLoja', titulo: 'Entrada da loja', item: 'entrada', ordem: '"createdAt" DESC',
    campos: [
      { k: 'planta', t: 'foto', rot: 'Planta simples (foto ou desenho)' },
      { k: 'foto', t: 'foto', rot: 'Foto do que está logo depois da entrada' },
      { k: 'descricao', t: 'longtext', rot: 'Zona de entrada e o que está exposto logo depois dela' },
    ],
  },
  {
    nome: 'GestaoChecklist', titulo: 'Checklist de abertura', item: 'execucao', ordem: '"data" DESC, "area"',
    campos: [
      { k: 'data', t: 'date', rot: 'Data', obrig: true },
      { k: 'area', t: 'enum', rot: 'Área', obrig: true, ops: AREAS },
      { k: 'conforme', t: 'bool', rot: 'Conforme', obrig: true },
      { k: 'foto', t: 'foto', rot: 'Foto (quando não conforme)' },
    ],
  },
  {
    nome: 'GestaoApontamento', titulo: 'Apontamento', item: 'execucao', ordem: '"abertoEm" DESC',
    campos: [
      { k: 'area', t: 'enum', rot: 'Área', ops: AREAS },
      { k: 'descricao', t: 'text', rot: 'O que está fora do padrão' },
      { k: 'abertoEm', t: 'datetime', rot: 'Aberto em', obrig: true },
      { k: 'corrigidoEm', t: 'datetime', rot: 'Corrigido em' },
      { k: 'foto', t: 'foto', rot: 'Foto' },
    ],
    validar: (r) => (r.corrigidoEm && r.corrigidoEm < r.abertoEm ? 'A correção não pode ser antes da abertura.' : null),
  },
  {
    nome: 'GestaoConfigPadrao', titulo: 'Limite de correção', item: 'execucao', unico: ['chave'],
    ajuda: 'Vazio usa 24 horas.',
    campos: [
      { k: 'chave', t: 'enum', rot: 'Conjunto', obrig: true, ops: [['padrao', 'Padrão da loja']], padrao: 'padrao' },
      { k: 'limiteHoras', t: 'int', rot: 'Limite de correção (horas)', min: 1, max: 720 },
    ],
  },
  {
    nome: 'GestaoAuditoria', titulo: 'Auditoria mensal', item: 'auditoria', unico: ['mes'], ordem: '"mes" DESC',
    campos: [
      { k: 'mes', t: 'month', rot: 'Mês', obrig: true },
      { k: 'exposicao', t: 'int', rot: 'Exposição (0 a 100)', min: 0, max: 100 },
      { k: 'etiquetaPreco', t: 'int', rot: 'Etiqueta e preço (0 a 100)', min: 0, max: 100 },
      { k: 'grade', t: 'int', rot: 'Grade (0 a 100)', min: 0, max: 100 },
      { k: 'limpeza', t: 'int', rot: 'Limpeza (0 a 100)', min: 0, max: 100 },
      { k: 'atendimento', t: 'int', rot: 'Atendimento (0 a 100)', min: 0, max: 100 },
    ],
  },
  {
    nome: 'GestaoVitrine', titulo: 'Troca de vitrine', item: 'vitrine', ordem: '"data" DESC',
    campos: [
      { k: 'data', t: 'date', rot: 'Data da troca', obrig: true },
      { k: 'tema', t: 'text', rot: 'Tema' },
      { k: 'foto', t: 'foto', rot: 'Foto' },
    ],
  },
];

// ---------------------------------------------------------------- contas puras
const notaDoDia = (conformes, checados) => pct(conformes, checados);
// horas entre dois "AAAA-MM-DDTHH:MM" (hora local; a diferença não depende do fuso)
function horasEntre(a, b) {
  if (!a || !b) return null;
  const t = (s) => Date.parse(String(s).replace(' ', 'T').slice(0, 16) + ':00Z');
  const x = t(a); const y = t(b);
  return Number.isNaN(x) || Number.isNaN(y) ? null : (y - x) / 3600000;
}
// captura (%) das contagens entre de e ate, só as que têm passantes e entradas
function capturaJanela(contagens, de, ate) {
  const c = contagens.filter((x) => x.data >= de && x.data <= ate && has(x.passantes) && has(x.entradas) && x.passantes > 0);
  if (!c.length) return null;
  return pct(c.reduce((s, x) => s + x.entradas, 0), c.reduce((s, x) => s + x.passantes, 0));
}
const efeitoVitrine = (antes, depois) => variacao(depois, antes);
function notaAuditoria(a) {
  const v = [a.exposicao, a.etiquetaPreco, a.grade, a.limpeza, a.atendimento];
  return v.every(has) ? v.reduce((s, x) => s + x, 0) / v.length : null;
}

const rotArea = (k) => (AREAS.find((a) => a[0] === k) || [k, k])[1];

function calcular(raw, ctx) {
  const { registros = {}, contagens = [] } = raw;
  const out = {}; const resumo = {};

  // 1 Frentes e altura: áreas com foto-padrão ÷ áreas da loja (as 5 padrão + as "outra" cadastradas)
  const areas = registros.GestaoAreaPadrao || [];
  if (areas.length) {
    const outras = areas.filter((a) => a.area === 'outra');
    const total = AREAS_PADRAO.length + outras.length;
    const comFoto = AREAS_PADRAO.filter((k) => areas.some((a) => a.area === k && a.foto)).length + outras.filter((a) => a.foto).length;
    const v = pct(comFoto, total);
    out.frentes = [{ t: 'kv', linhas: [{ rot: 'Áreas com foto-padrão', v: V('pct', v), nota: comFoto + ' de ' + total + ' áreas' }] },
      { t: 'tabela', cols: [{ rot: 'Área' }, { rot: 'Foto-padrão' }], linhas: AREAS_PADRAO.map((k) => [V('texto', rotArea(k)), V('texto', areas.some((a) => a.area === k && a.foto) ? 'sim' : 'falta')]) }];
    resumo.frentes = V('pct', v);
  }

  // 2 Entrada da loja
  const ent = (registros.GestaoEntradaLoja || [])[0];
  if (ent) {
    out.entrada = [{ t: 'kv', linhas: [
      { rot: 'Registro', v: V('data', ent.registradoEm ? ent.registradoEm.slice(0, 10) : null) },
      { rot: 'Descrição', v: V('texto', ent.descricao) },
      { rot: 'Planta', v: V('texto', ent.planta ? 'enviada' : null) },
      { rot: 'Foto', v: V('texto', ent.foto ? 'enviada' : null) },
    ] }];
    resumo.entrada = V('texto', 'registrada em ' + (ent.registradoEm ? ent.registradoEm.slice(8, 10) + '/' + ent.registradoEm.slice(5, 7) + '/' + ent.registradoEm.slice(0, 4) : '—'));
  }

  // 3 Execução do padrão
  const cfg = (registros.GestaoConfigPadrao || [])[0];
  const limite = cfg && has(cfg.limiteHoras) ? cfg.limiteHoras : LIMITE_PADRAO;
  const check = registros.GestaoChecklist || [];
  const apont = registros.GestaoApontamento || [];
  if (check.length || apont.length) {
    const linhas = [];
    let nota = null;
    if (check.length) {
      const ultimo = check.map((c) => c.data).sort().pop();
      const doDia = check.filter((c) => c.data === ultimo);
      nota = notaDoDia(doDia.filter((c) => c.conforme).length, doDia.length);
      linhas.push({ rot: 'Nota do dia ' + ultimo.slice(8, 10) + '/' + ultimo.slice(5, 7) + '/' + ultimo.slice(0, 4), v: V('pct', nota), nota: doDia.filter((c) => c.conforme).length + ' de ' + doDia.length + ' itens conformes' });
    }
    linhas.push({ rot: 'Limite de correção', v: V('horas', limite) });
    const blocos = [{ t: 'kv', linhas }];
    if (apont.length) {
      blocos.push({ t: 'tabela', titulo: 'Apontamentos', cols: [{ rot: 'Área' }, { rot: 'Aberto em' }, { rot: 'Corrigido em' }, { rot: 'Prazo de correção', n: true }],
        linhas: apont.map((a) => {
          const h = horasEntre(a.abertoEm, a.corrigidoEm);
          return [V('texto', a.area ? rotArea(a.area) : a.descricao), V('data', a.abertoEm), V('texto', a.corrigidoEm ? null : 'em aberto'),
            V('horas', h, h != null && h > limite ? { sufixo: '(acima do limite de ' + limite + ' horas)' } : undefined)];
        }).map((l, i) => { if (apont[i].corrigidoEm) l[2] = V('data', apont[i].corrigidoEm); return l; }) });
    }
    out.execucao = blocos;
    resumo.execucao = nota == null ? null : V('pct', nota, { prefixo: 'nota do dia' });
  }

  // 4 Auditoria
  const aud = registros.GestaoAuditoria || [];
  if (aud.length) {
    const hist = aud.slice().sort((a, b) => (a.mes < b.mes ? 1 : -1));
    out.auditoria = [{ t: 'tabela', cols: [{ rot: 'Mês' }, { rot: 'Exposição', n: true }, { rot: 'Etiqueta e preço', n: true }, { rot: 'Grade', n: true }, { rot: 'Limpeza', n: true }, { rot: 'Atendimento', n: true }, { rot: 'Nota', n: true }],
      linhas: hist.map((a) => [V('texto', a.mes.slice(5, 7) + '/' + a.mes.slice(0, 4)), V('int', a.exposicao), V('int', a.etiquetaPreco), V('int', a.grade), V('int', a.limpeza), V('int', a.atendimento), V('num1', notaAuditoria(a))]) }];
    const n = notaAuditoria(hist[0]);
    resumo.auditoria = n == null ? null : V('num1', n, { prefixo: 'nota de ' + hist[0].mes.slice(5, 7) + '/' + hist[0].mes.slice(0, 4) });
  }

  // 5 Vitrine: captura 2 semanas depois ÷ 2 semanas antes − 1
  const vit = registros.GestaoVitrine || [];
  if (vit.length) {
    const linhas = vit.map((v) => {
      const antes = capturaJanela(contagens, dados.somaDias(v.data, -14), dados.somaDias(v.data, -1));
      const depois = capturaJanela(contagens, v.data, dados.somaDias(v.data, 13));
      return { v, antes, depois, ef: efeitoVitrine(antes, depois) };
    });
    out.vitrine = [{ t: 'tabela', cols: [{ rot: 'Troca' }, { rot: 'Tema' }, { rot: 'Captura antes', n: true }, { rot: 'Captura depois', n: true }, { rot: 'Efeito', n: true }],
      linhas: linhas.map((x) => [V('data', x.v.data), V('texto', x.v.tema), V('pct', x.antes), V('pct', x.depois), V('pct', x.ef, { sinal: true })]) }];
    const ult = linhas[0];
    resumo.vitrine = ult.ef == null ? null : V('pct', ult.ef, { sinal: true, prefixo: 'efeito da última troca' });
  }
  return { itens: out, resumo };
}

async function carregar(db, lojaId) {
  return { contagens: await dados.contagens(db, lojaId) };
}

module.exports = {
  slug: 'exposicao-e-padrao', titulo: 'Exposição e padrão',
  definicao: 'A loja igual ao padrão todos os dias, com o que vende na frente do consumidor.',
  itens, tabelas: tabelasM10, carregar, calcular,
  contas: { notaDoDia, horasEntre, capturaJanela, efeitoVitrine, notaAuditoria, LIMITE_PADRAO },
};
