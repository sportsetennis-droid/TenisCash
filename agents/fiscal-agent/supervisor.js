// =====================================================================
// TenisCash Supervisor — vigia/watchdog da máquina da loja
// =====================================================================
// Roda como tarefa SEPARADA do fiscal-agent (TenisCashSupervisor).
// Faz 2 coisas, sem nenhuma porta aberta (tudo via PULL pro central):
//   1) WATCHDOG: se o agente fiscal cair/travar, RELIGA ele sozinho.
//   2) COMANDOS REMOTOS: busca ordens no central (reiniciar, atualizar,
//      reconectar tailscale, pegar log) e executa NA máquina da loja.
// Assim a máquina vira gerenciável de fora SEM AnyDesk.
// Credencial = o próprio AGENT_TOKEN (validado contra Store.fiscalAgentToken).
// =====================================================================

const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');

// .env parser CRLF-safe (mesmo do agente)
try {
  const env = fs.readFileSync(path.join(__dirname, '.env'), 'utf8');
  env.split(/\r?\n/).forEach(raw => {
    const l = raw.replace(/^﻿/, '').trim();
    if (!l || l.startsWith('#')) return;
    const m = l.match(/^([^=]+)=(.*)$/);
    if (m && !process.env[m[1].trim()]) process.env[m[1].trim()] = m[2].trim().replace(/^["']|["']$/g, '');
  });
} catch {}

const VERSION = '1.15';
const CENTRAL = (process.env.CENTRAL_URL || 'https://teniscash.com.br').replace(/\/$/, '');
let TOKEN = (process.env.AGENT_TOKEN || '').trim();
const AGENT_PORT = parseInt(process.env.PORT || '8765', 10);
const AGENT_TASK = process.env.AGENT_TASK || 'TenisCashFiscalAgent';
const SUPERVISOR_TASK = process.env.SUPERVISOR_TASK || 'TenisCashSupervisor';
const POLL_MS = parseInt(process.env.SUPERVISOR_POLL_MS || '45000', 10);
const HOST = os.hostname();
const LOG_FILE = path.join(__dirname, 'supervisor.log');

if (require.main === module && (!TOKEN || TOKEN.length < 16)) { console.error('FATAL: AGENT_TOKEN ausente/curto no .env'); process.exit(1); }

function log(...a) {
  const line = `[${new Date().toISOString()}] ${a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ')}\n`;
  try { fs.appendFileSync(LOG_FILE, line); } catch {}
  process.stdout.write(line);
}

// Executa um comando do PowerShell e devolve {ok, out}. Timeout de segurança.
function ps(command, timeoutMs = 120000) {
  return new Promise((resolve) => {
    execFile('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command],
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout, stderr) => resolve({ ok: !err, out: ((stdout || '') + (stderr || '')).slice(-4000) }));
  });
}

async function fetchJson(url, opts, timeoutMs = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { ...opts, signal: ctrl.signal });
    const txt = await r.text();
    let json; try { json = JSON.parse(txt); } catch { json = { _raw: txt.slice(0, 300), _status: r.status }; }
    return { status: r.status, json };
  } catch (e) { return { status: 0, json: null, error: e.name === 'AbortError' ? 'timeout' : e.message }; }
  finally { clearTimeout(t); }
}

// ---- saúde do agente fiscal local ----
async function checkAgent() {
  const r = await fetchJson(`http://127.0.0.1:${AGENT_PORT}/health`, {}, 8000);
  const healthy = !!(r.json && r.json.ok);
  return { healthy, version: r.json && r.json.version };
}

async function restartAgent() {
  log('WATCHDOG/CMD: reiniciando agente fiscal...');
  const r = await ps(`try { Stop-ScheduledTask -TaskName '${AGENT_TASK}' -ErrorAction SilentlyContinue } catch {}; try { Get-NetTCPConnection -LocalPort ${AGENT_PORT} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue } } catch {}; Start-Sleep 2; Start-ScheduledTask -TaskName '${AGENT_TASK}'`);
  await new Promise(s => setTimeout(s, 6000));
  const h = await checkAgent();
  return { ok: h.healthy, out: `restart taskOk=${r.ok} agentHealthy=${h.healthy} v=${h.version || '?'}` };
}

// ---- comandos remotos (whitelist — sem exec arbitrário) ----
async function runUpdater() {
  // DETACHED: roda o instalador numa tarefa propria temporaria, pra ele
  // SOBREVIVER caso o update reinicie o proprio supervisor no meio.
  const d = __dirname.replace(/'/g, "''");
  const inner = `$env:AGENT_DIR='${d}'; try { Invoke-RestMethod ${CENTRAL}/atualizar-agente.txt | Invoke-Expression } catch { $_ | Out-File -FilePath '${d}\\update.err' -Encoding utf8 }`;
  const b64 = Buffer.from(inner, 'utf16le').toString('base64');
  const reg = `$a=New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -WindowStyle Hidden -EncodedCommand ${b64}'; Register-ScheduledTask -TaskName 'TenisCashUpdateOnce' -Action $a -RunLevel Highest -User 'SYSTEM' -Force | Out-Null; Start-ScheduledTask -TaskName 'TenisCashUpdateOnce'`;
  const r = await ps(reg, 30000);
  return { ok: r.ok, out: 'update disparado em tarefa detached — conclui em ~1min (confira depois com capture-list/get-health)' };
}

// Religador desanexado: sobrevive à saída deste processo, religa a tarefa do
// supervisor e, se mesmo assim não houver node rodando supervisor.js, liga direto.
function restarterScript() {
  const q = (x) => String(x).replace(/'/g, "''");
  return `Start-Sleep -Seconds 6; try { Start-ScheduledTask -TaskName '${q(SUPERVISOR_TASK)}' -ErrorAction Stop } catch {}; Start-Sleep -Seconds 20; if(-not (Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'supervisor\\.js' })){ Start-Process -FilePath '${q(process.execPath)}' -ArgumentList 'supervisor.js' -WorkingDirectory '${q(__dirname)}' -WindowStyle Hidden }`;
}
// powershell.exe lançado direto com detached (DETACHED_PROCESS, sem console) sai
// com código 0 sem rodar nada (testado 22/12). Por isso: cmd 'start' abre o
// powershell num console próprio, fora da árvore deste processo.
function spawnRestarter(script = restarterScript()) {
  const b64 = Buffer.from(script, 'utf16le').toString('base64');
  const c = spawn('cmd.exe', ['/d', '/s', '/c', 'start "" /min powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -EncodedCommand ' + b64],
    { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true });
  c.unref();
  return c.pid;
}

async function updateSupervisor() {
  // re-baixa este arquivo do central e sai — a tarefa religa com a versão nova
  const r = await fetchJson(`${CENTRAL}/api/auth/agent-update/file/supervisor.js`, { headers: { 'X-Agent-Token': TOKEN } }, 30000);
  if (r.status !== 200 || !r.json) {
    // o endpoint manda octet-stream; refazer como texto
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 30000);
    try {
      const resp = await fetch(`${CENTRAL}/api/auth/agent-update/file/supervisor.js`, { headers: { 'X-Agent-Token': TOKEN }, signal: ctrl.signal });
      if (!resp.ok) return { ok: false, out: 'download falhou HTTP ' + resp.status };
      const buf = Buffer.from(await resp.arrayBuffer());
      if (buf.length < 500) return { ok: false, out: 'arquivo suspeito (curto)' };
      fs.copyFileSync(__filename, __filename + '.bak');
      fs.writeFileSync(__filename, buf);
      log('CMD: supervisor atualizado, reiniciando a tarefa...');
      // O Agendador NÃO religa a tarefa por código de saída (RestartCount só vale
      // para falha ao iniciar): sem isto o supervisor ficava morto depois do update.
      spawnRestarter();
      setTimeout(() => { process.exit(0); }, 1500);
      return { ok: true, out: 'supervisor atualizado (' + buf.length + ' bytes), reiniciando' };
    } catch (e) { return { ok: false, out: e.message }; } finally { clearTimeout(t); }
  }
  return { ok: false, out: 'resposta inesperada' };
}

async function cameraStatus() {
  const command = `$names=@('TenisCashCameraAgent','TenisCashCameraRecorder','TenisCashCameraCloudLive','TenisCashCameraCloudUpload'); $tasks=@(); foreach($name in $names){ $task=Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue; $tasks += [pscustomobject]@{name=$name;state=if($task){$task.State.ToString()}else{'MISSING'}} }; $segments=Get-ChildItem -LiteralPath 'C:\\TenisCash\\CameraAgent\\recordings' -Filter '*.mp4' -File -Recurse -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1; [pscustomobject]@{tasks=$tasks;hls=[bool](Get-NetTCPConnection -LocalPort 8888 -State Listen -ErrorAction SilentlyContinue);latestRecording=if($segments){$segments.LastWriteTime.ToString('o')}else{$null}} | ConvertTo-Json -Depth 4 -Compress`;
  return ps(command, 30000);
}

async function restartCameras() {
  // Loja 05 grava com o ffmpeg (Recorder); as outras gravam no próprio MediaMTX e
  // sobem pela CloudUpload. Só religa a tarefa que existe nesta máquina.
  const command = `$all=@('TenisCashCameraAgent','TenisCashCameraRecorder','TenisCashCameraCloudLive','TenisCashCameraCloudUpload'); $names=@($all | Where-Object { Get-ScheduledTask -TaskName $_ -ErrorAction SilentlyContinue }); foreach($name in $names){ try { Stop-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue } catch {} }; Start-Sleep -Seconds 2; if($names -contains 'TenisCashCameraAgent'){ Start-ScheduledTask -TaskName 'TenisCashCameraAgent' -ErrorAction Stop; Start-Sleep -Seconds 6 }; foreach($name in @($names | Where-Object { $_ -ne 'TenisCashCameraAgent' })){ Start-ScheduledTask -TaskName $name -ErrorAction Stop }; Start-Sleep -Seconds 5; $tasks=@(); foreach($name in $all){ $task=Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue; $tasks += [pscustomobject]@{name=$name;state=if($task){$task.State.ToString()}else{'MISSING'}} }; [pscustomobject]@{tasks=$tasks;hls=[bool](Get-NetTCPConnection -LocalPort 8888 -State Listen -ErrorAction SilentlyContinue)} | ConvertTo-Json -Depth 4 -Compress`;
  return ps(command, 45000);
}

// ---- gravacao de seguranca do caixa (buffer 36h gravado pelo monitor.js) ----
const REC_DIR = path.join(__dirname, 'rec', 'screen');

function captureList(args) {
  try {
    if (!fs.existsSync(REC_DIR)) return { ok: true, out: 'sem gravacao ainda (monitor.js nao rodou nesta maquina?)' };
    const files = fs.readdirSync(REC_DIR).filter(f => f.endsWith('.jpg')).sort();
    if (!files.length) return { ok: true, out: 'buffer vazio' };
    const limit = parseInt((args && args.limit) || '60', 10);
    let bytes = 0; for (const f of files) { try { bytes += fs.statSync(path.join(REC_DIR, f)).size; } catch {} }
    const tail = files.slice(-limit);
    return { ok: true, out: `prints=${files.length}  janela=${files[0]}..${files[files.length - 1]}  tamanho=${(bytes / 1e6).toFixed(0)}MB\nultimos ${tail.length}:\n` + tail.join('\n') };
  } catch (e) { return { ok: false, out: e.message }; }
}

async function capturePull(args) {
  try {
    const name = path.basename(String((args && args.name) || ''));
    if (!name.endsWith('.jpg')) return { ok: false, out: 'informe args.name=<arquivo>.jpg (veja capture-list)' };
    const full = path.join(REC_DIR, name);
    if (!fs.existsSync(full)) return { ok: false, out: 'nao existe no buffer (ja rolou os 36h?)' };
    const buf = fs.readFileSync(full);
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 40000);
    try {
      const r = await fetch(`${CENTRAL}/api/auth/agent-capture`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream', 'X-Agent-Token': TOKEN, 'X-Capture-Name': name },
        body: buf, signal: ctrl.signal,
      });
      return { ok: r.ok, out: r.ok ? `enviado ${name} (${(buf.length / 1024).toFixed(0)}KB)` : `falha HTTP ${r.status} ${(await r.text()).slice(0, 150)}` };
    } finally { clearTimeout(t); }
  } catch (e) { return { ok: false, out: e.message }; }
}

