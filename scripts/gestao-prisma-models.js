#!/usr/bin/env node
// Seção 16 — gera os models do Prisma das tabelas da Gestão a partir da descrição de cada mecanismo
// e grava no bloco marcado do prisma/schema.prisma. O teste (scripts/test-gestao-16.js) confere que bate.
// Uso: node scripts/gestao-prisma-models.js          (mostra)
//      node scripts/gestao-prisma-models.js --gravar (atualiza o schema.prisma)
'use strict';

const fs = require('fs');
const path = require('path');
const tabelas = require('../src/services/gestao/base/tabelas');
const { todasTabelas } = require('../src/services/gestao/esquema16');

const INI = '// >>> gestao-16: gerado por scripts/gestao-prisma-models.js (não editar à mão)';
const FIM = '// <<< gestao-16';
const bloco = [INI].concat(todasTabelas().map((t) => tabelas.prismaModel(t) + '\n')).concat([FIM]).join('\n');

if (!process.argv.includes('--gravar')) { console.log(bloco); process.exit(0); }
const arq = path.join(__dirname, '../prisma/schema.prisma');
let s = fs.readFileSync(arq, 'utf8');
const i = s.indexOf(INI); const j = s.indexOf(FIM);
if (i >= 0 && j > i) s = s.slice(0, i) + bloco + s.slice(j + FIM.length);
else s = s.replace(/\s*$/, '\n\n') + bloco + '\n';
fs.writeFileSync(arq, s);
console.log('schema.prisma atualizado: ' + todasTabelas().length + ' tabelas da Gestão.');
