@echo off
rem Opens the copy of the real data (E:\KMK-Data\real-copy) at http://localhost:8120/kmk-portal/
start "" /min powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "E:\KMK-One\watchdog.ps1" -DataDir "E:\KMK-Data\real-copy"
powershell -NoProfile -Command "for($i=0;$i -lt 40;$i++){try{Invoke-WebRequest http://localhost:8120/api -UseBasicParsing -TimeoutSec 2|Out-Null;break}catch{Start-Sleep 1}}; Start-Process http://localhost:8120/kmk-portal/"
