// Gestão (seção 16) — banco. O deploy não roda prisma db push: tudo entra aqui, no boot,
// só de forma aditiva (ADD COLUMN IF NOT EXISTS / CREATE TABLE IF NOT EXISTS). Nada é apagado.
'use strict';

const tabelas = require('./base/tabelas');
const { LISTA } = require('./m');

// campos novos em tabelas que já existem (seção 16, item 17)
const ALTERS = [
  'ALTER TABLE "Sale" ADD COLUMN IF NOT EXISTS "origem" TEXT', // mecanismo 2
  'ALTER TABLE "Sale" ADD COLUMN IF NOT EXISTS "canal" TEXT', // mecanismo 5
  'ALTER TABLE "Sale" ADD COLUMN IF NOT EXISTS "motivoDesconto" TEXT', // mecanismo 9
  'ALTER TABLE "Store" ADD COLUMN IF NOT EXISTS "dataAbertura" DATE', // mecanismos 6 e 16
];

function todasTabelas() {
  // cada tabela entra uma vez só (a tabela compartilhada fica na lista do mecanismo dono)
  const out = []; const vistos = new Set();
  for (const m of LISTA) for (const t of m.tabelas || []) if (!vistos.has(t.nome)) { vistos.add(t.nome); out.push(t); }
  return out;
}

function DDL() {
  const out = ALTERS.slice();
  for (const t of todasTabelas()) out.push(...tabelas.ddl(t));
  return out;
}

let pronto = null;
function ensureSchema(prisma) {
  if (!pronto) {
    pronto = (async () => { for (const sql of DDL()) await prisma.$executeRawUnsafe(sql); })()
      .catch((e) => { pronto = null; throw e; });
  }
  return pronto;
}

module.exports = { ALTERS, DDL, ensureSchema, todasTabelas };
