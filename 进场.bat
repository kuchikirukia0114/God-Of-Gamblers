@echo off
cd /d "%~dp0"
title Casino 2D - Enter

rem ============================================================
rem  IMPORTANT: KEEP THIS FILE PURE ASCII.
rem
rem  cmd.exe decodes a batch file byte-by-byte using the console
rem  code page. On a zh-CN machine that is cp936 (GBK) when the
rem  window opens. UTF-8 Chinese bytes get mis-paired as GBK
rem  double-byte chars, which swallows the line breaks and turns
rem  every following command into garbage ("set is not recognized").
rem  Adding "chcp 65001" at the top does not help - cmd re-reads the
rem  script by byte offset, so switching code page mid-file makes the
rem  offsets and the decoding disagree. That is the well known
rem  "chcp 65001 breaks batch files" trap.
rem
rem  So: no Chinese here. The Chinese menu lives in tools\enter.mjs,
rem  where Node prints real UTF-8 after the code page is switched.
rem ============================================================

where node >nul 2>nul
if errorlevel 1 goto no_node

rem Switch the console to UTF-8 so the Node launcher and the server
rem can print Chinese. Safe here because this file is ASCII only:
rem the bytes decode identically under cp936 and cp65001.
chcp 65001 >nul

node tools\enter.mjs

rem Exit codes from enter.mjs:
rem   0  normal exit (server stopped, or user quit)
rem   2  error already reported AND already paused by the launcher
rem   1  unexpected crash - nothing was printed by us, so pause here
rem      to keep the window open for the stack trace.
rem errorlevel is a ">=" test, so check the larger value first.
if errorlevel 2 goto end
if errorlevel 1 goto failed
goto end

:no_node
echo.
echo   [ERROR] Node.js was not found.
echo   Install it from https://nodejs.org/ then run this file again.
echo.
pause
goto end

:failed
echo.
echo   The launcher crashed unexpectedly.
echo   Please copy the message above and send it to the developer.
echo.
pause

:end
