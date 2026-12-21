@echo off
rem crawler-play.cmd -- double-click to update the test checkout and play it
rem in Electron (tools\crawler-play.cjs says what each step does). A .cmd and
rem not a .ps1 because PowerShell refuses unsigned scripts on the Crawler; this
rem runs the same from Explorer, cmd or PowerShell. 2026-12-21.
setlocal
cd /d "%~dp0.."
node tools\crawler-play.cjs %*
set CODE=%ERRORLEVEL%
rem A double-clicked window closes the instant the script ends, taking the
rem reason for a failure with it. Pause only on failure, so a clean quit
rem from the game still just goes away.
if not "%CODE%"=="0" (
  echo.
  echo crawler-play stopped with exit code %CODE%. The reason is above.
  pause
)
exit /b %CODE%
