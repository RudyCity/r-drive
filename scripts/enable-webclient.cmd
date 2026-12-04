@echo off
rem Menyalakan layanan Windows WebClient (WebDAV redirector) yang dibutuhkan r-drive.
rem Double-click file ini, pilih Yes pada dialog UAC.

net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Meminta izin administrator...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

sc config WebClient start= auto >nul
net start WebClient
sc query WebClient | findstr /i "STATE"

echo.
echo Tekan tombol apa saja untuk menutup jendela ini.
pause >nul
