// Seção 21 — testes das regras do servidor (sem banco). Rode: node scripts/test-fluxo.js
// Os testes do contador (entrada, vendedor, grupo, atendimento, zona) estão em scripts/contador-loja/test_logica.py.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const R = require('../src/services/fluxo/regras');

let n = 0;
const t = (nome, fn) => { fn(); n++; console.log('ok  ', nome); };
const D = (hm) => new Date(`2027-01-10T${hm}:00-03:00`);

t('6. taxas: 40 entradas, 25 atendidas, 8 vendas, 7 ligadas', () => {
  const x = R.taxas({ entradas: 40, grupos: 30, atendidas: 25, vendas: 8, vendasLigadas: 7 });
  assert.strictEqual(x.taxaAtendimento, 62.5);
  assert.strictEqual(x.conversao, 20.0);
  assert.strictEqual(x.conversaoAtendimento, 28.0);
  assert.strictEqual(x.naoAtendidas, 15);
  assert.strictEqual(x.conversaoGrupo, 26.7);
});

t('7. venda 15h10: atendimento que terminou 15h02 liga com o vendedor; 14h40 não', () => {
  const v = [{ id: 'v1', ts: D('15:10'), vendedorId: 'joao' }];
  assert.deepStrictEqual(R.ligarVendas(v, [{ id: 'a1', fim: D('15:02'), duracaoSeg: 60 }]), [{ vendaId: 'v1', atendimentoId: 'a1', vendedorId: 'joao' }]);
  assert.deepStrictEqual(R.ligarVendas(v, [{ id: 'a2', fim: D('14:40'), duracaoSeg: 60 }]), []);
  assert.strictEqual(R.ligarVendas(v, [{ id: 'a3', fim: D('15:12'), duracaoSeg: 60 }]).length, 1, '2 min depois ainda liga');
  assert.strictEqual(R.ligarVendas(v, [{ id: 'a4', fim: D('15:13'), duracaoSeg: 60 }]).length, 0, '3 min depois não liga');
});

t('8. dois atendimentos na janela: fica o mais longo; o mesmo atendimento não liga em 2 vendas', () => {
  const a = [{ id: 'curto', fim: D('15:00'), duracaoSeg: 30 }, { id: 'longo', fim: D('15:05'), duracaoSeg: 240 }];
  assert.strictEqual(R.ligarVendas([{ id: 'v1', ts: D('15:10'), vendedorId: 'x' }], a)[0].atendimentoId, 'longo');
  const duas = R.ligarVendas([{ id: 'v1', ts: D('15:10') }, { id: 'v2', ts: D('15:11') }], a);
  assert.deepStrictEqual(duas.map((l) => l.atendimentoId), ['longo', 'curto']);
  assert.strictEqual(R.ligarVendas([{ id: 'v1', ts: D('15:10') }], [{ id: 'x', fim: D('15:05'), duracaoSeg: 50, vendaId: 'outra' }]).length, 0);
});

t('9. escala: 1 vendedor no turno → ele; 2 → "da loja"', () => {
  assert.deepStrictEqual(R.atribuirEscala(['maria']), { vendedorId: 'maria', origemVendedor: 'ESCALA' });
  assert.deepStrictEqual(R.atribuirEscala(['maria', 'jose']), { vendedorId: null, origemVendedor: 'NENHUMA' });
  assert.deepStrictEqual(R.atribuirEscala([]), { vendedorId: null, origemVendedor: 'NENHUMA' });
});

t('12. sem sinal por 20 minutos → "parado desde {hora}"', () => {
  const agora = new Date('2027-01-10T18:20:00Z');
  const s = R.statusContador(new Date('2027-01-10T18:00:00Z'), agora);
  assert.strictEqual(s.ligado, false);
  assert.strictEqual(s.texto, 'parado desde 15h00');
  assert.strictEqual(R.statusContador(new Date('2027-01-10T18:10:00Z'), agora).ligado, true);
});

t('13. conferência: 50×46 = 8,0% passa; 50×42 = 16,0% "contagem com erro alto"', () => {
  assert.deepStrictEqual(R.conferencia(50, 46), { erroPct: 8.0, passou: true, aviso: null });
  assert.deepStrictEqual(R.conferencia(50, 42), { erroPct: 16.0, passou: false, aviso: 'contagem com erro alto' });
});

