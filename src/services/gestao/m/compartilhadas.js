// Gestão (seção 16) — tabelas que um mecanismo registra e outro lê.
// O dono da tabela (mecanismo e item) põe a descrição na lista "tabelas" dele;
// quem só lê usa a mesma descrição com tabelas.listar(db, spec, lojaId). Assim o nome
// e os campos são um só em todo lugar.
'use strict';

// Mecanismo 2, item "experimentar": lido pelo 6 (experimentação) e pelo 11 (treinamento)
const ATENDIMENTO = 'GestaoAtendimento';

// Mecanismo 5, item "transferencia": lido pelo 12 (remanejamento)
const TRANSFERENCIA = {
  nome: 'GestaoTransferencia', titulo: 'Transferência fora do sistema', item: 'transferencia', ordem: '"data" DESC, "createdAt" DESC',
  ajuda: 'As transferências feitas pelo PDV já entram sozinhas. Aqui vai só a que não passou pelo sistema.',
  campos: [
    { k: 'data', t: 'date', rot: 'Data', obrig: true },
    { k: 'produto', t: 'text', rot: 'Modelo', obrig: true },
    { k: 'numero', t: 'text', rot: 'Número' },
    { k: 'lojaOrigem', t: 'text', rot: 'Loja de origem' },
    { k: 'lojaDestino', t: 'text', rot: 'Loja de destino' },
    { k: 'semanaVida', t: 'int', rot: 'Semana de vida do modelo', min: 0, max: 520 },
    { k: 'virouVenda', t: 'bool', rot: 'Virou venda' },
    // seção 18, item 6.5: teste antes de cortar
    { k: 'testeEixo', t: 'bool', rot: 'Teste do eixo (antes de cortar)' },
    { k: 'eixoTeste', t: 'enum', rot: 'Eixo do teste', ops: [['COMECAR', 'Começar'], ['PRATICAR', 'Praticar'], ['PERFORMAR', 'Performar'], ['VIVER', 'Viver']] },
    { k: 'testeInicio', t: 'date', rot: 'Início do teste' },
    { k: 'testeFim', t: 'date', rot: 'Fim do teste (vazio = 4 semanas)' },
  ],
  validar: (r) => {
    if (r.testeEixo === true && (!r.eixoTeste || !r.testeInicio)) return 'Teste do eixo: informe o eixo e o início do teste.';
    if (r.testeInicio && r.testeFim && r.testeFim < r.testeInicio) return 'O fim do teste não pode ser antes do início.';
    return null;
  },
};

// Mecanismo 7, item "categorias": lido pelo 8 e pelo 13
const CATEGORIA = {
  nome: 'GestaoCategoria', titulo: 'Categoria', item: 'categorias', unico: ['nome'], ordem: '"nome"',
  ajuda: 'Valores = como a categoria aparece no cadastro do produto (categoria, subcategoria ou modalidade), separados por vírgula.',
  campos: [
    { k: 'nome', t: 'text', rot: 'Categoria', obrig: true },
    { k: 'valores', t: 'list', rot: 'Valores do cadastro do produto' },
  ],
};

// Mecanismo 7, item "margem": lançamento mensal por categoria ou por marca; lido pelo 14 (marca)
const CATEGORIA_MENSAL = {
  nome: 'GestaoCategoriaMensal', titulo: 'Lançamento mensal (categoria ou marca)', item: 'margem', unico: ['tipo', 'nome', 'mes'], ordem: '"mes" DESC, "nome"',
  ajuda: 'Use quando o TenisCash não tiver o dado: venda e custo vêm das vendas; o estoque médio a custo é lançado aqui.',
  campos: [
    { k: 'tipo', t: 'enum', rot: 'Tipo', obrig: true, ops: [['categoria', 'Categoria'], ['marca', 'Marca']] },
    { k: 'nome', t: 'text', rot: 'Categoria ou marca', obrig: true },
    { k: 'mes', t: 'month', rot: 'Mês', obrig: true },
    { k: 'venda', t: 'brl', rot: 'Venda (correção manual)', min: 0 },
    { k: 'custo', t: 'brl', rot: 'Custo da venda (correção manual)', min: 0 },
    { k: 'estoqueMedioCusto', t: 'brl', rot: 'Estoque médio a custo', min: 0 },
  ],
};

