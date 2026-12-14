# ينقل آخر نسخة محفوظة (commit) من المشروع إلى E:\KMK-One ويشغّلها. التعديل في مجلد المشروع لا يمس النسخة العاملة.
#   للرجوع إلى نسخة سابقة:  release.ps1 -UseVersion <اسم مجلد من E:\KMK-One\versions>
param([string]$Root = 'E:\KMK-One', [string]$DataDir = 'E:\KMK-Data\trial', [string]$UseVersion = '')
$ErrorActionPreference = 'Stop'
$Repo = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path))
New-Item -ItemType Directory -Force "$Root\versions" | Out-Null

function Invoke-Native([string]$Exe, [string[]]$List) { & $Exe @List | Out-Host; if ($LASTEXITCODE -ne 0) { throw "$Exe failed ($LASTEXITCODE)" } }

if ($UseVersion) { $version = $UseVersion }
else {
    $dirty = & git -C $Repo status --porcelain
    if ($dirty) { throw 'في المشروع تعديلات غير محفوظة. احفظها (commit) أولاً.' }
    $sha = (& git -C $Repo rev-parse --short HEAD).Trim()
    $version = "$(Get-Date -Format 'yyyyMMdd-HHmm')-$sha"
    $to = "$Root\versions\$version"
    $zip = Join-Path $env:TEMP "kmk-$version.zip"
    Invoke-Native git @('-C', $Repo, 'archive', '--format=zip', '-o', $zip, 'HEAD', 'server', 'local')
    Expand-Archive $zip $to
    Remove-Item $zip
    $env:VITE_API_URL = '/api'
    Invoke-Native npm.cmd @('--prefix', "$Repo\web", 'run', 'build', '--', '--outDir', "$to\local\dist", '--emptyOutDir')
}
if (-not (Test-Path "$Root\versions\$version\local\server.mjs")) { throw "النسخة غير موجودة: $version" }
Set-Content "$Root\current.txt" $version -Encoding ascii
Copy-Item "$Root\versions\$version\local\ops\watchdog.ps1" "$Root\watchdog.ps1" -Force

# الحارس يعيد تشغيل الخادم بالنسخة الجديدة
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains('server.mjs') -and $_.CommandLine.Contains("--data=$DataDir`"") } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Write-Output "current version: $version"