// ---- outros agentes de loja na MESMA máquina (ex.: TenisCashAgent-Bessa-8766) ----
// Uma máquina pode hospedar o agente de mais de uma loja, cada um numa tarefa
// TenisCashAgent-<Loja>-<porta>. O watchdog acima só vê o AGENT_PORT; estes
// ficavam parados sem ninguém perceber (Loja 02 sumiu desde julho/2026).
const STORE_AGENTS_PS = `$out=@(); foreach($t in (Get-ScheduledTask -TaskName 'TenisCashAgent-*' -ErrorAction SilentlyContinue)){ $port=$null; if($t.TaskName -match '-(\\d{4,5})$'){ $port=[int]$Matches[1] }; $i=Get-ScheduledTaskInfo -TaskName $t.TaskName -ErrorAction SilentlyContinue; $a=$t.Actions | Select-Object -First 1; $wd=$a.WorkingDirectory; $tail=$null; foreach($f in @('agent.log','agent.err.log','stderr.log','error.log')){ if($wd -and (Test-Path (Join-Path $wd $f))){ $tail += "== $f ==\\n" + ((Get-Content (Join-Path $wd $f) -Tail 15 -ErrorAction SilentlyContinue) -join "\\n") + "\\n" } }; $out += [pscustomobject]@{task=$t.TaskName;state=$t.State.ToString();port=$port;listening=if($port){[bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)}else{$null};exe=$a.Execute;args=$a.Arguments;dir=$wd;lastResult=if($i){$i.LastTaskResult}else{$null};lastRun=if($i -and $i.LastRunTime){$i.LastRunTime.ToString('o')}else{$null};log=$tail} }; $out | ConvertTo-Json -Depth 4 -Compress`;

async function storeAgentsStatus() { return ps(STORE_AGENTS_PS, 40000); }

async function startStoreAgents() {
  const r = await ps(`foreach($t in (Get-ScheduledTask -TaskName 'TenisCashAgent-*' -ErrorAction SilentlyContinue)){ if($t.State -ne 'Running'){ try { Start-ScheduledTask -TaskName $t.TaskName -ErrorAction Stop; 'iniciou ' + $t.TaskName } catch { 'falhou ' + $t.TaskName + ': ' + $_.Exception.Message } } }`, 40000);
  await new Promise(s => setTimeout(s, 10000));
  const st = await storeAgentsStatus();
  return { ok: r.ok && st.ok, out: (r.out || '').trim() + '\n' + st.out };
}

// ---- CÂMERAS: repasse da conta, busca na rede e instalação do gravador ----
const CAM_ROOT = process.env.CAMERA_ROOT || 'C:\\TenisCash\\CameraAgent';
const MEDIAMTX_VERSION = '1.19.2';

async function cameraCredShare() {
  try {
    const yml = fs.readFileSync(path.join(CAM_ROOT, 'mediamtx.yml'), 'utf8');
    const m = yml.match(/rtsp:\/\/([^:@\/\s]+):([^@\s]+)@/);
    if (!m) return { ok: false, out: 'conta não encontrada no mediamtx.yml' };
    const user = decodeURIComponent(m[1]), pass = decodeURIComponent(m[2]);
    const r = await fetchJson(`${CENTRAL}/api/auth/agent-camera-cred`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Agent-Token': TOKEN }, body: JSON.stringify({ user, pass }) }, 20000);
    return { ok: r.status === 200, out: r.status === 200 ? 'conta das câmeras repassada ao central (2 h)' : 'falhou HTTP ' + r.status };
  } catch (e) { return { ok: false, out: e.message }; }
}

const CAMERA_SCAN_PS = `$ips=Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -match '^(192\\.168|10\\.|172\\.(1[6-9]|2[0-9]|3[01]))' }; $found=@(); foreach($ip in $ips){ $b=($ip.IPAddress -split '\\.')[0..2] -join '.'; $tasks=@{}; foreach($i in 1..254){ $c=New-Object System.Net.Sockets.TcpClient; $tasks["$b.$i"]=@($c,$c.ConnectAsync("$b.$i",554)) }; Start-Sleep -Milliseconds 1500; foreach($k in $tasks.Keys){ $c=$tasks[$k][0]; if($c.Connected){ $found+=$k }; $c.Close() } }; $d=Get-PSDrive C; [pscustomobject]@{local=@($ips.IPAddress);cameras=@($found | Sort-Object {[version]$_});freeGB=[math]::Round($d.Free/1GB,1)} | ConvertTo-Json -Compress`;

async function cameraScan() { return ps(CAMERA_SCAN_PS, 60000); }

// Codifica a conta para a URL rtsp:// — inclusive !'()* que o encodeURIComponent
// deixa passar (o ' quebraria o YAML/PowerShell). Fica só [A-Za-z0-9%-._~].
function rtspEnc(s) { return encodeURIComponent(String(s)).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase()); }