// Mecanismo 9, item "lucro-par": parâmetros fiscais da seção 13, editáveis, valem para a rede
const PARAMETRO_FISCAL = {
  nome: 'GestaoParametroFiscal', titulo: 'Parâmetros fiscais', item: 'lucro-par', unico: ['chave'], rede: true,
  ajuda: 'Vazio usa o padrão da seção 13: ICMS 20% sobre o preço, crédito de 4% sobre o custo, PIS/COFINS 9,25% sobre (preço − custo), cartão 5% sobre o preço.',
  campos: [
    { k: 'chave', t: 'enum', rot: 'Conjunto', obrig: true, ops: [['padrao', 'Padrão da rede']], padrao: 'padrao' },
    { k: 'icmsVenda', t: 'pct', rot: 'ICMS sobre o preço (%)', min: 0, max: 100 },
    { k: 'creditoIcms', t: 'pct', rot: 'Crédito de ICMS sobre o custo (%)', min: 0, max: 100 },
    { k: 'pisCofins', t: 'pct', rot: 'PIS/COFINS sobre (preço − custo) (%)', min: 0, max: 100 },
    { k: 'cartao', t: 'pct', rot: 'Cartão sobre o preço (%)', min: 0, max: 100 },
  ],
};
const PARAMETROS_PADRAO = { icmsVenda: 20, creditoIcms: 4, pisCofins: 9.25, cartao: 5 };
function parametrosFiscais(registros) {
  const r = (registros || [])[0] || {};
  const out = {};
  for (const k of Object.keys(PARAMETROS_PADRAO)) out[k] = r[k] == null ? PARAMETROS_PADRAO[k] : Number(r[k]);
  return out;
}
// lucro por par (seção 13): preço − custo − (ICMS × preço − crédito × custo) − PIS/COFINS × (preço − custo) − cartão × preço
function lucroPorPar(preco, custo, p = PARAMETROS_PADRAO) {
  if (preco == null || custo == null) return null;
  const P = Number(preco); const C = Number(custo);
  return P - C - (p.icmsVenda / 100 * P - p.creditoIcms / 100 * C) - p.pisCofins / 100 * (P - C) - p.cartao / 100 * P;
}

// Mecanismo 11, item "rotatividade": lido pelo 16 só pela folha
const FUNCIONARIO = {
  nome: 'GestaoFuncionario', titulo: 'Funcionário', item: 'rotatividade', ordem: '"entrada" DESC',
  campos: [
    { k: 'nome', t: 'text', rot: 'Nome', obrig: true },
    { k: 'vendedor', t: 'vendedor', rot: 'Login de vendedor' },
    { k: 'equipeVenda', t: 'bool', rot: 'Equipe de venda', obrig: true },
    { k: 'entrada', t: 'date', rot: 'Data de entrada', obrig: true },
    { k: 'saida', t: 'date', rot: 'Data de saída' },
    { k: 'motivoSaida', t: 'text', rot: 'Motivo da saída' },
  ],
  validar: (r) => (r.saida && r.saida < r.entrada ? 'A saída não pode ser antes da entrada.' : null),
};

// Mecanismo 11, item "folha": lido pelo 16 (linha Pessoal da DRE)
const FOLHA_MENSAL = {
  nome: 'GestaoFolhaMensal', titulo: 'Custo mensal de pessoal', item: 'folha', unico: ['mes'], ordem: '"mes" DESC',
  campos: [
    { k: 'mes', t: 'month', rot: 'Mês', obrig: true },
    { k: 'salarios', t: 'brl', rot: 'Salários', min: 0 },
    { k: 'encargos', t: 'brl', rot: 'Encargos', min: 0 },
    { k: 'beneficios', t: 'brl', rot: 'Benefícios', min: 0 },
  ],
};
// custo de pessoal do mês: os três lançados; faltou um, falta dado
function custoPessoal(r) { return r && r.salarios != null && r.encargos != null && r.beneficios != null ? r.salarios + r.encargos + r.beneficios : null; }

// Mecanismo 12, item "giro": estoque a custo e idade do estoque no fim de cada mês; lido pelo 14 (ciclo de caixa)
const ESTOQUE_MENSAL = {
  nome: 'GestaoEstoqueMensal', titulo: 'Estoque no fim do mês', item: 'giro', unico: ['mes'], ordem: '"mes" DESC',
  campos: [
    { k: 'mes', t: 'month', rot: 'Mês', obrig: true },
    { k: 'estoqueCusto', t: 'brl', rot: 'Estoque a custo no fim do mês', min: 0 },
    { k: 'paresAte10', t: 'int', rot: 'Pares com até 10 semanas', min: 0 },
    { k: 'pares11a26', t: 'int', rot: 'Pares de 11 a 26 semanas', min: 0 },
    { k: 'paresMais26', t: 'int', rot: 'Pares com mais de 26 semanas', min: 0 },
  ],
};
// estoque médio a custo dos meses lançados nos 12 meses até "mesAte" (AAAA-MM); nenhum lançado = falta dado
function estoqueMedioCusto(registros, mesAte) {
  const [a, m] = mesAte.split('-').map(Number);
  const ini = new Date(Date.UTC(a, m - 12, 1)).toISOString().slice(0, 7);
  const v = (registros || []).filter((r) => r.mes >= ini && r.mes <= mesAte && r.estoqueCusto != null).map((r) => r.estoqueCusto);
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
}

