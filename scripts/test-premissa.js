'use strict';
// Testes da seção 13 (premissa da empresa bilionária). Rodar: node scripts/test-premissa.js
const c = require('../src/services/premissaCalc');

let fail = 0;
function eq(nome, got, want, tol = 0.005) {
  const pass = typeof want === 'number' ? Math.abs(got - want) <= tol : got === want;
  console.log((pass ? 'OK  ' : 'ERRO') + ' ' + nome + ': ' + JSON.stringify(got) + (pass ? '' : ' (esperado ' + JSON.stringify(want) + ')'));
  if (!pass) fail++;
}

const params = { icmsVenda: 20, pisCofins: 9.25, pisCofinsExcluiIcms: false };

// 1
const it = c.itemContribution({ price: 180, cost: 100, creditoIcms: 4, cartao: 5 }, params);
eq('1 lucro por compra', Math.round(it.lucro * 100) / 100, 31.6);
eq('1 margem real %', Math.round(it.margem * 10000) / 100, 17.56);

// 2
const be = c.breakEven({ custoFixoMes: c.ok(20000), margem: c.ok(it.margem), lucroPorCompra: c.ok(it.lucro), frequencia: c.ok(2) });
eq('2 equilíbrio faturamento', Math.round(be.faturamento.v), 113924, 0.5);
eq('2 compras/mês', be.compras.v, 633);

// 3
const ltv = c.ltvEstimado({ lucroPorCompra: c.ok(it.lucro), frequencia: c.ok(2) });
eq('3 LTV', Math.round(ltv.v * 100) / 100, 63.2);
eq('3 CAC máximo 3:1', Math.round(c.cacMaximo(ltv).v * 100) / 100, 21.07);

// 4
const semFixo = c.falta('custo fixo');
const be4 = c.breakEven({ custoFixoMes: semFixo, margem: c.ok(it.margem), lucroPorCompra: c.ok(it.lucro), frequencia: c.ok(2) });
const qp4 = c.combine([c.ok(100000), semFixo], (l, f) => l - f * 12);
const pb4 = c.paybackLoja(c.ok(150000), qp4);
eq('4 quatro paredes falta dado', qp4.v === null && qp4.falta.includes('custo fixo'), true);
eq('4 equilíbrio falta dado', be4.faturamento.v === null && be4.compras.v === null && be4.clientes.v === null, true);
eq('4 payback falta dado (nunca zero)', pb4.v === null && pb4.falta.length > 0 && !pb4.naoRecupera, true);

// 5
const pb5 = c.paybackLoja(c.ok(150000), c.ok(60000));
eq('5 payback da loja (anos)', pb5.v, 2.5);
eq('5 farol', c.farol('paybackLoja', pb5), 'verde');

// 6
const pb6 = c.paybackLoja(c.ok(150000), c.ok(-5000));
eq('6 payback "não recupera"', pb6.nota, 'não recupera');
eq('6 farol vermelho', c.farol('paybackLoja', pb6), 'vermelho');
const r6 = c.rede({ quatroParedes: [c.ok(-5000), c.ok(0)], custoCentral: c.ok(0), juros: c.ok(0), ir: c.ok(0), depreciacao: c.ok(0) });
eq('6 lojas necessárias mostra aviso', r6.lojasNecessarias.v === null && /multiplicar aumenta o prejuízo/.test(r6.lojasNecessarias.aviso || ''), true);

// 7
eq('7 coorte de 5 meses', c.coorteStatus(5), 'em formação (5/12)');

// 8
eq('8 meta de lucro líquido', c.metaLucro(c.mergeParams({ multiplo: 8, metaValor: 1000000000 })), 125000000);

console.log(fail ? '\n' + fail + ' teste(s) falharam' : '\nTodos os testes passaram');
process.exit(fail ? 1 : 0);