t('14. sem contador: "falta dado", nunca 0 entradas', () => {
  const x = R.taxas({ entradas: null, atendidas: null, vendas: 3, vendasLigadas: null });
  assert.strictEqual(x.entradas, null);
  assert.strictEqual(x.conversao, null);
  assert.strictEqual(x.vendas, 3);
  assert.strictEqual(R.mostra(x.entradas), 'falta dado');
  assert.strictEqual(R.pct(0, 0), null);
});

t('15. privacidade: só tipo, horário, câmera, duração e trackId; imagem só de zona vazia', () => {
  assert.strictEqual(R.validarEvento({ tipo: 'ENTRADA', ts: '2027-01-10T15:00:00Z', cameraId: 'c', trackId: '7', grupoId: 'g' }), null);
  assert.strictEqual(R.validarEvento({ tipo: 'ATENDIMENTO', ts: '2027-01-10T15:00:00Z', cameraId: 'c', trackId: '7', inicio: '2027-01-10T14:59:00Z', fim: '2027-01-10T15:00:00Z', duracaoSeg: 60 }), null);
  const img = 'data:image/jpeg;base64,/9j/AAAA';
  assert.match(R.validarEvento({ tipo: 'ENTRADA', ts: '2027-01-10T15:00:00Z', cameraId: 'c', trackId: '7', foto: img }), /campo não aceito/);
  assert.match(R.validarEvento({ tipo: 'ENTRADA', ts: '2027-01-10T15:00:00Z', cameraId: 'c', trackId: img }), /imagem/);
  assert.match(R.validarEvento({ tipo: 'ATENDIMENTO', ts: '2027-01-10T15:00:00Z', cameraId: 'c', trackId: '7', duracaoSeg: 30, rosto: 'x' }), /campo não aceito/);
  assert.strictEqual(R.validarEvento({ tipo: 'MUDOU', ts: '2027-01-10T15:00:00Z', cameraId: 'c', zonaId: 'z', diferenca: 0.3, foto: img }), null);
  assert.match(R.validarEvento({ tipo: 'REFERENCIA', ts: '2027-01-10T15:00:00Z', cameraId: 'c', zonaId: 'z', foto: img, pessoasNaZona: 1 }), /pessoa/);
  assert.match(R.validarEvento({ tipo: 'MUDOU', ts: '2027-01-10T15:00:00Z', cameraId: 'c', zonaId: 'z', foto: 'https://x/y.png' }), /inválida/);
});

t('16. nenhum arquivo do repositório tem usuário ou senha de câmera', () => {
  const raiz = path.join(__dirname, '..');
  let arquivos = [];
  try { arquivos = execSync('git ls-files', { cwd: raiz, encoding: 'utf8' }).split('\n').filter(Boolean); } catch { return; }
  const novos = ['scripts/contador-loja/.env.example', 'scripts/contador-loja/contador.py', 'scripts/contador-loja/LEIA-ME.md', 'docs/fluxo-e-atendimento.md'];
  const RX = /^[ \t]*(CAMERA_SENHA|CAMERA_USUARIO)[ \t]*=[ \t]*[^\s#]+|rtsp:\/\/[^:\s'"{]+:[^@\s'"{]+@/im;
  for (const f of [...new Set([...arquivos.filter((a) => /contador|camera|fluxo/i.test(a)), ...novos])]) {
    const p = path.join(raiz, f);
    if (!fs.existsSync(p) || fs.statSync(p).size > 2e6) continue;
    assert.ok(!RX.test(fs.readFileSync(p, 'utf8')), `credencial de câmera em ${f}`);
  }
});

t('config de fábrica: os valores da spec', () => {
  assert.deepStrictEqual(R.CONFIG_PADRAO, { fpsPorta: 5, fpsSalao: 3, distanciaAtendimentoM: 1.5, tempoAtendimentoSeg: 20, janelaVendaAntesMin: 15, janelaVendaDepoisMin: 2, grupoSeg: 3, zonaForaMin: 30, erroMaximoPct: 10, sinalMaxMin: 15 });
});

console.log(`\n${n} testes ok`);
