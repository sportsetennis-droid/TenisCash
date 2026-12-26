// Gestão (seção 16) — os mecanismos 2 a 16, na ordem da regra 1.
// Cada arquivo descreve um mecanismo inteiro: textos, tabelas, leitura do dado e contas.
'use strict';

const ARQUIVOS = [
  'm02-caminho-do-cliente',
  'm03-comunidade-e-servico',
  'm04-calendario-esportivo',
  'm05-omnicanal',
  'm06-diagnostico-de-loja',
  'm07-mix-por-categoria',
  'm08-grade-de-numeracao',
  'm09-preco-margem-remarcacao',
  'm10-exposicao-e-padrao',
  'm11-equipe',
  'm12-gestao-de-estoque',
  'm13-planejamento-de-compra',
  'm14-marcas-e-fornecedores',
  'm15-perdas',
  'm16-resultado-da-loja',
  'm17-eixo-do-esporte', // seção 18
];

const fs = require('fs');
const path = require('path');

// só entra mecanismo cujo arquivo existe (a lista cresce um mecanismo por vez)
const LISTA = ARQUIVOS.filter((f) => fs.existsSync(path.join(__dirname, f + '.js'))).map((f) => require('./' + f));
const POR_SLUG = new Map(LISTA.map((m) => [m.slug, m]));

module.exports = { LISTA, POR_SLUG, ARQUIVOS };
