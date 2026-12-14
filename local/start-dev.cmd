@echo off
rem KMK One - development copy (fake data, this folder's code). Close this window to stop it.
setlocal
cd /d "%~dp0.."
set "KMK_DATA_DIR=E:\KMK-Data\dev"
set "KMK_PORT=8110"
set "VITE_API_URL=/api"
call npm --prefix web run build -- --outDir ../local/dist --emptyOutDir || goto :failed
node local\seed.mjs || goto :failed
start "" /min powershell -NoProfile -Command "Start-Sleep 2; Start-Process 'http://localhost:8110/kmk-portal/'"
node local\server.mjs || goto :failed
exit /b 0
:failed
echo.
echo KMK One did not start. See the message above.
pause
exit /b 1
