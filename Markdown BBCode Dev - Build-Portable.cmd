@echo off
rem Builds Markdown BBCode Dev as an optimized app in D:\Dev\Apps\Markdown BBCode Dev and opens it. The daily app keeps running, untouched.
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\Publish-Portable.ps1" -Project "%~dp0." -AppName "Markdown BBCode" -Dev -Destination "%~1"
exit /b %errorlevel%