// Monta o mediamtx.yml e o PowerShell da instalação (puro, testável sem a loja).
// partes: download (baixa+confere+extrai só o .exe), task (tarefa SYSTEM), verify
// (espera gravação NOVA de cada câmera e devolve JSON).
function buildCameraInstall({ prefix, ips, user, pass, freeGB, root = CAM_ROOT }) {
  const U = rtspEnc(user), P = rtspEnc(pass);
  // dias de gravação pelo espaço livre: ~16 GB/dia por câmera no stream1
  const free = Number(freeGB || 0);
  let stream = 'stream1', days = Math.floor((free * 0.7) / (ips.length * 16));
  if (days < 2) { stream = 'stream2'; days = Math.floor((free * 0.7) / (ips.length * 4)); }
  days = Math.max(1, Math.min(30, days || 1));
  const fwd = root.replace(/\\/g, '/');
  const rec = `${fwd}/recordings/%path/%Y-%m-%d_%H-%M-%S-%f`;
  let yml = `logLevel: info\nlogDestinations: [file]\nlogFile: ${fwd}/mediamtx.log\n\napi: true\napiAddress: 127.0.0.1:9997\n\nplayback: true\nplaybackAddress: :9996\n\nhls: true\nhlsAddress: :8888\nhlsAlwaysRemux: true\nhlsVariant: fmp4\n\nrtmp: false\nwebrtc: false\nsrt: false\nmoq: false\n\npathDefaults:\n  sourceOnDemand: false\n  rtspTransport: tcp\n  record: true\n  recordPath: ${rec}\n  recordFormat: fmp4\n  recordSegmentDuration: 10m\n  recordDeleteAfter: ${days * 24}h\n\npaths:\n`;
  const names = ips.map((ip, i) => `${prefix}_camera${i + 1}`);
  ips.forEach((ip, i) => { yml += `  ${names[i]}:\n    source: rtsp://${U}:${P}@${ip}:554/${stream}\n`; });
  const asset = `mediamtx_v${MEDIAMTX_VERSION}_windows_amd64.zip`;
  const base = `https://github.com/bluenviron/mediamtx/releases/download/v${MEDIAMTX_VERSION}`;
  const q = root.replace(/'/g, "''");
  // ProgressPreference: sem isso o Invoke-WebRequest do PS 5.1 baixa ~10x mais lento.
  // Tls12: Windows antigo ainda oferece TLS 1.0 e o GitHub recusa.
  // O zip traz um mediamtx.yml padrão: extrai em pasta temporária e copia SÓ o .exe,
  // senão o Expand-Archive -Force sobrescreve o nosso yml.
  const download = `$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}; $root='${q}'; $exe=Join-Path $root 'mediamtx.exe'; if(-not (Test-Path -LiteralPath $exe)){ $zip=Join-Path $root '${asset}'; $sumf=Join-Path $root 'checksums.sha256'; Invoke-WebRequest -UseBasicParsing -TimeoutSec 600 -Uri '${base}/${asset}' -OutFile $zip; Invoke-WebRequest -UseBasicParsing -TimeoutSec 120 -Uri '${base}/checksums.sha256' -OutFile $sumf; $line=(Get-Content -LiteralPath $sumf | Where-Object { $_ -match [regex]::Escape('${asset}') } | Select-Object -First 1); if(-not $line){ throw 'checksum oficial do MediaMTX nao encontrado' }; $exp=($line -split '\\s+')[0].ToLower(); $act=(Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash.ToLower(); if($exp -ne $act){ Remove-Item -LiteralPath $zip -Force -ErrorAction SilentlyContinue; throw 'checksum do MediaMTX nao confere' }; $tmp=Join-Path $root '_mediamtx_zip'; if(Test-Path -LiteralPath $tmp){ Remove-Item -LiteralPath $tmp -Recurse -Force }; Expand-Archive -LiteralPath $zip -DestinationPath $tmp -Force; Copy-Item -LiteralPath (Join-Path $tmp 'mediamtx.exe') -Destination $exe -Force; Remove-Item -LiteralPath $tmp -Recurse -Force; Remove-Item -LiteralPath $zip,$sumf -Force -ErrorAction SilentlyContinue }; $t0=(Get-Date).AddSeconds(-2)`;
  const task = `$n='TenisCashCameraAgent'; try { Stop-ScheduledTask -TaskName $n -ErrorAction SilentlyContinue } catch {}; try { Unregister-ScheduledTask -TaskName $n -Confirm:$false -ErrorAction SilentlyContinue } catch {}; $a=New-ScheduledTaskAction -Execute $exe -Argument ('"' + (Join-Path $root 'mediamtx.yml') + '"') -WorkingDirectory $root; $t=New-ScheduledTaskTrigger -AtStartup; $p=New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest; $st=New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries; Register-ScheduledTask -TaskName $n -Action $a -Trigger $t -Principal $p -Settings $st -Force | Out-Null; Start-ScheduledTask -TaskName $n; Start-Sleep 3; $taskState=(Get-ScheduledTask -TaskName $n).State.ToString()`;
  // espera até 90 s por arquivo NOVO (depois de $t0) de cada câmera — arquivo antigo não prova nada
  const want = names.map(x => `'${x}'`).join(',');
  const verify = `$want=@(${want}); $deadline=(Get-Date).AddSeconds(90); do { Start-Sleep 5; $files=@(Get-ChildItem -LiteralPath (Join-Path $root 'recordings') -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTime -ge $t0 -and $_.Length -gt 0 }); $rec=@($files | ForEach-Object { $_.Directory.Name } | Select-Object -Unique); $falta=@($want | Where-Object { $rec -notcontains $_ }) } while($falta.Count -gt 0 -and (Get-Date) -lt $deadline); [pscustomobject]@{task=$taskState;hls=[bool](Get-NetTCPConnection -LocalPort 8888 -State Listen -ErrorAction SilentlyContinue);gravando=$rec;semGravar=$falta;arquivosNovos=$files.Count} | ConvertTo-Json -Compress`;
  return { yml, stream, days, free, names, download, task, verify, inst: `${download}; ${task}; ${verify}` };
}

async function cameraInstall(args) {
  try {
    const prefix = String((args && args.prefix) || '').replace(/[^a-z0-9_]/gi, '').toLowerCase();
    let ips = Array.isArray(args && args.ips) ? args.ips.map(String).filter(x => /^\d+\.\d+\.\d+\.\d+$/.test(x)) : [];
    if (!prefix) return { ok: false, out: 'informe args.prefix (ex.: loja02)' };
    const scan = await cameraScan();
    let info = {}; try { info = JSON.parse(scan.out.trim().split(/\r?\n/).pop()); } catch {}
    if (!ips.length) ips = (info.cameras || []).map(String);
    if (!ips.length) return { ok: false, out: 'nenhuma câmera achada na rede: ' + scan.out.slice(-300) };
    let freeGB = Number(info.freeGB || 0);
    if (!freeGB) { try { const s = fs.statfsSync(path.parse(CAM_ROOT).root); freeGB = Math.round(s.bavail * s.bsize / 1073741824 * 10) / 10; } catch {} }
    const cr = await fetchJson(`${CENTRAL}/api/auth/agent-camera-cred`, { headers: { 'X-Agent-Token': TOKEN } }, 20000);
    if (cr.status !== 200 || !cr.json || !cr.json.user) return { ok: false, out: 'conta das câmeras indisponível no central (rode camera-cred-share na loja de origem)' };
    const b = buildCameraInstall({ prefix, ips, user: cr.json.user, pass: cr.json.pass || '', freeGB });
    fs.mkdirSync(path.join(CAM_ROOT, 'recordings'), { recursive: true });
    fs.writeFileSync(path.join(CAM_ROOT, 'mediamtx.yml'), b.yml);
    // 15 min: download de ~20 MB do GitHub na internet lenta da loja + 90 s de conferência
    const r = await ps(b.inst, 900000);
    const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    let tail = r.out || '';
    for (const secret of [String(cr.json.pass || ''), rtspEnc(cr.json.pass || ''), encodeURIComponent(String(cr.json.pass || ''))]) {
      if (secret.length >= 3) tail = tail.replace(new RegExp(esc(secret), 'g'), '***');
    }
    let res = null; try { res = JSON.parse(tail.trim().split(/\r?\n/).pop()); } catch {}
    const gravando = !!(res && Array.isArray(res.semGravar) && res.semGravar.length === 0 && res.arquivosNovos > 0);
    return { ok: r.ok && gravando, out: `cameras=${ips.join(',')} stream=${b.stream} dias=${b.days} livreGB=${freeGB}${r.ok && !gravando ? ' AVISO: instalou mas nem toda câmera está gravando' : ''}\n` + tail };
  } catch (e) { return { ok: false, out: e.message }; }
}

// ---- CÂMERAS NA NUVEM: ao vivo + gravações vão para o central (qualquer loja) ----
// Mesmo caminho da Loja 05 (infra/live): o ao vivo sai do HLS local do MediaMTX
// (:8888) e as gravações saem da pasta recordings/<prefixo>_cameraN. O central
// só aceita câmera com o prefixo da loja do token, então o instalador procura o
// .env cujo AGENT_TOKEN é da loja pedida. Os scripts rodam como SYSTEM e ficam
// numa pasta só SYSTEM+Administradores (nenhum usuário comum troca o que roda
// como SYSTEM). Scripts só com ASCII e sem crase: o PowerShell 5.1 lê .ps1 sem
// BOM como ANSI.
const FFMPEG_ZIP = 'ffmpeg-master-latest-win64-lgpl.zip';
const FFMPEG_BASE = 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest';

function psq(s) { return String(s).replace(/'/g, "''"); }

const CLOUD_TOKEN_PS = String.raw`
function Get-AgentToken {
    if (-not (Test-Path -LiteralPath $envFile)) { return $null }
    $line = Get-Content -LiteralPath $envFile | Where-Object { $_ -match '^\s*AGENT_TOKEN\s*=' } | Select-Object -First 1
    if (-not $line) { return $null }
    $value = ($line -replace '^\s*AGENT_TOKEN\s*=', '').Trim().Trim('"').Trim("'")
    if ($value.Length -lt 16) { return $null }
    return $value
}
`;

function cloudHeader({ root, envPath, central, logName }) {
  return String.raw`$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}
$root = '` + psq(root) + String.raw`'
$envFile = '` + psq(envPath) + String.raw`'
$central = '` + psq(central) + String.raw`'
$cloud = Join-Path $root 'cloud'
$logFile = Join-Path $cloud '` + logName + String.raw`'
$nl = [string][char]10
function Write-CloudLog([string]$message) {
    $line = '[{0}] {1}' -f (Get-Date).ToUniversalTime().ToString('o'), $message
    try { Add-Content -LiteralPath $logFile -Value $line -Encoding UTF8 } catch {}
    try { if ((Get-Item -LiteralPath $logFile).Length -gt 5MB) { Move-Item -LiteralPath $logFile -Destination ($logFile + '.old') -Force } } catch {}
}
` + CLOUD_TOKEN_PS;
}

function buildCloudLiveScript({ root, envPath, central, cameras }) {
  const cams = cameras.map(c => `'${psq(c)}'`).join(', ');
  return cloudHeader({ root, envPath, central, logName: 'cloud-live.log' }) + String.raw`
$cloudUrl = $central + '/api/auth/agent-camera-live'
$cameras = @(` + cams + String.raw`)
$cacheRoot = Join-Path $cloud 'live'
New-Item -ItemType Directory -Path $cacheRoot -Force | Out-Null
$playlistHashes = @{}
$lastErrors = @{}

function Get-ResponseText($response) {
    if ($response.Content -is [byte[]]) { return [Text.Encoding]::UTF8.GetString($response.Content) }
    return [string]$response.Content
}

function Get-LatestPlaylist([string]$playlistText, [int]$keepCount = 3) {
    $lines = @($playlistText -split '\r?\n')
    $segmentIndexes = @()
    for ($i = 0; $i -lt $lines.Count; $i++) {
        $value = $lines[$i].Trim()
        if ($value -and -not $value.StartsWith('#')) { $segmentIndexes += $i }
    }
    if ($segmentIndexes.Count -le $keepCount) { return $playlistText }
    $originalSequence = 0
    $sequenceLine = @($lines | Where-Object { $_ -match '^#EXT-X-MEDIA-SEQUENCE:(\d+)$' })[0]
    if ($sequenceLine -match '^#EXT-X-MEDIA-SEQUENCE:(\d+)$') { $originalSequence = [int64]$Matches[1] }
    $newSequence = $originalSequence + ($segmentIndexes.Count - $keepCount)
    $result = [Collections.Generic.List[string]]::new()
    $firstSegmentTag = -1
    for ($i = 0; $i -lt $lines.Count; $i++) { if ($lines[$i] -match '^#EXTINF:') { $firstSegmentTag = $i; break } }
    if ($firstSegmentTag -lt 0) { return $playlistText }
    for ($i = 0; $i -lt $firstSegmentTag; $i++) {
        if ($lines[$i] -match '^#EXT-X-MEDIA-SEQUENCE:') { $result.Add('#EXT-X-MEDIA-SEQUENCE:' + $newSequence) } else { $result.Add($lines[$i]) }
    }
    foreach ($uriIndex in @($segmentIndexes | Select-Object -Last $keepCount)) {
        $start = $uriIndex - 1
        while ($start -ge $firstSegmentTag -and $lines[$start].Trim().StartsWith('#')) { $start-- }
        $start++
        for ($i = $start; $i -le $uriIndex; $i++) { $result.Add($lines[$i]) }
    }
    if ($lines -contains '#EXT-X-ENDLIST') { $result.Add('#EXT-X-ENDLIST') }
    return ($result -join $nl) + $nl
}

function Send-LiveFile([string]$token, [string]$camera, [IO.FileInfo]$file) {
    $headers = @{ 'X-Agent-Token' = $token; 'X-Camera-Name' = $camera; 'X-Live-File-Name' = $file.Name }
    Invoke-WebRequest -UseBasicParsing -Uri $cloudUrl -Method Post -Headers $headers -ContentType 'application/octet-stream' -InFile $file.FullName -TimeoutSec 45 | Out-Null
}

function Publish-CameraLive([string]$token, [string]$camera) {
    $cameraDir = Join-Path $cacheRoot $camera
    New-Item -ItemType Directory -Path $cameraDir -Force | Out-Null
    $masterUrl = 'http://127.0.0.1:8888/' + $camera + '/index.m3u8'
    $master = Invoke-WebRequest -UseBasicParsing -Uri $masterUrl -SessionVariable cameraSession -TimeoutSec 15
    $variant = @((Get-ResponseText $master) -split '\r?\n' | Where-Object { $_ -and -not $_.StartsWith('#') })[0]
    if (-not $variant) { throw 'playlist sem variante de video' }
    $variantUrl = [Uri]::new([Uri]$masterUrl, $variant.Trim()).AbsoluteUri
    $media = Invoke-WebRequest -UseBasicParsing -Uri $variantUrl -WebSession $cameraSession -TimeoutSec 15
    $playlistText = Get-LatestPlaylist -playlistText (Get-ResponseText $media) -keepCount 3
    $resourceNames = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    foreach ($line in ($playlistText -split '\r?\n')) {
        $value = $line.Trim()
        if ($value -match '^#EXT-X-MAP:.*URI="([^"]+)"') { [void]$resourceNames.Add($Matches[1]) }
        elseif ($value -and -not $value.StartsWith('#')) { [void]$resourceNames.Add($value) }
    }
    if (-not $resourceNames.Count) { throw 'playlist sem fragmentos' }
    foreach ($resourceName in $resourceNames) {
        $safeName = [IO.Path]::GetFileName(([string]$resourceName -split '\?')[0])
        if ($safeName -notmatch '^[A-Fa-f0-9]+_video\d+_(?:init|seg\d+)\.mp4$') { throw ('nome de fragmento invalido: ' + $safeName) }
        $filePath = Join-Path $cameraDir $safeName
        $sentPath = $filePath + '.sent'
        $refreshInit = $safeName -match '_init\.mp4$' -and (Test-Path -LiteralPath $sentPath) -and (Get-Item -LiteralPath $sentPath).LastWriteTime -lt (Get-Date).AddMinutes(-5)
        if (-not (Test-Path -LiteralPath $sentPath) -or $refreshInit) {
            if (-not (Test-Path -LiteralPath $filePath)) {
                $resourceUrl = [Uri]::new([Uri]$variantUrl, [string]$resourceName).AbsoluteUri
                $tempPath = $filePath + '.tmp'
                Invoke-WebRequest -UseBasicParsing -Uri $resourceUrl -WebSession $cameraSession -OutFile $tempPath -TimeoutSec 30
                Move-Item -LiteralPath $tempPath -Destination $filePath -Force
            }
            Send-LiveFile -token $token -camera $camera -file (Get-Item -LiteralPath $filePath)
            Set-Content -LiteralPath $sentPath -Value (Get-Date).ToUniversalTime().ToString('o') -Encoding ASCII
        }
    }
    $playlistPath = Join-Path $cameraDir 'index.m3u8'
    [IO.File]::WriteAllText($playlistPath, $playlistText, [Text.UTF8Encoding]::new($false))
    $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $playlistPath).Hash
    if ($playlistHashes[$camera] -ne $hash) {
        Send-LiveFile -token $token -camera $camera -file (Get-Item -LiteralPath $playlistPath)
        $playlistHashes[$camera] = $hash
    }
    $cutoff = (Get-Date).AddMinutes(-20)
    Get-ChildItem -LiteralPath $cameraDir -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne 'index.m3u8' -and $_.LastWriteTime -lt $cutoff } | Remove-Item -Force -ErrorAction SilentlyContinue
}

Write-CloudLog ('START cameras=' + ($cameras -join ','))
$token = $null
$tokenAt = [datetime]::MinValue
while ($true) {
    if (-not $token -or ((Get-Date) - $tokenAt).TotalMinutes -gt 5) { $token = Get-AgentToken; $tokenAt = Get-Date }
    if (-not $token) { Write-CloudLog 'SEM_CREDENCIAL'; Start-Sleep -Seconds 30; continue }
    foreach ($camera in $cameras) {
        try {
            Publish-CameraLive -token $token -camera $camera
            if ($lastErrors[$camera]) { Write-CloudLog ('OK camera=' + $camera); $lastErrors[$camera] = $null }
        } catch {
            $message = $_.Exception.Message
            if ($lastErrors[$camera] -ne $message) { Write-CloudLog ('RETRY camera=' + $camera + ' erro=' + $message); $lastErrors[$camera] = $message }
        }
    }
    Start-Sleep -Seconds 1
}
`;
}

function buildCloudUploadScript({ root, envPath, central, prefix }) {
  return cloudHeader({ root, envPath, central, logName: 'cloud-upload.log' }) + String.raw`
$cloudUrl = $central + '/api/auth/agent-camera-segment'
$prefix = '` + psq(prefix) + String.raw`'
$recRoot = Join-Path $root 'recordings'
$stateRoot = Join-Path $cloud 'uploaded'
$partsRoot = Join-Path $cloud 'parts'
$ffmpeg = Join-Path $root 'ffmpeg.exe'
$directLimit = 85MB
$cloudLimit = 90MB
$maxAgeHours = 24
$ffZip = '` + FFMPEG_ZIP + String.raw`'
$ffBase = '` + FFMPEG_BASE + String.raw`'
$script:ffNextTry = [datetime]::MinValue
$script:waitLogged = $false
New-Item -ItemType Directory -Path $stateRoot -Force | Out-Null
New-Item -ItemType Directory -Path $partsRoot -Force | Out-Null

# Segmento do MediaMTX tem 10 min e pode passar do limite do central (90 MB).
# Esses sao cortados em partes de 2 min com o ffmpeg (copia, sem recomprimir).
function Ensure-Ffmpeg {
    if (Test-Path -LiteralPath $ffmpeg) { return $true }
    if ((Get-Date) -lt $script:ffNextTry) { return $false }
    $script:ffNextTry = (Get-Date).AddMinutes(30)
    try {
        $existing = Get-Command ffmpeg.exe -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($existing) { Copy-Item -LiteralPath $existing.Source -Destination $ffmpeg -Force; Write-CloudLog 'FFMPEG copiado do sistema'; return $true }
        $dl = Join-Path $cloud 'ffmpeg_dl'
        if (Test-Path -LiteralPath $dl) { Remove-Item -LiteralPath $dl -Recurse -Force }
        New-Item -ItemType Directory -Path $dl -Force | Out-Null
        $zip = Join-Path $dl $ffZip
        $sums = Join-Path $dl 'checksums.sha256'
        Write-CloudLog 'FFMPEG baixando'
        Invoke-WebRequest -UseBasicParsing -TimeoutSec 3600 -Uri ($ffBase + '/' + $ffZip) -OutFile $zip
        Invoke-WebRequest -UseBasicParsing -TimeoutSec 120 -Uri ($ffBase + '/checksums.sha256') -OutFile $sums
        $line = Get-Content -LiteralPath $sums | Where-Object { $_ -match ('\s' + [regex]::Escape($ffZip) + '$') } | Select-Object -First 1
        if (-not $line) { throw 'checksum oficial do ffmpeg nao encontrado' }
        $expected = ($line -split '\s+')[0].ToLower()
        $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash.ToLower()
        if ($expected -ne $actual) { throw 'checksum do ffmpeg nao confere' }
        $x = Join-Path $dl 'x'
        Expand-Archive -LiteralPath $zip -DestinationPath $x -Force
        $exe = Get-ChildItem -LiteralPath $x -Recurse -File -Filter 'ffmpeg.exe' | Select-Object -First 1
        if (-not $exe) { throw 'ffmpeg.exe nao veio no pacote' }
        Copy-Item -LiteralPath $exe.FullName -Destination $ffmpeg -Force
        Remove-Item -LiteralPath $dl -Recurse -Force -ErrorAction SilentlyContinue
        Write-CloudLog 'FFMPEG pronto'
        return $true
    } catch {
        Write-CloudLog ('FFMPEG falhou: ' + $_.Exception.Message + ' (nova tentativa em 30 min)')
        return $false
    }
}

function Send-Segment([string]$token, [string]$camera, [string]$path, [string]$name) {
    $headers = @{ 'X-Agent-Token' = $token; 'X-Camera-Name' = $camera; 'X-Segment-Name' = $name }
    $lastError = $null
    foreach ($attempt in 1..3) {
        try {
            Invoke-WebRequest -UseBasicParsing -Uri $cloudUrl -Method Post -Headers $headers -ContentType 'application/octet-stream' -InFile $path -TimeoutSec 600 | Out-Null
            return
        } catch { $lastError = $_.Exception.Message; Start-Sleep -Seconds (5 * $attempt) }
    }
    throw $lastError
}

function Send-Recording([string]$token, [IO.FileInfo]$file) {
    $camera = $file.Directory.Name
    if ($file.Length -le $directLimit) {
        Send-Segment -token $token -camera $camera -path $file.FullName -name $file.Name
        Write-CloudLog ('UPLOADED camera=' + $camera + ' arquivo=' + $file.Name + ' bytes=' + $file.Length)
        return $true
    }
    if (-not (Ensure-Ffmpeg)) {
        if (-not $script:waitLogged) { Write-CloudLog 'AGUARDANDO_FFMPEG para segmentos grandes'; $script:waitLogged = $true }
        return $false
    }
    $partDir = Join-Path $partsRoot $camera
    if (Test-Path -LiteralPath $partDir) { Remove-Item -LiteralPath $partDir -Recurse -Force }
    New-Item -ItemType Directory -Path $partDir -Force | Out-Null
    $base = [IO.Path]::GetFileNameWithoutExtension($file.Name)
    $pattern = Join-Path $partDir ($base + '_p%02d.mp4')
    $errFile = Join-Path $cloud 'ffmpeg-split.log'
    $argList = '-hide_banner -loglevel error -y -i "' + $file.FullName + '" -map 0 -c copy -f segment -segment_time 120 -reset_timestamps 1 -segment_format_options movflags=+faststart "' + $pattern + '"'
    $proc = Start-Process -FilePath $ffmpeg -ArgumentList $argList -NoNewWindow -Wait -PassThru -RedirectStandardError $errFile
    if ($proc.ExitCode -ne 0) { throw ('ffmpeg saiu com ' + $proc.ExitCode + ' em ' + $file.Name) }
    $parts = @(Get-ChildItem -LiteralPath $partDir -File -Filter '*.mp4' | Sort-Object Name)
    if (-not $parts.Count) { throw ('ffmpeg nao gerou partes de ' + $file.Name) }
    foreach ($part in $parts) {
        if ($part.Length -gt $cloudLimit) { Write-CloudLog ('LOCAL_ONLY camera=' + $camera + ' arquivo=' + $part.Name + ' bytes=' + $part.Length); continue }
        Send-Segment -token $token -camera $camera -path $part.FullName -name $part.Name
    }
    Remove-Item -LiteralPath $partDir -Recurse -Force -ErrorAction SilentlyContinue
    Write-CloudLog ('UPLOADED camera=' + $camera + ' arquivo=' + $file.Name + ' partes=' + $parts.Count)
    return $true
}

Write-CloudLog ('START prefixo=' + $prefix)
$lastCleanup = [datetime]::MinValue
while ($true) {
    $sleep = 30
    try {
        $token = Get-AgentToken
        if (-not $token) { throw 'credencial do agente nao encontrada' }
        $cutoff = (Get-Date).AddHours(-$maxAgeHours)
        $settled = (Get-Date).AddMinutes(-1)
        $pending = @()
        foreach ($dir in @(Get-ChildItem -LiteralPath $recRoot -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match ('^' + [regex]::Escape($prefix) + '_camera\d+$') })) {
            $files = @(Get-ChildItem -LiteralPath $dir.FullName -File -Filter '*.mp4' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime)
            # o arquivo mais novo de cada camera ainda esta sendo gravado
            if ($files.Count -lt 2) { continue }
            foreach ($file in $files[0..($files.Count - 2)]) {
                if ($file.Length -le 0 -or $file.LastWriteTime -lt $cutoff -or $file.LastWriteTime -gt $settled) { continue }
                if (Test-Path -LiteralPath (Join-Path (Join-Path $stateRoot $dir.Name) ($file.Name + '.ok'))) { continue }
                $pending += $file
            }
        }
        # mais recente primeiro: o que o dono mais procura e o que acabou de acontecer
        foreach ($file in @($pending | Sort-Object LastWriteTime -Descending | Select-Object -First 5)) {
            if (Send-Recording -token $token -file $file) {
                $stateDir = Join-Path $stateRoot $file.Directory.Name
                New-Item -ItemType Directory -Path $stateDir -Force | Out-Null
                Set-Content -LiteralPath (Join-Path $stateDir ($file.Name + '.ok')) -Value (Get-Date).ToUniversalTime().ToString('o') -Encoding ASCII
            }
        }
        if ($pending.Count -gt 5) { $sleep = 2 }
        if (((Get-Date) - $lastCleanup).TotalHours -ge 1) {
            $lastCleanup = Get-Date
            Get-ChildItem -LiteralPath $stateRoot -Recurse -File -Filter '*.ok' -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-3) } | Remove-Item -Force -ErrorAction SilentlyContinue
        }
    } catch {
        Write-CloudLog ('RETRY erro=' + $_.Exception.Message)
        $sleep = 60
    }
    Start-Sleep -Seconds $sleep
}
`;
}

// Monta os 2 scripts e o PowerShell da instalação (puro, testável sem a loja).
function buildCameraCloud({ prefix, cameras, envPath, root = CAM_ROOT, central = CENTRAL }) {
  const live = buildCloudLiveScript({ root, envPath, central, cameras });
  const upload = buildCloudUploadScript({ root, envPath, central, prefix });
  const q = psq(root);
  const want = cameras.map(c => `'${psq(c)}'`).join(',');
  // SIDs (não nomes): Windows em português chama o grupo de "Administradores".
  const install = String.raw`$ErrorActionPreference='Stop'; $root='` + q + String.raw`'; $cloud=Join-Path $root 'cloud'; $rec=Join-Path $root 'recordings'; New-Item -ItemType Directory -Path $cloud -Force | Out-Null; New-Item -ItemType Directory -Path $rec -Force | Out-Null; $acl=@(); $cu=(Get-ScheduledTask -TaskName 'TenisCashCameraAgent' -ErrorAction SilentlyContinue).Principal.UserId; foreach($d in @($rec,$cloud)){ $g=@('*S-1-5-18:(OI)(CI)F','*S-1-5-32-544:(OI)(CI)F'); if($cu -and $cu -notmatch '^(SYSTEM|NT AUTHORITY\\SYSTEM)$'){ $g += ($cu + ':(OI)(CI)M') }; & icacls $d /inheritance:r /grant:r @g /C /Q | Out-Null; $ok=($LASTEXITCODE -eq 0); & icacls (Join-Path $d '*') /reset /T /C /Q | Out-Null; $acl += [pscustomobject]@{pasta=$d;ok=$ok} }; $t0=(Get-Date).AddSeconds(-2); $p=New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest; $tr=New-ScheduledTaskTrigger -AtStartup; $st=New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew; foreach($x in @(@('TenisCashCameraCloudLive','cloud-live.ps1'),@('TenisCashCameraCloudUpload','cloud-upload.ps1'))){ $n=$x[0]; try { Stop-ScheduledTask -TaskName $n -ErrorAction SilentlyContinue } catch {}; try { Unregister-ScheduledTask -TaskName $n -Confirm:$false -ErrorAction SilentlyContinue } catch {}; $a=New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $cloud $x[1]) + '"') -WorkingDirectory $cloud; Register-ScheduledTask -TaskName $n -Action $a -Trigger $tr -Principal $p -Settings $st -Force | Out-Null; Start-ScheduledTask -TaskName $n }; $want=@(` + want + String.raw`); $deadline=(Get-Date).AddSeconds(75); do { Start-Sleep 5; $ok=@($want | Where-Object { $f=Join-Path (Join-Path (Join-Path $cloud 'live') $_) 'index.m3u8'; (Test-Path -LiteralPath $f) -and (Get-Item -LiteralPath $f).LastWriteTime -ge $t0 }); $falta=@($want | Where-Object { $ok -notcontains $_ }) } while($falta.Count -gt 0 -and (Get-Date) -lt $deadline); $lg=Join-Path $cloud 'cloud-live.log'; $tail=if(Test-Path -LiteralPath $lg){ (Get-Content -LiteralPath $lg -Tail 4) -join ' | ' }else{''}; [pscustomobject]@{live=(Get-ScheduledTask -TaskName 'TenisCashCameraCloudLive').State.ToString();upload=(Get-ScheduledTask -TaskName 'TenisCashCameraCloudUpload').State.ToString();aoVivoNaNuvem=$ok;semAoVivo=$falta;ffmpeg=(Test-Path -LiteralPath (Join-Path $root 'ffmpeg.exe'));acl=$acl;log=$tail} | ConvertTo-Json -Depth 4 -Compress`;
  return { live, upload, install };
}

// Lista os .env candidatos: o do supervisor + a pasta de cada tarefa TenisCash*.
async function agentEnvCandidates() {
  const r = await ps(`Get-ScheduledTask -TaskName 'TenisCash*' -ErrorAction SilentlyContinue | ForEach-Object { $_.Actions | Select-Object -First 1 } | Where-Object { $_.WorkingDirectory } | ForEach-Object { $_.WorkingDirectory }`, 30000);
  const dirs = [__dirname, ...String(r.out || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean)];
  const out = []; const seen = new Set();
  for (const d of dirs) {
    const f = path.join(d, '.env');
    if (seen.has(f.toLowerCase())) continue; seen.add(f.toLowerCase());
    let env; try { env = fs.readFileSync(f, 'utf8'); } catch { continue; }
    const m = env.match(/^\s*AGENT_TOKEN\s*=\s*(.*)$/m);
    const tok = m ? m[1].trim().replace(/^["']|["']$/g, '') : '';
    if (tok.length >= 16) out.push({ envPath: f, token: tok });
  }
  return out;
}

// O central confere token → loja → prefixo da câmera → nome do arquivo, nessa
// ordem. Um nome de arquivo inválido de propósito separa as três respostas sem
// gravar nada: 401 = token ruim, "câmera inválida" = token de outra loja.
async function tokenServesPrefix(token, prefix) {
  try {
    const r = await fetch(`${CENTRAL}/api/auth/agent-camera-live`, { method: 'POST', headers: { 'X-Agent-Token': token, 'X-Camera-Name': `${prefix}_camera1`, 'X-Live-File-Name': 'teste-de-loja.txt', 'Content-Type': 'application/octet-stream' }, body: '' });
    const t = await r.text();
    return r.status === 400 && /HLS/i.test(t);
  } catch { return false; }
}

async function cameraCloudInstall(args) {
  let secrets = [];
  const mask = (s) => { let o = String(s || ''); for (const x of secrets) if (x && x.length >= 8) o = o.split(x).join('***'); return o; };
  try {
    let prefix = String((args && args.prefix) || '').replace(/[^a-z0-9_]/gi, '').toLowerCase();
    const store = String((args && args.store) || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!prefix && /^LOJA\d{2}$/.test(store)) prefix = store.toLowerCase();
    if (!/^loja\d{2}$/.test(prefix)) return { ok: false, out: 'informe args.prefix (ex.: loja02)' };
    if (store && store.toLowerCase() !== prefix) return { ok: false, out: `prefixo ${prefix} não é da loja ${store}` };
    let yml = '';
    try { yml = fs.readFileSync(path.join(CAM_ROOT, 'mediamtx.yml'), 'utf8'); } catch { return { ok: false, out: 'mediamtx.yml não encontrado: rode camera-install antes' }; }
    const cameras = [...new Set([...yml.matchAll(new RegExp(`^\\s+(${prefix}_camera\\d+):\\s*$`, 'gm'))].map(m => m[1]))]
      .sort((a, b) => Number(a.split('camera')[1]) - Number(b.split('camera')[1]));
    if (!cameras.length) return { ok: false, out: `nenhuma câmera ${prefix}_cameraN no mediamtx.yml` };
    const cands = await agentEnvCandidates();
    secrets = cands.map(c => c.token);
    let chosen = null;
    for (const c of cands) { if (await tokenServesPrefix(c.token, prefix)) { chosen = c; break; } }
    if (!chosen) return { ok: false, out: `nenhum AGENT_TOKEN desta máquina é aceito pelo central para ${prefix.toUpperCase()} (${cands.length} .env conferidos)` };
    const b = buildCameraCloud({ prefix, cameras, envPath: chosen.envPath });
    const cloudDir = path.join(CAM_ROOT, 'cloud');
    fs.mkdirSync(cloudDir, { recursive: true });
    fs.writeFileSync(path.join(cloudDir, 'cloud-live.ps1'), b.live, 'ascii');
    fs.writeFileSync(path.join(cloudDir, 'cloud-upload.ps1'), b.upload, 'ascii');
    const r = await ps(b.install, 240000);
    const tail = mask(r.out || '');
    let res = null; try { res = JSON.parse(tail.trim().split(/\r?\n/).pop()); } catch {}
    const live = !!(res && Array.isArray(res.semAoVivo) && res.semAoVivo.length === 0);
    return { ok: r.ok && live, out: `cameras=${cameras.join(',')} credencial=${path.dirname(chosen.envPath)}${r.ok && !live ? ' AVISO: instalou mas nem toda câmera chegou ao vivo na nuvem' : ''}\n` + tail };
  } catch (e) { return { ok: false, out: mask(e.message) }; }
}

// ---- ACESSO REMOTO (RustDesk, código aberto): o "AnyDesk nosso" ----
// Instala o RustDesk como serviço, com senha permanente gerada aqui (aleatória,
// por máquina) e só repassada ao central (cifrada lá). Ninguém na loja precisa
// aceitar. Instalador oficial com versão fixa e sha256 conferido (do asset
// oficial do GitHub). Senha nunca vai para log nem para saída de comando.
const RUSTDESK_VERSION = '1.5.5';
const RUSTDESK_ASSET = `rustdesk-${RUSTDESK_VERSION}-x86_64.exe`;
const RUSTDESK_URL = `https://github.com/rustdesk/rustdesk/releases/download/${RUSTDESK_VERSION}/${RUSTDESK_ASSET}`;
const RUSTDESK_SHA256 = '24102101febd3cecd44a31b015c36221bb21bd5369a580435252b43353888cd9';
const RUSTDESK_DIR = process.env.RUSTDESK_DIR || 'C:\\TenisCash\\RustDesk';

// Executa um .ps1 (com variáveis de ambiente extras: a senha vai por env, não pela linha de comando).
function psFile(file, timeoutMs = 120000, extraEnv = {}) {
  return new Promise((resolve) => {
    execFile('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file],
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, ...extraEnv } },
      (err, stdout, stderr) => resolve({ ok: !err, out: ((stdout || '') + (stderr || '')).slice(-4000) }));
  });
}

function rustdeskPassword() {
  // só letras e números (sem aspas/espaços que quebrem a linha de comando do RustDesk)
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const b = require('node:crypto').randomBytes(20);
  let s = ''; for (const x of b) s += abc[x % abc.length];
  return s;
}

// Script do ensure (puro, testável sem a loja). Só ASCII: o PS 5.1 lê .ps1 sem BOM como ANSI.
// Senha em $env:RD_PW (vazia = não mexe na senha). Servidor próprio em $env:RD_SERVER/$env:RD_KEY.
function buildRustdeskEnsure({ dir = RUSTDESK_DIR, url = RUSTDESK_URL, sha256 = RUSTDESK_SHA256, asset = RUSTDESK_ASSET, downloadOnly = false } = {}) {
  return String.raw`$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}
$dir = '` + psq(dir) + String.raw`'
$url = '` + psq(url) + String.raw`'
$want = '` + psq(sha256.toLowerCase()) + String.raw`'
$setup = Join-Path $dir '` + psq(asset) + String.raw`'
$exe = Join-Path $env:ProgramFiles 'RustDesk\rustdesk.exe'
$steps = @()
New-Item -ItemType Directory -Path $dir -Force | Out-Null
function Get-Setup {
    if (Test-Path -LiteralPath $setup) {
        if ((Get-FileHash -Algorithm SHA256 -LiteralPath $setup).Hash.ToLower() -eq $want) { return }
        Remove-Item -LiteralPath $setup -Force
    }
    $tmp = $setup + '.part'
    Invoke-WebRequest -UseBasicParsing -TimeoutSec 900 -Uri $url -OutFile $tmp
    $got = (Get-FileHash -Algorithm SHA256 -LiteralPath $tmp).Hash.ToLower()
    if ($got -ne $want) { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue; throw ('sha256 do instalador RustDesk nao confere: ' + $got) }
    Move-Item -LiteralPath $tmp -Destination $setup -Force
}
Get-Setup
$steps += 'instalador conferido'
if ('` + (downloadOnly ? '1' : '0') + String.raw`' -eq '1') { [pscustomobject]@{ downloadOk = $true; sha256 = $want; steps = $steps } | ConvertTo-Json -Compress; return }
if (-not (Test-Path -LiteralPath $exe)) {
    Start-Process -FilePath $setup -ArgumentList '--silent-install' -WindowStyle Hidden | Out-Null
    $deadline = (Get-Date).AddSeconds(240)
    do { Start-Sleep 5; $svc = Get-Service -Name 'RustDesk' -ErrorAction SilentlyContinue } while ((-not $svc -or -not (Test-Path -LiteralPath $exe)) -and (Get-Date) -lt $deadline)
    if (-not (Test-Path -LiteralPath $exe)) { throw 'RustDesk nao instalou (rustdesk.exe ausente depois de 4 min)' }
    $steps += 'instalado'
}
$svc = Get-Service -Name 'RustDesk' -ErrorAction SilentlyContinue
if (-not $svc) { & $exe --install-service | Out-Null; Start-Sleep 8; $svc = Get-Service -Name 'RustDesk' -ErrorAction SilentlyContinue }
if (-not $svc) { throw 'servico RustDesk nao existe' }
try { Set-Service -Name 'RustDesk' -StartupType Automatic } catch {}
if ($svc.Status -ne 'Running') { Start-Service -Name 'RustDesk'; Start-Sleep 5; $steps += 'servico ligado' }
if ($env:RD_SERVER) {
    & $exe --option custom-rendezvous-server $env:RD_SERVER | Out-Null
    if ($env:RD_KEY) { & $exe --option key $env:RD_KEY | Out-Null }
    $steps += 'servidor proprio aplicado'
}
& $exe --option verification-method use-permanent-password | Out-Null
& $exe --option approve-mode password | Out-Null
$pwSet = $false
if ($env:RD_PW) { & $exe --password $env:RD_PW | Out-Null; $pwSet = $true; $steps += 'senha permanente gravada' }
$id = ''
for ($i = 0; $i -lt 12 -and -not $id; $i++) {
    $raw = (& $exe --get-id | Out-String).Trim()
    if ($raw -match '^[A-Za-z0-9_-]{3,32}$') { $id = $raw } else { Start-Sleep 5 }
}
$svc = Get-Service -Name 'RustDesk' -ErrorAction SilentlyContinue
[pscustomobject]@{ installed = (Test-Path -LiteralPath $exe); service = if ($svc) { $svc.Status.ToString() } else { $null }; id = $id; pwSet = $pwSet; steps = $steps } | ConvertTo-Json -Compress
`;
}

let _rustdeskBusy = false;
let _rustdeskOk = false;
async function rustdeskEnsure(args = {}) {
  if (_rustdeskBusy) return { ok: false, out: 'instalação do RustDesk já em andamento' };
  _rustdeskBusy = true;
  let pw = '';
  const mask = (s) => (pw ? String(s || '').split(pw).join('***') : String(s || ''));
  try {
    const cfg = await fetchJson(`${CENTRAL}/api/auth/agent-rustdesk-config?host=${encodeURIComponent(HOST)}`, { headers: { 'X-Agent-Token': TOKEN } }, 20000);
    if (cfg.status !== 200 || !cfg.json) return { ok: false, out: 'central indisponível para o RustDesk (HTTP ' + cfg.status + ')' };
    // senha nova se: RustDesk ainda não instalado aqui, o central não tem a desta máquina, ou o dono pediu troca
    const installed = fs.existsSync(path.join(process.env.ProgramFiles || 'C:\\Program Files', 'RustDesk', 'rustdesk.exe'));
    if (!installed || !cfg.json.hasPassword || (args && args.resetPassword === true)) pw = rustdeskPassword();
    fs.mkdirSync(RUSTDESK_DIR, { recursive: true });
    const file = path.join(RUSTDESK_DIR, 'ensure-rustdesk.ps1');
    fs.writeFileSync(file, buildRustdeskEnsure(), 'ascii');
    const r = await psFile(file, 900000, { RD_PW: pw, RD_SERVER: cfg.json.server || '', RD_KEY: cfg.json.key || '' });
    const out = mask(r.out);
    let res = null; try { res = JSON.parse(out.trim().split(/\r?\n/).pop()); } catch {}
    if (!r.ok || !res || !res.installed) return { ok: false, out: 'RustDesk não ficou instalado:\n' + out };
    const body = { host: HOST, id: res.id || null, service: res.service || null, version: RUSTDESK_VERSION };
    if (pw && res.pwSet) body.password = pw;
    const post = await fetchJson(`${CENTRAL}/api/auth/agent-rustdesk`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Agent-Token': TOKEN }, body: JSON.stringify(body) }, 20000);
    const ok = post.status === 200 && !!res.id && res.service === 'Running';
    _rustdeskOk = ok;
    return { ok, out: `RustDesk ${RUSTDESK_VERSION} id=${res.id || '?'} servico=${res.service || '?'} senha=${body.password ? 'nova (no central)' : (cfg.json.hasPassword ? 'já no central' : 'não gravada')} servidor=${cfg.json.server || 'público'} central=HTTP ${post.status}\n` + mask(JSON.stringify(res.steps || [])) };
  } catch (e) { return { ok: false, out: mask(e.message) }; }
  finally { _rustdeskBusy = false; }
}

// ---- camera-pull: puxa um trecho EXATO da gravação local (playback do MediaMTX)
// e manda pro central, sem esperar a fila do envio contínuo (que vai do mais novo
// pro mais velho). Uso: furto/ocorrência. args { camera:'loja02_camera1',
// start:'2026-12-22T21:55:00-03:00', seconds: 480 }. Corta em pedaços de 2 min.
const PLAYBACK_URL = process.env.CAMERA_PLAYBACK_URL || 'http://127.0.0.1:9996';
async function cameraPull(args) {
  try {
    const camera = String((args && args.camera) || '').toLowerCase();
    if (!/^loja\d{2}_camera\d+$/.test(camera)) return { ok: false, out: 'informe args.camera (ex.: loja02_camera1)' };
    const t0 = new Date(String((args && args.start) || ''));
    if (isNaN(t0.getTime())) return { ok: false, out: 'informe args.start (data ISO com fuso)' };
    const total = Math.min(Math.max(parseInt((args && args.seconds) || '300', 10) || 300, 10), 1800);
    const out = [];
    let okCount = 0;
    for (let off = 0; off < total; off += 120) {
      const dur = Math.min(120, total - off);
      const st = new Date(t0.getTime() + off * 1000);
      const url = `${PLAYBACK_URL}/get?path=${encodeURIComponent(camera)}&start=${encodeURIComponent(st.toISOString())}&duration=${dur}s&format=mp4`;
      let buf;
      try {
        const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 120000);
        try {
          const r = await fetch(url, { signal: ctrl.signal });
          if (!r.ok) { out.push(`${st.toISOString()} sem gravação (HTTP ${r.status} ${(await r.text().catch(() => '')).slice(0, 160)})`); continue; }
          buf = Buffer.from(await r.arrayBuffer());
        } finally { clearTimeout(t); }
      } catch (e) { out.push(`${st.toISOString()} playback falhou: ${e.message}`); continue; }
      if (!buf.length) { out.push(`${st.toISOString()} vazio`); continue; }
      const name = 'pull_' + st.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z') + '_' + dur + 's.mp4';
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 300000);
      try {
        const r = await fetch(`${CENTRAL}/api/auth/agent-camera-segment`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream', 'X-Agent-Token': TOKEN, 'X-Camera-Name': camera, 'X-Segment-Name': name },
          body: buf, signal: ctrl.signal,
        });
        if (r.ok) okCount++;
        out.push(`${name} ${(buf.length / 1e6).toFixed(1)}MB ${r.ok ? 'enviado' : 'HTTP ' + r.status + ' ' + (await r.text()).slice(0, 120)}`);
      } catch (e) { out.push(`${name} envio falhou: ${e.message}`); }
      finally { clearTimeout(t); }
    }
    return { ok: okCount > 0, out: `${camera}: ${okCount} pedaço(s) enviados\n` + out.join('\n') };
  } catch (e) { return { ok: false, out: e.message }; }
}

// ---- camera-diag: prova por câmera que a gravação LÊ (não só que o arquivo existe).
// Para cada câmera: o que o playback do MediaMTX lista, os arquivos na pasta e um
// teste de leitura de 10 s do trecho mais recente. Mais o fim do log do MediaMTX.
async function cameraDiag() {
  const out = [];
  try {
    const recRoot = path.join(CAM_ROOT, 'recordings');
    let dirs = [];
    try { dirs = fs.readdirSync(recRoot).filter(d => /^loja\d{2}_camera\d+$/.test(d)).sort(); } catch (e) { out.push('sem pasta recordings: ' + e.message); }
    for (const cam of dirs) {
      const line = [cam];
      try {
        const files = [];
        const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const fp = path.join(d, f.name); if (f.isDirectory()) walk(fp); else if (f.name.endsWith('.mp4')) { const st = fs.statSync(fp); files.push({ n: f.name, s: st.size, m: st.mtimeMs }); } } };
        walk(path.join(recRoot, cam));
        files.sort((a, b) => a.m - b.m);
        const tot = files.reduce((a, f) => a + f.s, 0);
        line.push(`arquivos=${files.length} ${(tot / 1e9).toFixed(1)}GB` + (files.length ? ` de ${new Date(files[0].m).toISOString()} a ${new Date(files[files.length - 1].m).toISOString()} ultimo=${files[files.length - 1].n} ${(files[files.length - 1].s / 1e6).toFixed(1)}MB` : ''));
      } catch (e) { line.push('pasta: ' + e.message); }
      try {
        const r = await fetch(`${PLAYBACK_URL}/list?path=${encodeURIComponent(cam)}`);
        const t = await r.text();
        line.push(`list HTTP ${r.status} ${t.slice(0, 220)}`);
        if (r.ok) {
          let arr = []; try { arr = JSON.parse(t); } catch {}
          const last = arr[arr.length - 1];
          if (last && last.start) {
            const st = new Date(new Date(last.start).getTime() + Math.max(0, (last.duration || 20) - 20) * 1000);
            const g = await fetch(`${PLAYBACK_URL}/get?path=${encodeURIComponent(cam)}&start=${encodeURIComponent(st.toISOString())}&duration=10s&format=mp4`);
            const b = g.ok ? Buffer.from(await g.arrayBuffer()) : null;
            line.push(`leitura10s HTTP ${g.status} ${b ? (b.length / 1e3).toFixed(0) + 'KB' : (await g.text().catch(() => '')).slice(0, 160)}`);
          }
        }
      } catch (e) { line.push('playback: ' + e.message); }
      out.push(line.join(' | '));
    }
    try { const lg = fs.readFileSync(path.join(CAM_ROOT, 'mediamtx.log'), 'utf8').split(/\r?\n/).filter(l => /ERR|WAR|camera[2-5]/i.test(l)).slice(-25); out.push('LOG:\n' + lg.join('\n')); } catch (e) { out.push('log: ' + e.message); }
    try { const y = fs.readFileSync(path.join(CAM_ROOT, 'mediamtx.yml'), 'utf8').split(/\r?\n/).filter(l => /record|playback|stream|camera\d|source/i.test(l)).map(l => l.replace(/\/\/[^@\s]*@/, '//***@')); out.push('YML:\n' + y.join('\n')); } catch (e) { out.push('yml: ' + e.message); }
    return { ok: true, out: out.join('\n') };
  } catch (e) { return { ok: false, out: e.message + '\n' + out.join('\n') }; }
}

