# حارس البوابة: يشغّل الخادم ويعيد تشغيله إذا توقف. يعمل بلا نافذة، وسجله في <مجلد البيانات>\logs\watchdog.log
#   عادي (بعد دخول ويندوز):  watchdog.ps1
#   -Boot  قبل دخول ويندوز: يشغّل الخادم بلا برامج Office ولا بريد، ثم يسلّمه للحارس العادي عند دخولك
#   -Once  فحص واحد ثم خروج
param([string]$DataDir = '', [switch]$Boot, [switch]$Once)
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path      # E:\KMK-One
# بلا -DataDir: النسخة المعتمدة، ومجلدها في data.txt (يكتبه install.ps1)
if (-not $DataDir) { $DataDir = (Get-Content (Join-Path $Root 'data.txt') -Raw -Encoding UTF8).Trim() }
$Name = Split-Path -Leaf $DataDir
$Node = 'C:\Program Files\nodejs\node.exe'
$Logs = Join-Path $DataDir 'logs'
New-Item -ItemType Directory -Force $Logs | Out-Null
$Port = 8100
$cfg = Join-Path $DataDir 'config.json'
if (Test-Path $cfg) { $c = Get-Content $cfg -Raw -Encoding UTF8 | ConvertFrom-Json; if ($c.port) { $Port = [int]$c.port } }
$MySession = (Get-Process -Id $PID).SessionId

function Write-Log($m) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $m" | Out-File (Join-Path $Logs 'watchdog.log') -Append -Encoding utf8 }
function Test-Web { try { (Invoke-WebRequest "http://127.0.0.1:$Port/api" -UseBasicParsing -TimeoutSec 15).StatusCode -eq 200 } catch { $false } }
# خادم هذه النسخة فقط: يُعرف من مجلد بياناته في سطر التشغيل
function Get-Server { @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains('server.mjs') -and $_.CommandLine.Contains("--data=$DataDir`"") }) }
function Stop-Server { Get-Server | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; Start-Sleep -Seconds 1 }

function Start-Server {
    $version = (Get-Content (Join-Path $Root 'current.txt') -Raw).Trim()
    $code = Join-Path $Root "versions\$version\local\server.mjs"
    if (-not (Test-Path $code)) { Write-Log "ERROR version not found: $code"; return }
    $env:KMK_DATA_DIR = $DataDir
    $env:KMK_NO_DESKTOP = $(if ($Boot) { '1' } else { '0' })
    $out = Join-Path $Logs "server-$(Get-Date -Format 'yyyyMMdd-HHmmss').log"
    Start-Process $Node -ArgumentList "--disable-warning=ExperimentalWarning", "`"$code`"", "`"--data=$DataDir`"" -WorkingDirectory $DataDir -WindowStyle Hidden -RedirectStandardOutput $out -RedirectStandardError "$out.err"
    for ($i = 0; $i -lt 30 -and -not (Test-Web); $i++) { Start-Sleep -Seconds 1 }
    Write-Log $(if (Test-Web) { "START version $version, port $Port$(if ($Boot) { ' (before sign-in)' })" } else { "ERROR server did not answer, see $out.err" })
    Get-ChildItem $Logs -Filter 'server-*' | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-60) } | Remove-Item -Force -ErrorAction SilentlyContinue
}

# حارس واحد من كل نوع. وجود العادي يوقف عمل حارس الإقلاع
$mine = New-Object Threading.Mutex($false, "Global\KMK-One-$Name-$(if ($Boot) { 'boot' } else { 'user' })")
try { if (-not $mine.WaitOne(0)) { exit 0 } } catch [Threading.AbandonedMutexException] { }
function Test-UserGuard {
    $m = $null
    try { $m = [Threading.Mutex]::OpenExisting("Global\KMK-One-$Name-user"); return $true } catch [UnauthorizedAccessException] { return $true } catch { return $false } finally { if ($m) { $m.Dispose() } }
}

Write-Log "WATCHDOG started$(if ($Boot) { ' (boot)' })"
$bad = 0
while ($true) {
    try {
        if (-not ($Boot -and (Test-UserGuard))) {
            # خادم بدأ قبل الدخول لا يقدر على فتح Office ولا قراءة حساب البريد: نستبدله بعد الدخول
            $foreign = @(Get-Server | Where-Object { -not $Boot -and $_.SessionId -ne $MySession })
            if ($foreign.Count) { Write-Log 'HANDOVER after sign-in'; Stop-Server; Start-Server; $bad = 0 }
            elseif (Test-Web) { $bad = 0 }
            else {
                $bad++
                # خادم موجود لكنه لا يرد: نمهله فحصاً ثانياً، فقد يكون مشغولاً
                if ((Get-Server).Count -eq 0 -or $bad -ge 2) { Write-Log 'DOWN server'; Stop-Server; Start-Server; $bad = 0 }
            }
        }
    } catch { Write-Log "ERROR $($_.Exception.Message)" }
    if ($Once) { break }
    Start-Sleep -Seconds 20
}
