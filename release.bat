@echo off
REM ===========================================================================
REM  SpendLens - release
REM  bump -> verify -> Windows installer -> Android APK -> commit + push
REM        -> GitHub release with the EXE(s) and the debug APK attached
REM
REM  The installers are built locally and attached to the GitHub release; they
REM  are never committed to the repo (release/ and *.apk are git-ignored).
REM
REM  Usage:  release.bat [--yes] [--build-only] [--no-publish] [--check]
REM ===========================================================================
setlocal EnableExtensions
pushd "%~dp0" >nul
title SpendLens - release
set "NAME=SpendLens"
set "BRANCH=main"
set "YES=0"
set "BUILDONLY=0"
set "CHECK=0"
set "NOPUBLISH=0"
if "%~1"=="" goto :args_done
:args
if /i "%~1"=="--yes"        set "YES=1"
if /i "%~1"=="-y"           set "YES=1"
if /i "%~1"=="--build-only" set "BUILDONLY=1"
if /i "%~1"=="--no-publish" set "NOPUBLISH=1"
if /i "%~1"=="--no-github"  set "NOPUBLISH=1"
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
  where gh >nul 2>nul && echo [check] gh present: the installers can be attached to a release || echo [check] gh MISSING: --no-publish would be needed
  echo [check] nothing was bumped, built, committed or pushed.
  goto :built
)

if "%BUILDONLY%"=="1" goto :no_bump
call npm version patch --no-git-tag-version >nul
for /f "usebackq delims=" %%v in (`node -p "require('./package.json').version"`) do set "VER=%%v"
echo      bumped to %VER%
:no_bump

echo.
echo [1/5] verify (production build)
call npm run build
if errorlevel 1 goto :fail

echo.
echo [2/5] Windows installer (release\)
call npm run electron:build
if errorlevel 1 goto :fail

echo.
echo [3/5] Android APK (debug)
call npx cap sync android
if errorlevel 1 goto :fail
REM The project's own script runs gradlew through cmd AND copies the result to
REM SpendLens-<version>-debug.apk, which is the file the release attaches.
call node scripts\build-android.cjs
if errorlevel 1 goto :fail

if "%BUILDONLY%"=="1" goto :built

echo.
echo [4/5] commit + push (source only)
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

:release
if "%NOPUBLISH%"=="1" goto :release_skipped
if "%BUILDONLY%"=="1" goto :release_skipped
where gh >nul 2>nul || goto :no_gh

for %%f in ("release\SpendLens-Setup-%VER%.exe" "release\SpendLens-Portable-%VER%.exe" "SpendLens-%VER%-debug.apk") do (
  if not exist %%f (
    echo [x] %%~nxf is missing - the release would go up without it.
    goto :fail
  )
)

echo.
echo [5/5] GitHub release v%VER% (installers attached)
gh release view "v%VER%" >nul 2>nul
if not errorlevel 1 goto :release_upload
gh release create "v%VER%" --title "SpendLens %VER%" --notes "SpendLens %VER%.\n\nWindows: SpendLens-Setup-%VER%.exe (installer) or SpendLens-Portable-%VER%.exe.\nAndroid: SpendLens-%VER%-debug.apk. Install it once; after that Settings > Updates downloads and installs the next release from inside the app (Android still asks you to confirm)."
if errorlevel 1 goto :fail
:release_upload
gh release upload "v%VER%" "release\SpendLens-Setup-%VER%.exe" "release\SpendLens-Portable-%VER%.exe" "SpendLens-%VER%-debug.apk" --clobber
if errorlevel 1 goto :fail
echo      attached: Setup, Portable, and the debug APK
goto :built

:release_skipped
echo.
echo [5/5] GitHub release skipped (no-publish or build-only)
goto :built

:no_gh
echo [x] gh is not on PATH - cannot attach the installers. Re-run with --no-publish to build only.
goto :fail

:built
echo.
echo ===============================================================
echo   DONE - %NAME% %VER%
if "%BUILDONLY%"=="1" echo   (build only: nothing was committed, pushed or published)
if "%NOPUBLISH%"=="1" echo   (no-publish: installers were built but no GitHub release was made)
echo ===============================================================
popd >nul
if "%CHECK%"=="1" exit /b 0
if "%YES%"=="1" exit /b 0
pause
exit /b 0

:help
echo Usage: release.bat [--yes] [--build-only] [--no-publish] [--check]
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
