@echo off
cd /d "%~dp0"
echo Starting. The first run downloads software and can take several minutes...
docker compose -f docker-compose.local.yml up -d --build
if errorlevel 1 goto fail
set tries=0
:wait
timeout /t 3 /nobreak >nul
docker compose -f docker-compose.local.yml exec -T app cat /data/ADMIN-LOGIN.txt >ADMIN-LOGIN.txt 2>nul
if not errorlevel 1 goto ready
set /a tries+=1
if %tries% LSS 100 goto wait
goto fail
:ready
docker compose -f docker-compose.local.yml cp app:/data/credentials.csv credentials.csv >nul
type ADMIN-LOGIN.txt
echo.
echo Open http://localhost:3000
pause
exit /b 0
:fail
echo Something went wrong. Is Docker Desktop running? Run:  docker compose -f docker-compose.local.yml logs app
pause
exit /b 1
