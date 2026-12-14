# Saves the Gmail account KMK One sends from. The app password is typed here, never shown,
# and stored encrypted by Windows so only this Windows user on this PC can read it.
param([string]$DataDir = 'E:\KMK-Data\trial')
$ErrorActionPreference = 'Stop'
$user = (Read-Host 'Gmail address').Trim()
if ($user -notmatch '^[^\s@]+@[^\s@]+\.[^\s@]+$') { Write-Host 'This is not an email address.'; exit 1 }
$pass = Read-Host 'App password (16 letters, hidden while you type)' -AsSecureString
$plain = (New-Object PSCredential 'x', $pass).GetNetworkCredential().Password -replace '\s', ''
if ($plain.Length -ne 16) { Write-Host 'A Google app password has 16 letters. Nothing was saved.'; exit 1 }
$dir = Join-Path $DataDir 'secrets'
New-Item -ItemType Directory -Force $dir | Out-Null
New-Object PSCredential $user, (ConvertTo-SecureString $plain -AsPlainText -Force) | Export-Clixml (Join-Path $dir 'mail.xml')
Write-Host 'Saved. Restart KMK One to use it.'
