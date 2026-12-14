# يفتح البوابة على الإنترنت عبر Tailscale على منفذ مستقل (8443)، أو يغلقها. لا يمس رابط عَمار (443).
#   tunnel.ps1 -On     أو     tunnel.ps1 -Off
param([switch]$On, [switch]$Off, [string]$DataDir = 'E:\KMK-Data\live')
$ErrorActionPreference = 'Stop'
$ts = 'C:\Program Files\Tailscale\tailscale.exe'
if ($Off) { & $ts funnel --https=8443 off; exit $LASTEXITCODE }
if (-not $On) { & $ts funnel status; exit 0 }
$cfgFile = Join-Path $DataDir 'config.json'
$cfg = Get-Content $cfgFile -Raw -Encoding UTF8 | ConvertFrom-Json
# لا تُفتح نسخة فيها حسابات التجربة بكلمات مرورها المعروفة
if (-not $cfg.live) {
    foreach ($u in @(@('admin', 'admin1234'), @('sara', 'pass12345'), @('ahmad', 'pass12345'), @('huda', 'pass12345'))) {
        $body = @{ action = 'auth.login'; payload = @{ username = $u[0]; password = $u[1] }; v = '9.9.9' } | ConvertTo-Json -Compress
        $r = Invoke-RestMethod "http://127.0.0.1:$($cfg.port)/api" -Method Post -Body $body -ContentType 'text/plain'
        if ($r.ok) { Write-Output "لم تُفتح: الحساب $($u[0]) ما زال بكلمة المرور التجريبية. غيّرها أولاً."; exit 1 }
    }
}
$name = ((& $ts status --json | ConvertFrom-Json).Self.DNSName).TrimEnd('.')
$cfg | Add-Member -NotePropertyName publicHost -NotePropertyValue "${name}:8443" -Force
[IO.File]::WriteAllText($cfgFile, ($cfg | ConvertTo-Json), (New-Object Text.UTF8Encoding $false))
& $ts funnel --bg --https=8443 "http://127.0.0.1:$($cfg.port)"
if ($LASTEXITCODE -ne 0) { exit 1 }
Write-Output "الرابط: https://${name}:8443/kmk-portal/  (يعمل بعد إعادة تشغيل الخادم)"
