# يأخذ نسخة من بيانات البوابة الرسمية وملفاتها إلى هذا الجهاز ويطابقها. قراءة فقط: لا يغيّر شيئاً في البوابة.
# قبله: يُفتح التصدير من محرر Apps Script بتشغيل openExport (يبقى مفتوحاً 3 ساعات). يمكن إعادة تشغيله بأمان.
param([string]$DataDir = 'E:\KMK-Data\real-copy', [string]$Url = '')
$ErrorActionPreference = 'Stop'
$Repo = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path))
# عنوان خادم البوابة الرسمية محفوظ في config.json داخل مجلد النسخة ("source")
$cfg = Join-Path $DataDir 'config.json'
if (-not $Url -and (Test-Path $cfg)) { $Url = (Get-Content $cfg -Raw -Encoding UTF8 | ConvertFrom-Json).source }
if (-not $Url) { Write-Host 'The portal address was not found.'; exit 1 }
$user = (Read-Host 'KMK One username (system admin)').Trim()
$pass = Read-Host 'Password (hidden while you type)' -AsSecureString
$json = @{ username = $user; password = (New-Object PSCredential 'x', $pass).GetNetworkCredential().Password } | ConvertTo-Json -Compress
$line = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json))
$json = $null
$env:KMK_DATA_DIR = $DataDir
$line | & node --disable-warning=ExperimentalWarning (Join-Path $Repo 'local\pull.mjs') $Url
exit $LASTEXITCODE
