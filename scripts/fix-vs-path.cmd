@echo off
rem r-drive: perbaiki lokasi Visual Studio Build Tools.
rem Pasang instance baru di path default lalu hapus instance yang salah di C:\Program.
rem Double-click file ini, pilih Yes pada dialog UAC. Jalankan setelah build selesai.

net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Meminta izin administrator...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0fix-vs-path.ps1"

echo.
echo Tekan tombol apa saja untuk menutup jendela ini.
pause >nul
