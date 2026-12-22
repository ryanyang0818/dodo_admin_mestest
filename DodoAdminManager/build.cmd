@echo off
setlocal
pushd "%~dp0" || exit /b 1
"%windir%\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 /win32manifest:src\app.manifest /out:DodoAdminManager.exe /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.Management.dll /r:System.Web.Extensions.dll /r:System.Runtime.Serialization.dll src\*.cs
set result=%errorlevel%
popd
exit /b %result%
