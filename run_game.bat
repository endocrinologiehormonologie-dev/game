@echo off
rem PROJECT HORIZON launcher. Set GODOT_EXE to your Godot 4.3 binary, or
rem make sure godot is on PATH.
setlocal
if defined GODOT_EXE goto :run
where godot >nul 2>nul && (set GODOT_EXE=godot) && goto :run
if exist "C:\Program Files\Godot\Godot_v4.3-stable_win64.exe" set "GODOT_EXE=C:\Program Files\Godot\Godot_v4.3-stable_win64.exe"
if not defined GODOT_EXE (
  echo Godot 4.3 not found. Install it or set GODOT_EXE.
  pause
  exit /b 1
)
:run
if exist "builds\ProjectHorizon.exe" (
  start "" "builds\ProjectHorizon.exe"
) else (
  "%GODOT_EXE%" --path "%~dp0"
)
endlocal