// ---- camera-file-pull: manda os ARQUIVOS de gravação (segmentos de 10 min do
// MediaMTX) de uma janela de horário, lidos direto do disco pelo supervisor
// (SYSTEM). Não depende do playback: serve mesmo quando o leitor não abre o
// arquivo. args { camera, from:'2026-12-22T21:45:00-03:00', to:'...' }.
async function cameraFilePull(args) {
  try {
    const camera = String((args && args.camera) || '').toLowerCase();
    if (!/^loja\d{2}_camera\d+$/.test(camera)) return { ok: false, out: 'informe args.camera' };
    const from = new Date(String((args && args.from) || '')), to = new Date(String((args && args.to) || ''));
    if (isNaN(from) || isNaN(to) || to <= from || to - from > 3 * 3600e3) return { ok: false, out: 'informe args.from/args.to (máx 3 h)' };
    const dir = path.join(CAM_ROOT, 'recordings', camera);
    const all = [];
    const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const fp = path.join(d, f.name); if (f.isDirectory()) walk(fp); else { const m = f.name.match(/^(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})/); if (m && f.name.endsWith('.mp4')) all.push({ fp, name: f.name, start: new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) }); } } };
    walk(dir);
    all.sort((a, b) => a.start - b.start);
    const pick = all.filter((f, i) => { const next = all[i + 1]; const end = next ? next.start : new Date(f.start.getTime() + 15 * 60e3); return f.start < to && end > from; });
    if (!pick.length) return { ok: false, out: `${camera}: nenhum arquivo na janela (${all.length} arquivos na pasta, de ${all[0] ? all[0].name : '-'} a ${all.length ? all[all.length - 1].name : '-'})` };
    const out = []; let okCount = 0;
    for (const f of pick) {
      const size = fs.statSync(f.fp).size;
      if (size > 88 * 1024 * 1024) { out.push(`${f.name} ${(size / 1e6).toFixed(0)}MB acima do limite`); continue; }
      const buf = fs.readFileSync(f.fp);
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 600000);
      try {
        const r = await fetch(`${CENTRAL}/api/auth/agent-camera-segment`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Agent-Token': TOKEN, 'X-Camera-Name': camera, 'X-Segment-Name': 'file_' + f.name }, body: buf, signal: ctrl.signal });
        if (r.ok) okCount++;
        out.push(`${f.name} ${(size / 1e6).toFixed(1)}MB ${r.ok ? 'enviado' : 'HTTP ' + r.status + ' ' + (await r.text()).slice(0, 100)}`);
      } catch (e) { out.push(`${f.name} envio falhou: ${e.message}`); }
      finally { clearTimeout(t); }
    }
    return { ok: okCount > 0, out: `${camera}: ${okCount}/${pick.length} arquivo(s) enviados\n` + out.join('\n') };
  } catch (e) { return { ok: false, out: e.message }; }
}

