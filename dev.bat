@echo off
setlocal EnableExtensions
title SpendLens - Dev Server

:: Always work in the folder this file lives in — npm would otherwise install
:: into whatever directory the window was opened in.
pushd "%~dp0"
if errorlevel 1 (
    echo.
    echo  [ERROR] Could not open the SpendLens folder:
    echo          %~dp0
    echo  Copy it to a local disk and run dev.bat from there.
    echo.
    pause
    exit /b 1
)
if not exist "package.json" (
    echo.
    echo  [ERROR] package.json is missing in "%CD%" — this is not the SpendLens folder.
    echo.
    popd
    pause
    exit /b 1
)

echo.
echo  ==========================================================
echo    SPENDLENS - Development Server
echo    http://127.0.0.1:5183
echo.
echo    dev.bat            web app in the browser
echo    dev.bat electron   desktop window (Vite + Electron)
echo  ==========================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
    echo  [ERROR] Node.js was not found on PATH. Install Node 20+ and run this again.
    echo.
    popd
    pause
    exit /b 1
)
for /f "tokens=*" %%v in ('node -v') do set "NODE_VER=%%v"
echo  [1/4] Node %NODE_VER%

if exist "node_modules" (
    echo  [2/4] Dependencies present.
) else (
    echo  [2/4] Installing dependencies...
    call npm install
    if errorlevel 1 (
        echo.
        echo  [ERROR] npm install failed — see the output above.
        echo.
        popd
        pause
        exit /b 1
    )
)

if not exist "src\data\statements.json" (
    echo  [3/4] Statements are not imported yet.
    if exist "statements\"*.pdf (
        echo        Found PDFs in statements\ — importing them now...
        call npm run statements
    ) else (
        echo        No PDFs in statements\ — the app runs on the sheet + snapshot only.
    )
) else (
    echo  [3/4] Statements present.
)

:: Vite is configured with strictPort, so a stale server would stop this one.
for /f "tokens=5" %%a in ('netstat -ano 2^>nul ^| findstr ":5183 " ^| findstr "LISTENING"') do (
    echo        Closing stale server on PID %%a...
    taskkill /f /pid %%a >nul 2>nul
)

echo  [4/4] Starting...
echo.
echo  Press Ctrl+C in this window to stop the server.
echo.

if /i "%~1"=="electron" (
    call npm run electron:dev
) else (
    start "" /min cmd /c "%SystemRoot%\System32\ping.exe -n 4 127.0.0.1 >nul & %SystemRoot%\explorer.exe http://127.0.0.1:5183/"
    call npm run dev
)

if errorlevel 1 (
    echo.
    echo  [ERROR] The server stopped with an error — see the output above.
    pause
)

popd
endlocal
