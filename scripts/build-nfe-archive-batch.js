// Monta um lote gzip de XMLs de entrada das lojas para envio ao arquivo fiscal.
// Uso: node scripts/build-nfe-archive-batch.js <saida.json.gz> <raiz1> [raiz2...]
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { spawnSync } = require('child_process');
const { metadata } = require('../src/services/nfeXmlArchive');

const output = path.resolve(process.argv[2] || 'tmp/nfe-archive.json.gz');
const roots = process.argv.slice(3).map((p) => path.resolve(p));
if (!roots.length) throw new Error('Informe ao menos uma pasta de origem.');

const allowed = new Set([
  '44052617000126', '44052617000207', '44052617000398', '44052617000479',
  '44052617000550', '44052617000630', '44052617000711',
]);

const files = [];
for (const root of roots) {
  const r = spawnSync('rg', ['--files', root, '-g', '*.xml'], { encoding: 'utf8', maxBuffer: 100 * 1024 * 1024 });
  if (r.status === 0 || r.status === 1) files.push(...String(r.stdout || '').split(/\r?\n/).filter(Boolean));
  else throw new Error(`Falha ao listar XMLs em ${root}: ${r.stderr || r.error || r.status}`);
}
const byKey = new Map();
const errors = [];
for (const file of files) {
  try {
    const xml = fs.readFileSync(file, 'utf8');
    const m = metadata(xml, path.basename(file));
    if (!allowed.has(m.recipientCnpj)) continue;
    if (!byKey.has(m.accessKey)) byKey.set(m.accessKey, { fileName: `${m.recipientCnpj}/${m.issueYear}/${m.accessKey}.xml`, xml });
  } catch (e) {
    if (errors.length < 100) errors.push({ file, error: e.message });
  }
}

fs.mkdirSync(path.dirname(output), { recursive: true });
const payload = Buffer.from(JSON.stringify([...byKey.values()]));
fs.writeFileSync(output, zlib.gzipSync(payload, { level: 9 }));
const summary = {};
for (const { fileName } of byKey.values()) {
  const [cnpj, year] = fileName.split('/');
  summary[cnpj] ||= {};
  summary[cnpj][year] = (summary[cnpj][year] || 0) + 1;
}
const manifest = { generatedAt: new Date().toISOString(), roots, filesScanned: files.length, uniqueNfes: byKey.size, summary, errors };
fs.writeFileSync(output.replace(/\.json\.gz$/i, '.manifest.json'), JSON.stringify(manifest, null, 2));
console.log(JSON.stringify({ output, filesScanned: files.length, uniqueNfes: byKey.size, summary, errors: errors.length }, null, 2));
