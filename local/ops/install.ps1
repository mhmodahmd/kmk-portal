# يجهّز التشغيل التلقائي والحماية (مرة واحدة، بلا صلاحية مدير):
#   1) يقفل مجلدي البيانات والبرنامج على حسابك والنظام والمدير فقط
#   2) يسجّل مهمة «KMK-One» تشغّل الحارس عند دخولك ويندوز، وتتأكد منه كل 5 دقائق
param([string]$Root = 'E:\KMK-One', [string]$DataRoot = 'E:\KMK-Data', [string]$DataDir = 'E:\KMK-Data\trial')
$ErrorActionPreference = 'Stop'
$me = [Security.Principal.WindowsIdentity]::GetCurrent()
foreach ($d in @($DataRoot, $Root)) {
    New-Item -ItemType Directory -Force $d | Out-Null
    # S-1-5-18 النظام، S-1-5-32-544 المدراء
    & icacls $d /inheritance:r /grant:r "*$($me.User.Value):(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "could not lock $d" }
}
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$Root\watchdog.ps1`" -DataDir `"$DataDir`""
$logon = New-ScheduledTaskTrigger -AtLogOn -User $me.Name
$every = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero)
$who = New-ScheduledTaskPrincipal -UserId $me.Name -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'KMK-One' -Action $action -Trigger @($logon, $every) -Settings $settings -Principal $who -Description 'KMK One portal: starts the server and restarts it if it stops.' -Force | Out-Null
Start-ScheduledTask -TaskName 'KMK-One'
Write-Output 'done'
