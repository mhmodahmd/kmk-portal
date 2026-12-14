# يعرض مفتاح النسخ الاحتياطية لتحفظه خارج هذا الجهاز. بدونه لا تُفتح النسخ إذا تعطل الجهاز.
param([string]$DataDir = 'E:\KMK-Data\trial')
$f = Join-Path $DataDir 'secrets\backup-key.txt'
if (-not (Test-Path $f)) { Write-Host 'لا يوجد مفتاح بعد.'; exit 1 }
Write-Host ''
Write-Host (Get-Content $f -Raw).Trim() -ForegroundColor Yellow
Write-Host ''
Write-Host 'احفظه في مدير كلمات المرور أو على ورقة في مكان آمن خارج المكتب. لا ترسله في محادثة ولا تضعه في Box.'
