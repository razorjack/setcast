@echo off
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -NoExit -File "%~dp0scripts\windows.ps1" %*
