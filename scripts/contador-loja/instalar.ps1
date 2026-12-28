# Seção 21 — instala o contador da loja como serviço do Windows (tarefa agendada como SYSTEM, liga com o computador).
# Rode no PowerShell como administrador, dentro desta pasta: .\instalar.ps1
$ErrorActionPreference = 'Stop'
$aqui = Split-Path -Parent $MyInvocation.MyCommand.Path
$destino = 'C:\TenisCash\Contador'
New-Item -ItemType Directory -Force $destino | Out-Null
Copy-Item "$aqui\logica.py","$aqui\contador.py","$aqui\requirements.txt" $destino -Force
if (-not (Test-Path "$destino\.env")) { Copy-Item "$aqui\.env.example" "$destino\.env"; Write-Host "Preencha $destino\.env (codigo do contador, conta da camera e IPs)." }
$py = (Get-Command py -ErrorAction SilentlyContinue).Source
if (-not $py) { $py = (Get-Command python).Source }
if (-not (Test-Path "$destino\venv")) { & $py -m venv "$destino\venv" }
& "$destino\venv\Scripts\python.exe" -m pip install --upgrade pip
& "$destino\venv\Scripts\python.exe" -m pip install -r "$destino\requirements.txt"
$acao = New-ScheduledTaskAction -Execute "$destino\venv\Scripts\python.exe" -Argument "$destino\contador.py" -WorkingDirectory $destino
$gatilho = New-ScheduledTaskTrigger -AtStartup
$cfg = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName 'TenisCashContador' -Action $acao -Trigger $gatilho -Settings $cfg -User 'SYSTEM' -RunLevel Highest -Force | Out-Null
Write-Host 'Instalado: tarefa TenisCashContador. Depois de preencher o .env: python contador.py testar, python contador.py calibrar, e reinicie a tarefa.'