// ---- camera-acl-fix: a trava da 1.9 rodou icacls com (OI)(CI) e /T também nos
// ARQUIVOS: arquivo não aceita herança, ficou com a lista de acesso vazia e nem o
// SYSTEM nem o MediaMTX abrem. Aqui: Administradores viram donos, a pasta fica só
// com SYSTEM + Administradores + a conta que roda o MediaMTX, e cada arquivo volta
// a herdar da pasta. Funcionário comum continua sem acesso.
const CAMERA_ACL_PS = String.raw`$out=@(); $cu=(Get-ScheduledTask -TaskName 'TenisCashCameraAgent' -ErrorAction SilentlyContinue).Principal.UserId; foreach($d in @('C:\TenisCash\CameraAgent\recordings','C:\TenisCash\CameraAgent\cloud')){ if(-not (Test-Path -LiteralPath $d)){ continue }; & takeown /F $d /R /A /D S 2>&1 | Out-Null; if($LASTEXITCODE -ne 0){ & takeown /F $d /R /A /D Y 2>&1 | Out-Null }; $t=$LASTEXITCODE; $g=@('*S-1-5-18:(OI)(CI)F','*S-1-5-32-544:(OI)(CI)F'); if($cu -and $cu -notmatch 'SYSTEM$'){ $g += ($cu + ':(OI)(CI)M') }; & icacls $d /inheritance:r /grant:r @g /C /Q | Out-Null; $a=$LASTEXITCODE; & icacls (Join-Path $d '*') /reset /T /C /Q | Out-Null; $b=$LASTEXITCODE; $out += [pscustomobject]@{pasta=$d;takeown=$t;pasta_acl=$a;arquivos=$b;contaCamera=$cu} }; $out | ConvertTo-Json -Compress`;
async function cameraAclFix() { return ps(CAMERA_ACL_PS, 600000); }

