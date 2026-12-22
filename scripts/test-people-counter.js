// Testes do contador de pessoas (src/services/peopleCounter.js).
//
// Sempre roda: decodificação da saída do detector, linha, rastreio e
// contagem de entradas/saídas com detecções sintéticas.
//
// Opcional, ponta a ponta com o modelo de verdade:
//   PEOPLE_COUNTER_TEST_IMAGE=<foto com uma pessoa> node scripts/test-people-counter.js
// Recorta a pessoa detectada, monta quadros sintéticos com ela atravessando a
// linha da porta e confere que o detector + rastreio contam 1 entrada.
// (Baixa o modelo oficial com hash fixo para PEOPLE_COUNTER_DIR.)

const assert = require('node:assert/strict');
const pc = require('../src/services/peopleCounter');

let passed = 0;
function test(name, fn) {
  return Promise.resolve().then(fn).then(() => { passed++; console.log('ok -', name); });
}

function walk(tracker, line, path) {
  const events = [];
  for (const frame of path) {
    const dets = frame.map(([x, y]) => ({ x1: x - 0.04, y1: y - 0.25, x2: x + 0.04, y2: y, score: 0.9 }));
    events.push(...tracker.update(dets, line));
  }
  return events;
}

(async () => {
  await test('parseDoors lê só pares loja:câmera válidos', () => {
    assert.deepEqual(pc.parseDoors('LOJA05:loja05_camera1, loja02:LOJA02_CAMERA3,lixo,LOJA1:x'), [
      { store: 'LOJA05', camera: 'loja05_camera1' },
      { store: 'LOJA02', camera: 'loja02_camera3' },
    ]);
    assert.deepEqual(pc.parseDoors(''), []);
  });

  await test('parsePlaylist pega init e segmentos seguros', () => {
    const p = pc.parsePlaylist('#EXTM3U\n#EXT-X-MAP:URI="ab12_video1_init.mp4"\n#EXTINF:4,\nab12_video1_seg1.mp4\n#EXTINF:4,\n../etc/passwd\nab12_video1_seg2.mp4\n');
    assert.equal(p.init, 'ab12_video1_init.mp4');
    assert.deepEqual(p.segments, ['ab12_video1_seg1.mp4', 'ab12_video1_seg2.mp4']);
  });

  await test('validLine recusa fora de 0..1 e linha curta', () => {
    assert.equal(pc.validLine({ x1: 0, y1: 0.5, x2: 1.2, y2: 0.5 }), null);
    assert.equal(pc.validLine({ x1: 0.5, y1: 0.5, x2: 0.51, y2: 0.5 }), null);
    assert.deepEqual(pc.validLine({ x1: 0, y1: 0.5, x2: 1, y2: 0.5, inSide: -3 }), { x1: 0, y1: 0.5, x2: 1, y2: 0.5, inSide: -1 });
  });

  await test('lineSide: lado e posição na linha', () => {
    const line = { x1: 0, y1: 0.5, x2: 1, y2: 0.5 };
    assert.ok(pc.lineSide(0.5, 0.8, line).d > 0); // abaixo da linha = lado +1
    assert.ok(pc.lineSide(0.5, 0.2, line).d < 0);
    assert.ok(Math.abs(pc.lineSide(0.25, 0.9, line).t - 0.25) < 1e-9);
  });

  await test('hourStartUtc usa a hora de Fortaleza (UTC-3)', () => {
    assert.equal(pc.hourStartUtc(new Date('2026-12-22T13:47:10Z')).toISOString(), '2026-12-22T13:00:00.000Z');
    assert.equal(pc.hourStartUtc(new Date('2026-12-23T02:10:00Z')).toISOString(), '2026-12-23T02:00:00.000Z');
  });

  await test('decodePersons decodifica a grade do YOLOX e aplica NMS', () => {
    const rows = 52 * 52 + 26 * 26 + 13 * 13;
    const out = new Float32Array(rows * 85);
    const put = (row, vals) => vals.forEach((v, i) => { out[row * 85 + i] = v; });
    // Stride 16, célula (10, 12) → centro (10.5*16, 12.5*16) = (168, 200); w=h=e^2*16.
    const row16 = 52 * 52 + 12 * 26 + 10;
    put(row16, [0.5, 0.5, 2, Math.log(10), 0.9, 0.95]);
    // Vizinho quase igual (deve sumir no NMS).
    put(row16 + 1, [-0.5, 0.5, 2, Math.log(10), 0.8, 0.9]);
    // Carro (classe 2) não conta como pessoa.
    put(5, [0, 0, 1, 1, 0.99, 0.01, 0, 0.99]);
    const boxes = pc.decodePersons(out, [1, rows, 85], { ratio: 0.5, width: 832, height: 832 }, 0.3);
    assert.equal(boxes.length, 1);
    const b = boxes[0];
    const w = Math.exp(2) * 16;
    assert.ok(Math.abs(b.x1 - (168 - w / 2) / 0.5 / 832) < 1e-4);
    assert.ok(Math.abs(b.x2 - (168 + w / 2) / 0.5 / 832) < 1e-4);
    assert.ok(Math.abs(b.score - 0.9 * 0.95) < 1e-6);
  });

  await test('rastreio: 2 entram, 1 sai, 1 treme na linha, 1 passa fora da porta', () => {
    const line = { x1: 0.3, y1: 0.5, x2: 0.7, y2: 0.5, inSide: 1 }; // entrar = descer na imagem
    const tracker = new pc.CentroidTracker();
    const frames = [];
    for (let i = 0; i <= 10; i++) {
      const k = i / 10;
      frames.push([
        [0.4, 0.2 + 0.6 * k], // pessoa A entrando
        [0.6, 0.15 + 0.6 * k], // pessoa B entrando
        [0.5, 0.85 - 0.6 * k], // pessoa C saindo (cruza A/B no meio, longe em x)
        [0.35, 0.5 + (i % 2 ? 0.015 : -0.015)], // pessoa D parada em cima da linha
        [0.95, 0.2 + 0.6 * k], // pessoa E passa ao lado da porta (fora do segmento)
      ]);
    }
    const events = walk(tracker, line, frames);
    assert.equal(events.filter((e) => e.type === 'in').length, 2);
    assert.equal(events.filter((e) => e.type === 'out').length, 1);
  });

  await test('rastreio: inverter o lado de entrada troca entrada por saída', () => {
    const line = { x1: 0, y1: 0.5, x2: 1, y2: 0.5, inSide: -1 };
    const frames = [];
    for (let i = 0; i <= 8; i++) frames.push([[0.5, 0.9 - 0.1 * i]]);
    const events = walk(new pc.CentroidTracker(), line, frames);
    assert.deepEqual(events.map((e) => e.type), ['in']);
  });

  await test('rastreio: pessoa some 1 quadro (oclusão) e não conta duas vezes', () => {
    const line = { x1: 0, y1: 0.5, x2: 1, y2: 0.5, inSide: 1 };
    const frames = [];
    for (let i = 0; i <= 10; i++) frames.push(i === 5 ? [] : [[0.5, 0.1 + 0.08 * i]]);
    const events = walk(new pc.CentroidTracker(), line, frames);
    assert.deepEqual(events.map((e) => e.type), ['in']);
  });

  if (process.env.PEOPLE_COUNTER_TEST_IMAGE) {
    await test('ponta a ponta: detector + rastreio contam 1 entrada em quadros sintéticos', async () => {
      const sharp = require('sharp');
      const src = process.env.PEOPLE_COUNTER_TEST_IMAGE;
      const meta = await sharp(src).metadata();
      const found = await pc.detectPeople(src);
      assert.ok(found.length >= 1, 'a foto precisa ter ao menos uma pessoa');
      const p = found[0];
      const left = Math.round(p.x1 * meta.width); const top = Math.round(p.y1 * meta.height);
      const width = Math.round((p.x2 - p.x1) * meta.width); const height = Math.round((p.y2 - p.y1) * meta.height);
      const person = await sharp(src).extract({ left, top, width, height }).resize({ height: 260 }).jpeg().toBuffer();
      const pm = await sharp(person).metadata();
      const W = 640; const H = 600; // pés descem de y=0,50 a 0,77
      const line = { x1: 0.1, y1: 0.62, x2: 0.9, y2: 0.62, inSide: 1 };
      const tracker = new pc.CentroidTracker();
      const events = [];
      let detectedFrames = 0;
      for (let i = 0; i < 10; i++) {
        const y = Math.round(40 + i * 18); // topo da pessoa desce 18 px por quadro
        const x = Math.round(W / 2 - pm.width / 2);
        const frame = await sharp({ create: { width: W, height: H, channels: 3, background: { r: 120, g: 118, b: 112 } } })
          .composite([{ input: person, left: x, top: Math.min(y, H - pm.height) }]).jpeg().toBuffer();
        const dets = await pc.detectPeople(frame);
        if (dets.length) detectedFrames++;
        events.push(...tracker.update(dets, line));
      }
      assert.ok(detectedFrames >= 8, `detectou em ${detectedFrames}/10 quadros`);
      assert.deepEqual(events.map((e) => e.type), ['in']);
      console.log(`   detectou a pessoa em ${detectedFrames}/10 quadros; eventos: ${events.map((e) => e.type).join(',')}`);
    });
  } else {
    console.log('skip - ponta a ponta (defina PEOPLE_COUNTER_TEST_IMAGE)');
  }

  console.log(`\n${passed} testes ok`);
  process.exit(0);
})().catch((err) => {
  console.error('FALHOU:', err);
  process.exit(1);
});
