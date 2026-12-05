@echo off
REM ===========================================================================
REM  SpendLens - release
REM  bump -> verify -> Windows installer -> Android APK -> commit + push
REM  Source only is pushed: installers and APKs are built locally.
REM
REM  Usage:  release.bat [--yes] [--build-only] [--check]
REM ===========================================================================
setlocal EnableExtensions
pushd "%~dp0" >nul
title SpendLens - release
set "NAME=SpendLens"
set "BRANCH=main"
set "YES=0"
set "BUILDONLY=0"
set "CHECK=0"
if "%~1"=="" goto :args_done
:args
if /i "%~1"=="--yes"        set "YES=1"
if /i "%~1"=="-y"           set "YES=1"
if /i "%~1"=="--build-only" set "BUILDONLY=1"
if /i "%~1"=="--check"      set "CHECK=1"
if /i "%~1"=="--help"       goto :help
shift
if not "%~1"=="" goto :args
:args_done

for /f "usebackq delims=" %%v in (`node -p "require('./package.json').version" 2^>nul`) do set "VER=%%v"
if not defined VER set "VER=(unknown)"

echo ===============================================================
echo   %NAME%  -  release
echo ===============================================================
echo   version: %VER%
echo   branch : %BRANCH%
echo.

where node >nul 2>nul || goto :no_node
where git  >nul 2>nul || goto :no_git
node -e "const s=require('./package.json').scripts||{};const need=['build','electron:build'];const miss=need.filter(k=>!s[k]);if(miss.length){console.error('missing npm scripts: '+miss.join(', '));process.exit(1)}"
if errorlevel 1 goto :fail
if not exist "android\gradlew.bat" goto :no_gradle

if "%CHECK%"=="1" (
  echo [check] scripts present: build, electron:build; android\gradlew.bat present
  echo [check] outputs: release\SpendLens-Setup-^<version^>.exe and the debug APK
  echo [check] nothing was bumped, built, committed or pushed.
  goto :built
)

if "%BUILDONLY%"=="1" goto :no_bump
call npm version patch --no-git-tag-version >nul
for /f "usebackq delims=" %%v in (`node -p "require('./package.json').version"`) do set "VER=%%v"
echo      bumped to %VER%
:no_bump

echo.
echo [1/3] verify (production build)
call npm run build
if errorlevel 1 goto :fail

echo.
echo [2/3] Windows installer (release\)
call npm run electron:build
if errorlevel 1 goto :fail

echo.
echo [3/4] Android APK (debug)
call npx cap sync android
if errorlevel 1 goto :fail
call android\gradlew.bat -p android assembleDebug
if errorlevel 1 goto :fail

if "%BUILDONLY%"=="1" goto :built

echo.
echo [4/4] commit + push (source only)
git rev-parse --is-inside-work-tree >nul 2>nul || goto :no_repo
git status --short
git status --porcelain | findstr /I /C:"/data/" /C:"ud-" /C:"opera-profile" /C:".env" /C:"/release/" >nul 2>nul
if not errorlevel 1 goto :secret_guard
if "%YES%"=="1" goto :do_push
echo.
set /p OK="Commit and push to origin %BRANCH%? [y/N] "
if /i not "%OK%"=="y" goto :built
:do_push
git add -A
git commit -m "chore(release): %VER%"
if errorlevel 1 echo      (nothing to commit - pushing the current tree)
git push origin %BRANCH%
if errorlevel 1 goto :fail

:built
echo.
echo ===============================================================
echo   DONE - %NAME% %VER%
if "%BUILDONLY%"=="1" echo   (build only: nothing was committed or pushed)
echo ===============================================================
popd >nul
if "%CHECK%"=="1" exit /b 0
if "%YES%"=="1" exit /b 0
pause
exit /b 0

:help
echo Usage: release.bat [--yes] [--build-only] [--check]
popd >nul
exit /b 0
:no_node
echo [x] Node.js is not on PATH.
goto :fail
:no_git
echo [x] git is not on PATH.
goto :fail
:no_gradle
echo [x] android\gradlew.bat is missing - cannot build the APK.
goto :fail
:no_repo
echo [x] This folder is not a git repository - cannot push.
goto :fail
:secret_guard
echo [x] Refusing to commit: client data, a browser profile, an .env or a build folder is staged.
goto :fail
:fail
echo.
echo [x] RELEASE STOPPED. Fix the error above and re-run.
popd >nul
if "%YES%"=="1" exit /b 1
pause
exit /b 1