async function executeCommand(cmd) {
  const type = String(cmd.type || '').trim();
  log('CMD recebido:', type, cmd.id || '');
  switch (type) {
    case 'restart-agent': return restartAgent();
    case 'update-agent': { const u = await runUpdater(); return u; }
    case 'update-supervisor': return updateSupervisor();
    case 'tailscale-up': return ps('tailscale up --timeout=30s');
    case 'funnel-up': return ps(`tailscale funnel --bg ${AGENT_PORT}`);
    case 'get-health': { const h = await checkAgent(); return { ok: h.healthy, out: JSON.stringify(h) }; }
    case 'get-log': { try { const a = fs.readFileSync(path.join(__dirname, 'agent.log'), 'utf8'); return { ok: true, out: a.slice(-3500) }; } catch (e) { return { ok: false, out: e.message }; } }
    case 'camera-status': return cameraStatus();
    case 'restart-cameras': return restartCameras();
    case 'capture-list': return captureList(cmd.args);
    case 'capture-pull': return capturePull(cmd.args);
    case 'agents-status': return storeAgentsStatus();
    case 'start-store-agents': return startStoreAgents();
    case 'camera-cred-share': return cameraCredShare();
    case 'camera-scan': return cameraScan();
    case 'camera-install': return cameraInstall(cmd.args);
    case 'camera-cloud-install': return cameraCloudInstall(cmd.args);
    case 'rustdesk-install': return rustdeskEnsure(cmd.args || {});
    case 'camera-pull': return cameraPull(cmd.args);
    case 'camera-diag': return cameraDiag();
    case 'camera-file-pull': return cameraFilePull(cmd.args);
    case 'camera-acl-fix': return cameraAclFix();
    case 'ping': return { ok: true, out: 'pong ' + VERSION };
    default: return { ok: false, out: 'comando desconhecido: ' + type };
  }
}

