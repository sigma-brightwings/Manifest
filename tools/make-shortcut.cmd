@echo off
rem make-shortcut.cmd -- double-click once to put a Manifest icon on your
rem Desktop. The icon starts the game in its own window on this checkout
rem (tools\make-shortcut.cjs says why it is that and not a packaged build).
rem Add --start-menu to put one in the Start menu too. 2026-12-21.
setlocal
cd /d "%~dp0.."
node tools\make-shortcut.cjs %*
set CODE=%ERRORLEVEL%
echo.
if not "%CODE%"=="0" echo make-shortcut stopped with exit code %CODE%. The reason is above.
pause
exit /b %CODE%
