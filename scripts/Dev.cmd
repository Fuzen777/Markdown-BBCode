@echo off
rem Starts Markdown BBCode Dev beside the daily app, with its own data: the UI reloads live, and Rust changes rebuild and restart the app.
cd /d "%~dp0.." || exit /b 1
call npm run tauri dev -- --config src-tauri/tauri.dev.conf.json
