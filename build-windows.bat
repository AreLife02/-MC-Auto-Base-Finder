@echo off
setlocal
cd /d "%~dp0"
title MC Auto Base Finder - Windows Build

echo.
echo ============================================
echo   MC Auto Base Finder - Windows Installer
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [HATA] Node.js bulunamadi.
  echo Once Node.js 22 LTS veya daha yenisini x64 olarak kurun:
  echo https://nodejs.org/en/download
  goto :fail
)

for /f %%V in ('node -p "Number(process.versions.node.split('.')[0])"') do set "NODE_MAJOR=%%V"
if not defined NODE_MAJOR (
  echo [HATA] Node.js surumu okunamadi.
  goto :fail
)
if %NODE_MAJOR% LSS 22 (
  echo [HATA] Node.js 22 veya daha yenisi gerekli. Bulunan ana surum: %NODE_MAJOR%
  echo Node.js 22 LTS veya daha yenisini kurun:
  echo https://nodejs.org/en/download
  goto :fail
)

if not exist "package-lock.json" (
  echo [HATA] package-lock.json bulunamadi.
  echo Proje ZIP dosyasinin tamamini cikardiginizdan emin olun.
  goto :fail
)

echo [1/3] Bagimliliklar kuruluyor...
call npm.cmd ci --no-audit --no-fund
if errorlevel 1 goto :fail

echo.
echo [2/3] Testler calistiriliyor...
call npm.cmd test
if errorlevel 1 goto :fail

echo.
echo [3/3] Windows kurulum dosyasi olusturuluyor...
call npm.cmd run dist:win
if errorlevel 1 goto :fail

if not exist "release\*.exe" (
  echo [HATA] Derleme tamamlandi ancak release klasorunde EXE bulunamadi.
  goto :fail
)

echo.
echo ============================================
echo   BASARILI: Windows kurulum dosyasi hazir.
echo   Dosya konumu: %CD%\release
echo ============================================
start "" explorer.exe "%CD%\release"
pause
exit /b 0

:fail
echo.
echo [HATA] Derleme tamamlanamadi. Yukaridaki hata mesajini kontrol edin.
echo Bu pencerenin ekran goruntusunu destek icin paylasabilirsiniz.
pause
exit /b 1
