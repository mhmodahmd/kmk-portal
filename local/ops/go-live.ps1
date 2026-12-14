# يعتمد النسخة المسحوبة (E:\KMK-Data\live) بوابةً رسمية: يُشغَّل مرة واحدة بعد freezePortal ثم pull.ps1 -DataDir E:\KMK-Data\live
# بعده: يُغيَّر API_URL في GitHub إلى الرابط الذي يطبعه، وتُنشر الواجهة.
param([string]$DataDir = 'E:\KMK-Data\live', [string]$From = 'E:\KMK-Data\trial', [string]$BackupDir = "$env:USERPROFILE\Box\KMK One Backup - Live",
      [string]$WebOrigin = 'https://mhmodahmd.github.io', [int]$Port = 8130)
$ErrorActionPreference = 'Stop'
$Ops = Split-Path -Parent $MyInvocation.MyCommand.Path
$ts = 'C:\Program Files\Tailscale\tailscale.exe'
$cfgFile = Join-Path $DataDir 'config.json'

# 1) المطابقة ناجحة وحديثة، ولم تُعتمد من قبل
if ((Test-Path $cfgFile) -and (Get-Content $cfgFile -Raw -Encoding UTF8 | ConvertFrom-Json).live) { throw 'This folder is already the live portal.' }
$r = Get-Content (Join-Path $DataDir 'pull-report.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if (-not $r.ok) { throw 'The copy does not match the portal. Run pull.ps1 again.' }
if (([DateTimeOffset]::UtcNow - [DateTimeOffset]$r.at).TotalHours -gt 2) { throw 'The copy is older than 2 hours. Run pull.ps1 again.' }
if (-not (Test-Path (Split-Path -Parent $BackupDir))) { throw "The backup place is not available: $BackupDir" }

# 2) حساب البريد ومفتاح النسخ نفسه الذي حفظه المالك
New-Item -ItemType Directory -Force (Join-Path $DataDir 'secrets') | Out-Null
foreach ($f in 'mail.xml', 'backup-key.txt') {
    $to = Join-Path $DataDir "secrets\$f"
    if (-not (Test-Path $to)) { Copy-Item (Join-Path $From "secrets\$f") $to }
}

# 3) الإعدادات: من هنا يُرسَل البريد لأصحابه، ولا يقبل pull.ps1 هذا المجلد
$name = ((& $ts status --json | ConvertFrom-Json).Self.DNSName).TrimEnd('.')
$c = [ordered]@{ port = $Port; live = $true; backupDirs = @($BackupDir); publicHost = "${name}:8443"; webOrigin = $WebOrigin }
[IO.File]::WriteAllText($cfgFile, ($c | ConvertTo-Json), (New-Object Text.UTF8Encoding $false))

# 4) التشغيل التلقائي على هذه النسخة، ثم فتحها على الإنترنت
& (Join-Path $Ops 'install.ps1') -DataDir $DataDir
$up = $false
for ($i = 0; $i -lt 60 -and -not $up; $i++) { Start-Sleep -Seconds 1; try { $up = (Invoke-WebRequest "http://127.0.0.1:$Port/api" -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200 } catch { } }
if (-not $up) { throw "The portal did not start. See $DataDir\logs" }
& $ts funnel --bg --https=8443 "http://127.0.0.1:$Port"
if ($LASTEXITCODE -ne 0) { throw 'The tunnel did not open.' }
Write-Output "API_URL: https://${name}:8443/api"