// ---- loop principal ----
let consecutiveFails = 0;
let lastRestart = 0;
// Auto-cura do TÚNEL público (Tailscale Funnel). A internet instável das lojas derruba o
// funnel; sem isso ele só voltava com comando manual/AnyDesk. Re-afirmar periodicamente
// (idempotente) faz o túnel subir SOZINHO quando a internet volta — 100% remoto.
let funnelTicks = 0;
let storeAgentTicks = 0;
const FUNNEL_EVERY = parseInt(process.env.SUPERVISOR_FUNNEL_EVERY || '7', 10); // ~7*45s ≈ 5min
const RUSTDESK_AUTO = process.env.RUSTDESK_AUTO !== '0';
const RUSTDESK_EVERY = 40; // ~40*45s = 30 min
let rustdeskTicks = 0;

// Tarefa independente do Windows (TenisCashVigia, SYSTEM, a cada 5 min e no boot):
// liga o supervisor e o gravador de câmeras se algum estiver parado. Não depende
// deste processo estar vivo: é o que religa tudo quando ele cai.
function vigiaBody() {
  const dir = __dirname.replace(/'/g, "''");
  const nodeExe = process.execPath.replace(/'/g, "''");
  return [
    "$ErrorActionPreference='SilentlyContinue'",
    "$sup = Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'supervisor\\.js' }",
    "if(-not $sup){ Start-ScheduledTask -TaskName '" + SUPERVISOR_TASK + "'; Start-Sleep -Seconds 20; $sup = Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'supervisor\\.js' }; if(-not $sup){ Start-Process -FilePath '" + nodeExe + "' -ArgumentList 'supervisor.js' -WorkingDirectory '" + dir + "' -WindowStyle Hidden } }",
    // Wi-Fi das câmeras: se a máquina saiu da rede delas, reconecta sozinha (perfil já salvo no Windows).
    "$wifi = '" + String(process.env.CAMERA_WIFI || 'SPORTS&TENNIS').replace(/'/g, "''") + "'",
    "$naRede = Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -like '" + String(process.env.CAMERA_NET || '192.168.0.').replace(/'/g, "''") + "*' }",
    "if(-not $naRede){ $perfis = (netsh wlan show profiles) -join ' '; if($perfis -match [regex]::Escape($wifi)){ netsh wlan set profileparameter name=\"$wifi\" connectionmode=auto | Out-Null; netsh wlan connect name=\"$wifi\" | Out-Null } }",
    "foreach($n in @('TenisCashCameraAgent')){ $t = Get-ScheduledTask -TaskName $n; if($t -and $t.State -ne 'Running'){ Start-ScheduledTask -TaskName $n } }",
    // Máquina nunca dorme na tomada: computador em suspensão para de gravar e sai da rede
    // (23/12/2026 a Bessa ficou um dia inteiro sem gravar e sem acesso remoto).
    "powercfg /change standby-timeout-ac 0 | Out-Null; powercfg /change hibernate-timeout-ac 0 | Out-Null; powercfg /change disk-timeout-ac 0 | Out-Null; powercfg /hibernate off | Out-Null",
    // Gravação travada: a tarefa diz Running mas alguma câmera não grava arquivo novo há 15 min
    // -> religa o gravador (no máximo 1 vez a cada 15 min, marcador em vigia-camera.txt).
    // Pasta sem arquivo nas últimas 24 h é câmera retirada: não conta.
    "$recRoot = '" + String(CAM_ROOT).replace(/'/g, "''") + "\\recordings'",
    "if(Test-Path -LiteralPath $recRoot){ $paradas = @(); foreach($d in (Get-ChildItem -LiteralPath $recRoot -Directory)){ $u = Get-ChildItem -LiteralPath $d.FullName -Filter '*.mp4' -File -Recurse | Sort-Object LastWriteTime -Descending | Select-Object -First 1; if($u -and $u.LastWriteTime -lt (Get-Date).AddMinutes(-15) -and $u.LastWriteTime -gt (Get-Date).AddHours(-24)){ $paradas += $d.Name } }; $marca = Join-Path '" + __dirname.replace(/'/g, "''") + "' 'vigia-camera.txt'; $ult = if(Test-Path -LiteralPath $marca){ (Get-Item -LiteralPath $marca).LastWriteTime }else{ [datetime]::MinValue }; if($paradas.Count -gt 0 -and $ult -lt (Get-Date).AddMinutes(-15)){ Stop-ScheduledTask -TaskName 'TenisCashCameraAgent'; Start-Sleep -Seconds 3; Start-ScheduledTask -TaskName 'TenisCashCameraAgent'; ((Get-Date).ToString('o') + ' religou gravador; paradas: ' + ($paradas -join ',')) | Add-Content -LiteralPath $marca } }",
    // Acesso remoto (RustDesk): serviço parado volta sozinho.
    "$rd = Get-Service -Name 'RustDesk'; if($rd -and $rd.Status -ne 'Running'){ Set-Service -Name 'RustDesk' -StartupType Automatic; Start-Service -Name 'RustDesk' }",
  ].join("\r\n");
}
function ensureVigiaTask() {
  const vigia = path.join(__dirname, 'vigia.ps1');
  const body = vigiaBody();
  try { fs.writeFileSync(vigia, body, 'utf8'); } catch (e) { log('vigia: não gravou script:', e.message); return; }
  const v = vigia.replace(/'/g, "''");
  const reg = "$a = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"" + v + "\"'; " +
    "$t1 = New-ScheduledTaskTrigger -AtStartup; $t2 = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5); " +
    "$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 3) -MultipleInstances IgnoreNew; " +
    "$p = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest; " +
    "Register-ScheduledTask -TaskName 'TenisCashVigia' -Action $a -Trigger @($t1,$t2) -Settings $s -Principal $p -Force | Out-Null; 'ok'";
  ps(reg, 60000).then((r) => log('vigia (tarefa TenisCashVigia):', (r.out || '').trim().slice(0, 200) || (r.ok ? 'ok' : 'falhou'))).catch(() => {});
}

async function tick() {
  // 1) watchdog
  const h = await checkAgent();
  if (h.healthy) { consecutiveFails = 0; }
  else {
    consecutiveFails++;
    log(`agente NÃO saudável (${consecutiveFails}x)`);
    // 2 falhas seguidas + no máximo 1 religada a cada 3 min = sem tempestade de restart
    if (consecutiveFails >= 2 && (Date.now() - lastRestart) > 180000) {
      lastRestart = Date.now();
      const r = await restartAgent();
      log('WATCHDOG religou:', r.out);
      consecutiveFails = 0;
    }
  }

  // 1b) auto-cura do TÚNEL: re-afirma o Tailscale + Funnel periodicamente (idempotente).
  // Se a internet da loja caiu e voltou, o túnel público volta SOZINHO — sem AnyDesk.
  funnelTicks++;
  if (funnelTicks >= FUNNEL_EVERY) {
    funnelTicks = 0;
    try { await ps('tailscale up --timeout=15s'); } catch { /* ignore */ }
    try { const r = await ps(`tailscale funnel --bg ${AGENT_PORT}`); log('funnel re-afirmado', (r.out || '').replace(/\s+/g, ' ').slice(0, 80)); } catch (e) { log('funnel re-afirmar falhou:', e.message); }
  }

  // 1c) auto-cura dos OUTROS agentes de loja desta máquina (a cada ~5 min)
  storeAgentTicks++;
  if (storeAgentTicks >= FUNNEL_EVERY) {
    storeAgentTicks = 0;
    try {
      const r = await ps(`foreach($t in (Get-ScheduledTask -TaskName 'TenisCashAgent-*' -ErrorAction SilentlyContinue)){ if($t.State -ne 'Running'){ try { Start-ScheduledTask -TaskName $t.TaskName -ErrorAction Stop; 'religou ' + $t.TaskName } catch { 'falhou ' + $t.TaskName } } }`, 30000);
      const o = (r.out || '').trim(); if (o) log('WATCHDOG agentes de loja:', o.replace(/\s+/g, ' ').slice(0, 200));
    } catch (e) { log('WATCHDOG agentes de loja erro:', e.message); }
  }

  // 1d) acesso remoto: se a instalação automática do RustDesk não fechou, tenta de novo a cada ~30 min
  rustdeskTicks++;
  if (RUSTDESK_AUTO && !_rustdeskOk && !_rustdeskBusy && rustdeskTicks >= RUSTDESK_EVERY) {
    rustdeskTicks = 0;
    rustdeskEnsure().then((r) => log('RustDesk (auto):', r.ok ? 'OK' : 'pendente', String(r.out || '').split(/\r?\n/)[0].slice(0, 200))).catch(() => {});
  }

  // 2) heartbeat + buscar comandos no central
  const poll = await fetchJson(`${CENTRAL}/api/auth/agent-control/poll`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Agent-Token': TOKEN },
    body: JSON.stringify({ hostname: HOST, agentHealthy: h.healthy, agentVersion: h.version || null, supervisorVersion: VERSION }),
  }, 20000);

  if (poll.status === 200 && poll.json && Array.isArray(poll.json.commands)) {
    for (const cmd of poll.json.commands) {
      let result;
      try { result = await executeCommand(cmd); } catch (e) { result = { ok: false, out: 'erro: ' + e.message }; }
      await fetchJson(`${CENTRAL}/api/auth/agent-control/result`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Agent-Token': TOKEN },
        body: JSON.stringify({ commandId: cmd.id, ok: !!result.ok, output: String(result.out || '').slice(-3500) }),
      }, 20000);
      log('CMD resultado:', cmd.type, result.ok ? 'OK' : 'FALHOU');
    }
  } else if (poll.error) {
    log('poll falhou (central inalcançável):', poll.error);
  }
}

// ---- credencial: usa a do agente que REALMENTE roda nesta porta ----
// Em julho/2026 as credenciais dos agentes foram trocadas, mas o .env do
// supervisor ficou com a antiga e o central passou a recusar o heartbeat.
// Aqui o supervisor lê o .env da pasta de cada tarefa TenisCash* e adota o
// AGENT_TOKEN do agente cuja PORT = AGENT_PORT (o que responde /health).
async function adoptCurrentAgentToken() {
  try {
    const r = await ps(`Get-ScheduledTask -TaskName 'TenisCash*' -ErrorAction SilentlyContinue | ForEach-Object { $_.Actions | Select-Object -First 1 } | Where-Object { $_.WorkingDirectory } | ForEach-Object { $_.WorkingDirectory }`, 30000);
    const dirs = [...new Set(String(r.out || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean))];
    if (!dirs.includes(__dirname)) dirs.push(__dirname);
    for (const d of dirs) {
      let env; try { env = fs.readFileSync(path.join(d, '.env'), 'utf8'); } catch { continue; }
      const get = (k) => { const m = env.match(new RegExp('^\\s*' + k + '\\s*=\\s*(.*)$', 'm')); return m ? m[1].trim().replace(/^["']|["']$/g, '') : ''; };
      const port = parseInt(get('PORT') || '8765', 10);
      const tok = get('AGENT_TOKEN');
      if (port !== AGENT_PORT || tok.length < 16) continue;
      if (tok === TOKEN) return;
      TOKEN = tok;
      log('credencial: adotada a do agente da porta ' + AGENT_PORT + ' (pasta ' + d + ')');
      if (path.resolve(d) !== path.resolve(__dirname)) {
        try {
          const own = path.join(__dirname, '.env');
          const cur = fs.readFileSync(own, 'utf8');
          fs.copyFileSync(own, own + '.bak-credencial');
          fs.writeFileSync(own, /^\s*AGENT_TOKEN\s*=.*$/m.test(cur) ? cur.replace(/^\s*AGENT_TOKEN\s*=.*$/m, 'AGENT_TOKEN=' + tok) : cur + '\r\nAGENT_TOKEN=' + tok + '\r\n');
        } catch (e) { log('credencial: não gravou no .env do supervisor:', e.message); }
      }
      return;
    }
  } catch (e) { log('credencial: falha ao procurar:', e.message); }
}

if (require.main === module) {
  ensureVigiaTask();
  log(`Supervisor v${VERSION} no ar — host=${HOST} agentPort=${AGENT_PORT} central=${CENTRAL} poll=${POLL_MS}ms`);
  adoptCurrentAgentToken().finally(() => {
    tick().catch(e => log('tick erro:', e.message));
    // acesso remoto garantido no início (idempotente; RUSTDESK_AUTO=0 desliga)
    if (RUSTDESK_AUTO) rustdeskEnsure().then((r) => log('RustDesk (início):', r.ok ? 'OK' : 'pendente', String(r.out || '').split(/\r?\n/)[0].slice(0, 200))).catch(() => {});
  });
  setInterval(() => tick().catch(e => log('tick erro:', e.message)), POLL_MS);
}

module.exports = { vigiaBody, buildRustdeskEnsure, rustdeskPassword, RUSTDESK_URL, RUSTDESK_SHA256, buildCameraInstall, buildCameraCloud, tokenServesPrefix, rtspEnc, CAMERA_SCAN_PS, VERSION, restarterScript, spawnRestarter };
