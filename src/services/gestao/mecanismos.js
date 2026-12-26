// Gestão — mecanismos (cards da página /gestao), na ordem da regra 1 da seção 16.
// O 1º (Avaliação de ponto, seção 15) tem página própria; os outros vêm de ./m.
'use strict';

const { LISTA } = require('./m');

module.exports = [
  {
    id: 'avaliacao-de-ponto',
    titulo: 'Avaliação de ponto',
    linha: 'Quanto o lugar da loja pode gerar de venda.',
    itens: ['Área', 'Fluxo do local', 'Visibilidade', 'Vizinhos', 'Captura', 'Custo de ocupação', 'Conferência depois de abrir', 'Eixo do raio'],
    href: '/gestao/avaliacao-de-ponto',
  },
].concat(LISTA.map((m) => ({
  id: m.slug,
  titulo: m.titulo,
  linha: m.definicao,
  itens: m.itens.map((i) => i.nome),
  href: '/gestao/' + m.slug,
})));
