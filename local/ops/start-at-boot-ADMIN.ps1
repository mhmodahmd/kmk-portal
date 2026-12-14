# شغّله مرة واحدة «كمدير» لتبدأ البوابة عند إقلاع الجهاز حتى قبل دخولك ويندوز (مثلاً بعد انقطاع الكهرباء).
# تعمل بحسابك أنت وبصلاحيات عادية، وبلا حفظ كلمة سرك. قبل دخولك تتأخر معاينة ملفات Office والبريد فقط، ثم تكتمل وحدها.
param([string]$Root = 'E:\KMK-One', [string]$DataDir = 'E:\KMK-Data\trial')
$ErrorActionPreference = 'Stop'
$me = [Security.Principal.WindowsIdentity]::GetCurrent()
if (-not (New-Object Security.Principal.WindowsPrincipal $me).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { Write-Output 'هذا الملف يحتاج تشغيله كمدير (Run as administrator).'; exit 1 }
$user = (Get-ScheduledTask 'KMK-One').Principal.UserId
if ($user -notmatch '\\') { $user = "$env:COMPUTERNAME\$user" }
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$Root\watchdog.ps1`" -DataDir `"$DataDir`" -Boot"
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName 'KMK-One-Boot' -Action $action -Trigger (New-ScheduledTaskTrigger -AtStartup) -Settings $settings -Principal (New-ScheduledTaskPrincipal -UserId $user -LogonType S4U -RunLevel Limited) -Description 'KMK One portal: starts the server at boot, before anyone signs in.' -Force | Out-Null
Write-Output "تم. البوابة ستبدأ عند إقلاع الجهاز بحساب $user"