// Mecanismo 13, item "entrega": pedidos; lido pelo 14 (no prazo e completo, prazo de pagamento) e pelo 15 (recebimento)
const PEDIDO = {
  nome: 'GestaoPedido', titulo: 'Pedido', item: 'entrega', ordem: '"dataPrevista" DESC',
  campos: [
    { k: 'fornecedor', t: 'text', rot: 'Fornecedor', obrig: true },
    { k: 'marca', t: 'text', rot: 'Marca' },
    { k: 'categoria', t: 'text', rot: 'Categoria' },
    { k: 'numeroPedido', t: 'text', rot: 'Nº do pedido' },
    { k: 'dataPedido', t: 'date', rot: 'Data do pedido' },
    { k: 'valorVenda', t: 'brl', rot: 'Valor a preço de venda', min: 0 },
    { k: 'valorCusto', t: 'brl', rot: 'Valor a custo', min: 0 },
    { k: 'paresPedidos', t: 'int', rot: 'Pares pedidos', min: 0 },
    { k: 'prazoPagamentoDias', t: 'int', rot: 'Prazo de pagamento (dias)', min: 0, max: 720 },
    { k: 'dataPrevista', t: 'date', rot: 'Data prevista', obrig: true },
    { k: 'dataChegada', t: 'date', rot: 'Data de chegada' },
    { k: 'paresRecebidos', t: 'int', rot: 'Pares recebidos', min: 0 },
    { k: 'paresNota', t: 'int', rot: 'Pares na nota fiscal', min: 0 },
    { k: 'paresConferidos', t: 'int', rot: 'Pares conferidos no recebimento', min: 0 },
  ],
};

// Mecanismo 15, item "troca": lido pelo 14 (defeito por marca)
const TROCA = {
  nome: 'GestaoTroca', titulo: 'Troca', item: 'troca', ordem: '"data" DESC',
  campos: [
    { k: 'data', t: 'date', rot: 'Data', obrig: true },
    { k: 'produtoDevolvido', t: 'text', rot: 'Produto devolvido', obrig: true },
    { k: 'marca', t: 'text', rot: 'Marca do devolvido' },
    { k: 'produtoEntregue', t: 'text', rot: 'Produto entregue' },
    { k: 'motivo', t: 'enum', rot: 'Motivo', ops: [['defeito', 'Defeito'], ['numero', 'Número'], ['gosto', 'Não gostou'], ['outro', 'Outro']] },
    { k: 'voltouEstoque', t: 'bool', rot: 'O devolvido voltou ao estoque', obrig: true },
    { k: 'valorCusto', t: 'brl', rot: 'Valor a custo do devolvido', min: 0 },
  ],
};

// Mecanismo 15, itens "conhecida" e "inventario": lidos pelo 16 (linha Perdas)
const CAUSAS_PERDA = [
  ['avaria', 'Avaria'], ['defeito_sem_reposicao', 'Defeito sem reposição'], ['danificado', 'Produto danificado'],
  ['furto_externo', 'Furto externo'], ['furto_interno', 'Furto interno'], ['falha_processo', 'Falha de processo'], ['outra', 'Outra'],
];
const PERDA = {
  nome: 'GestaoPerda', titulo: 'Perda conhecida', item: 'conhecida', ordem: '"data" DESC',
  campos: [
    { k: 'data', t: 'date', rot: 'Data', obrig: true },
    { k: 'produto', t: 'text', rot: 'Modelo' },
    { k: 'numero', t: 'text', rot: 'Número' },
    { k: 'quantidade', t: 'int', rot: 'Quantidade', min: 1 },
    { k: 'valorCusto', t: 'brl', rot: 'Valor a custo', obrig: true, min: 0 },
    { k: 'causa', t: 'enum', rot: 'Causa', obrig: true, ops: CAUSAS_PERDA },
  ],
};
const INVENTARIO = {
  nome: 'GestaoInventario', titulo: 'Inventário geral', item: 'inventario', ordem: '"data" DESC',
  campos: [
    { k: 'data', t: 'date', rot: 'Data', obrig: true },
    { k: 'estoqueSistemaCusto', t: 'brl', rot: 'Estoque do sistema a custo', min: 0 },
    { k: 'estoqueContadoCusto', t: 'brl', rot: 'Estoque contado a custo', min: 0 },
    { k: 'vendaPeriodo', t: 'brl', rot: 'Venda do período', min: 0 },
    { k: 'causa', t: 'enum', rot: 'Causa (se souber)', ops: CAUSAS_PERDA },
  ],
};

module.exports = {
  ATENDIMENTO, TRANSFERENCIA, CATEGORIA, CATEGORIA_MENSAL, PARAMETRO_FISCAL, PARAMETROS_PADRAO, parametrosFiscais, lucroPorPar,
  FUNCIONARIO, FOLHA_MENSAL, custoPessoal, ESTOQUE_MENSAL, estoqueMedioCusto, PEDIDO, TROCA, PERDA, INVENTARIO, CAUSAS_PERDA,
};
