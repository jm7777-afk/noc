@echo off
setlocal
set "ROOT=%~dp0"
set "VENV=%ROOT%backend\.venv"

if not exist "%VENV%\Scripts\python.exe" (
  echo Creando entorno virtual local...
  py -3 -m venv "%VENV%"
  if errorlevel 1 goto error
)

echo Instalando/verificando dependencias del backend...
"%VENV%\Scripts\python.exe" -m pip install -r "%ROOT%backend\requirements.txt"
if errorlevel 1 goto error

start "FTTH NOC API LOCAL" /D "%ROOT%backend" "%VENV%\Scripts\python.exe" -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
start "FTTH NOC FRONTEND LOCAL" /D "%ROOT%frontend" "%VENV%\Scripts\python.exe" serve.py
timeout /t 3 >nul
start "" http://localhost:5500
echo.
echo FTTH NOC se esta ejecutando SOLO en esta computadora.
echo API: http://127.0.0.1:8000/docs
echo Web: http://localhost:5500
echo No conectes este entorno a produccion ni cargues datos reales.
goto end

:error
echo.
echo No se pudo preparar el entorno. Revisa que Python 3 este instalado y disponible como py.
pause
:end
endlocal
