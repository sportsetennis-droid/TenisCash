// Avaliação de ponto (seção 15) — textos fixos, exatamente como vieram na especificação.
// Cada frase de "O que o estudo diz" leva a URL da fonte.
'use strict';

const F = {
  umnArea: 'https://extension.umn.edu/knowing-and-growing-retail-trade/where-do-your-communitys-customers-come',
  umnCresce: 'https://extension.umn.edu/community/community-development/economy-and-development/informing-retail-recovery-in-87-counties/where-do-your-communitys-customers-come-from',
  arcgis: 'https://desktop.arcgis.com/en/arcmap/latest/extensions/business-analyst/trade-areas.htm',
  vcount: 'https://v-count.com/storefront-analytics',
  linkedin: 'https://vn.linkedin.com/in/nhat-phan-b045b858',
  safegraph: 'https://www.safegraph.com/blog/retail-site-selection-checklist',
  dor: 'https://www.getdor.com/blog/2026/08/25/retail-capture-rate/',
  aura: 'https://auravision.ai/knowledge/analytics/footfall/capture-rate',
  iguatemi: 'https://iguatemi.com.br/institucional/sites/institucional/files/documentos/Hora%20de%20negociar%20_%20valor.pdf',
  cnt: 'https://contadores.cnt.br/projetos/47/noticias/empresariais/2022/08/01/custo-de-ocupacao-sobe-nos-shoppings-e-lojistas-vivem-dilema.html',
};

const ITENS = [
  {
    id: 'area',
    titulo: 'Área',
    oQueE: 'a região de onde vêm as pessoas que podem comprar na loja. Divide-se em três faixas:',
    lista: [
      ['Área primária', 'a faixa mais próxima da loja, de onde vem a maioria de quem compra.'],
      ['Área secundária', 'a faixa logo depois da primária, com gente que mora mais longe ou vem com menos frequência.'],
      ['Área terciária', 'a faixa mais distante, com quem vem raramente.'],
    ],
    estudo: [
      { frase: 'A área primária costuma reunir de 60% a 75% de quem compra, os que estão mais perto.', fonte: F.umnArea },
      { frase: 'O que faz a área crescer ou encolher: população (quanto mais gente, maior a área), concorrência (a partir de certo ponto, as pessoas vão a um centro concorrente) e mix de lojas (um conjunto forte de negócios puxa gente de mais longe).', fonte: F.umnCresce },
      { frase: 'Tempo de deslocamento pesa mais que distância: dois quilômetros podem levar 5 minutos por um caminho e 15 por outro.', fonte: F.arcgis },
    ],
  },
  {
    id: 'fluxo',
    titulo: 'Fluxo do local',
    oQueE: 'quantas pessoas passam na frente da loja.',
    estudo: [
      { frase: 'Medir quem passa na frente do ponto por algumas semanas representativas, não num dia só.', fonte: F.vcount },
    ],
  },
  {
    id: 'visibilidade',
    titulo: 'Visibilidade',
    oQueE: 'se quem passa consegue ver a loja. Passar na frente e ver a loja são coisas diferentes: dá para passar sem ver, e dá para ver de longe sem passar na frente.',
    estudo: [
      { frase: 'Na rua, contam a fachada, a placa, o ângulo de visão e o que atrapalha a vista. No shopping, conta onde fica a fachada em relação aos corredores principais, às entradas, às escadas rolantes e às áreas de mais movimento.', fonte: F.linkedin },
    ],
  },
  {
    id: 'vizinhos',
    titulo: 'Vizinhos',
    oQueE: 'quem vai nas lojas e serviços ao lado e pode passar na sua.',
    estudo: [
      { frase: 'Em vestuário, os critérios que mais pesam na escolha do ponto são os vizinhos de loja e a classe do shopping.', fonte: F.safegraph },
    ],
  },
  {
    id: 'captura',
    titulo: 'Captura',
    oQueE: 'de quem passa na frente, quantos entram na loja.',
    estudo: [
      { frase: 'Captura = entradas ÷ pessoas que passaram × 100. Exemplo do estudo: se 1.000 pessoas passam em uma hora e 80 entram, a captura é de 8%.', fonte: F.dor },
      { frase: 'Quando a captura muda, a causa quase sempre está fora da loja: fachada, sinalização, vitrine.', fonte: F.aura },
    ],
  },
  {
    id: 'ocupacao',
    titulo: 'Custo de ocupação',
    oQueE: 'quanto a loja paga para ocupar o ponto (aluguel + condomínio + fundo de promoção), comparado com a venda.',
    // a fórmula é a conta (definição, sem fonte própria); fica fora da lista "O que o estudo diz"
    formula: 'Custo de ocupação = (aluguel + condomínio + fundo de promoção) ÷ venda × 100.',
    estudo: [
      { frase: 'Franqueadores no Brasil trabalham com teto de 12% do faturamento.', fonte: F.iguatemi },
      { frase: 'Acima de 15% pode comprometer a saúde do negócio; antes da pandemia a média era de 15%, depois ficou perto de 22%.', fonte: F.cnt },
    ],
  },
  {
    id: 'conferencia',
    titulo: 'Conferência depois de abrir',
    oQueE: 'ver se o ponto entrega o que se esperava dele.',
    estudo: [
      { frase: 'O processo completo de escolha de ponto termina com uma conferência depois da abertura, e não só com dados e visita antes de assinar.', fonte: F.safegraph },
    ],
  },
  {
    id: 'eixoRaio',
    titulo: 'Eixo do raio',
    oQueE: 'qual eixo o raio da loja pede, pelo que existe em volta: quadras, assessorias de corrida, academias, ou bairro sem esporte.',
    estudo: [{ nota: 'O estudo não traz um número de referência para esta conta. A medida é da própria loja.' }],
    decisao: 'O raio diz o eixo. Os eixos também orientam a abertura de uma loja nova.',
  },
];

// seção 18: Eixo do Esporte (nomes completos)
const EIXOS = [['VIVER', 'Viver no Esporte'], ['COMECAR', 'Começar no Esporte'], ['PRATICAR', 'Praticar no Esporte'], ['PERFORMAR', 'Performar no Esporte']];

const PONTOS_VISAO = [
  ['corredor_principal', 'corredor principal'],
  ['entrada_shopping', 'entrada do shopping'],
  ['escada_rolante', 'escada rolante'],
  ['loja_ancora', 'loja âncora'],
  ['praca_alimentacao', 'praça de alimentação'],
  ['rua', 'rua'],
];

const POSICOES = [['ao_lado', 'ao lado'], ['em_frente', 'em frente'], ['mesmo_corredor', 'mesmo corredor']];
const MESMO_CLIENTE = [['sim', 'sim'], ['nao', 'não'], ['nao_sei', 'não sei']];

function fontes() {
  const vistas = new Set(); const out = [];
  for (const it of ITENS) for (const e of it.estudo || []) if (e.fonte && !vistas.has(e.fonte)) { vistas.add(e.fonte); out.push({ url: e.fonte, item: it.titulo }); }
  return out;
}

module.exports = { ITENS, PONTOS_VISAO, POSICOES, MESMO_CLIENTE, EIXOS, FONTES: F, fontes };
