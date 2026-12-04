@echo off
rem r-drive: pemasang Visual Studio Build Tools (workload C++ + Windows SDK).
rem Double-click file ini. Dialog UAC akan muncul, pilih "Yes".
rem Setelah selesai, jalankan: bun run tauri build

net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Meminta izin administrator...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

echo Menjalankan pemasang Build Tools dengan jendela progres.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-vs-buildtools.ps1"

echo.
echo Tekan tombol apa saja untuk menutup jendela ini.
pause >nul
