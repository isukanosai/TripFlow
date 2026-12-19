@echo off
setlocal
cd /d "%~dp0"
if exist ".venv\Scripts\python.exe" goto check
where py >nul 2>nul
if errorlevel 1 (
  python -m venv .venv
) else (
  py -3 -m venv .venv
)
if errorlevel 1 goto failed
:check
".venv\Scripts\python.exe" -c "import main" >nul 2>nul
if not errorlevel 1 goto run
if not exist "wheels" goto online
".venv\Scripts\python.exe" -c "import sys,sysconfig; sys.exit(0 if sys.version_info[:2]==(3,14) and sysconfig.get_platform()=='win-amd64' else 1)"
if errorlevel 1 goto online
".venv\Scripts\python.exe" -m pip install --no-index --find-links=wheels --disable-pip-version-check -r windows-314.txt
if not errorlevel 1 goto run
:online
".venv\Scripts\python.exe" -m pip install --no-cache-dir --disable-pip-version-check -r requirements.txt
if errorlevel 1 goto failed
:run
echo TripFlow - open http://127.0.0.1:8000 in your browser. Stop with Ctrl+C.
".venv\Scripts\python.exe" -m uvicorn main:app --host 127.0.0.1 --port 8000
if errorlevel 1 goto failed
exit /b 0
:failed
echo Check Python 3.10+, your connection and docs/START.md.
pause
exit /b 1
