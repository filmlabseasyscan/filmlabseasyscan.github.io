@echo off
title FilmLab Scanner Bridge
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File "%~dp0bridge\ScannerBridge.ps1" %*
if errorlevel 1 pause
