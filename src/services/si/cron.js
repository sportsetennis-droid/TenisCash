'use strict';
// Relógio da Super Inteligência (horário da Paraíba). Desliga com SI_CRON=0.
const cron = require('node-cron');
const B = require('./banco');
const C = require('./ciclo');
const M = require('./metricas');

const estado = { ligado: false, ultimaColeta: null, ultimaProva: null, ultimoFechamento: null, erros: [] };
const anota = (k, v) => { estado[k] = { quando: new Date().toISOString(), ...v }; };
const erro = (onde, e) => { estado.erros.unshift({ onde, quando: new Date().toISOString(), msg: String(e && e.message || e).slice(0, 300) }); estado.erros.length = Math.min(estado.erros.length, 20); };

function start(db) {
  if (process.env.SI_CRON === '0' || estado.ligado) return false;
  estado.ligado = true;
  const tz = { timezone: B.TZ };
  const coletar = async () => {
    try { if (!(await B.config(db)).coletaLigada) return; const r = await M.coletar(db); anota('ultimaColeta', { linhas: r.linhas, contas: r.contas, erros: r.erros }); } catch (e) { erro('coleta', e); }
  };
  const prova = async () => { try { const p = await C.abrirProva(db); anota('ultimaProva', { dia: p.dia, id: p.id }); } catch (e) { erro('prova', e); } };
  const fechar = async () => { try { const r = await C.fecharDia(db); anota('ultimoFechamento', { dia: r.dia, gravado: r.gravado }); } catch (e) { erro('fechamento', e); } };
  cron.schedule('17 */3 * * *', coletar, tz); // a cada 3 h: story some em 24 h, então pega antes
  cron.schedule('30 6 * * *', prova, tz);     // prova do dia, antes da primeira loja abrir (9h)
  cron.schedule('25 0 * * *', fechar, tz);    // fecha o dia anterior: vendas e entradas já completas
  // No boot: garante tabelas, prova de hoje e o fechamento de ontem (os dois não duplicam).
  setTimeout(() => { B.ensureSchema(db).then(prova).then(fechar).then(coletar).catch((e) => erro('boot', e)); }, 90 * 1000);
  return true;
}

module.exports = { start, estado };
