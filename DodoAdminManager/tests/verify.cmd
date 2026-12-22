@echo off
setlocal
pushd "%~dp0.." || exit /b 1
if not exist tests\out mkdir tests\out
"%windir%\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:exe /main:DodoAdminManager.Verify /platform:x64 /codepage:65001 /win32manifest:src\app.manifest /out:tests\out\Verify.exe /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.Management.dll /r:System.Web.Extensions.dll /r:System.Runtime.Serialization.dll src\*.cs tests\Verify.cs
if errorlevel 1 exit /b 1
tests\out\Verify.exe
set result=%errorlevel%
popd
exit /b %result%
