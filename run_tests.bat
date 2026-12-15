@echo off
rem Runs the automated test suite headlessly. Exits non-zero on failure.
setlocal
if defined GODOT_EXE goto :run
where godot >nul 2>nul && (set GODOT_EXE=godot) && goto :run
if exist "C:\Program Files\Godot\Godot_v4.3-stable_win64.exe" set "GODOT_EXE=C:\Program Files\Godot\Godot_v4.3-stable_win64.exe"
:run
echo === Logic tests ===
"%GODOT_EXE%" --headless --path "%~dp0" -s tests/run_tests.gd || goto :fail
echo === In-engine integration test ===
"%GODOT_EXE%" --headless --path "%~dp0" res://tests/boot_test.tscn || goto :fail
echo ALL TESTS PASSED
endlocal
exit /b 0
:fail
echo TESTS FAILED
endlocal
exit /b 1
