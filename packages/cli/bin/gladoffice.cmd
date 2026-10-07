@echo off
rem gladoffice launcher for the packaged Windows app: <install>\resources\cli\gladoffice.cmd
setlocal
set ELECTRON_RUN_AS_NODE=1
"%~dp0..\..\GladOffice.exe" "%~dp0gladoffice.cjs" %*
endlocal
