$ErrorActionPreference = 'Stop'
Add-Type -Path (Join-Path $PSScriptRoot '..\src\FrontendDiagnostics.cs')
$messages = [System.Collections.Generic.List[string]]::new()
$parser = [DodoAdminManager.FrontendDiagnostics]::new([Action[string]]{param($line) $messages.Add($line)})
# Generate real ESM failures without starting the project or loading its .env.
$node = [System.Diagnostics.ProcessStartInfo]::new((Get-Command node.exe).Source)
$node.UseShellExecute = $false
$node.CreateNoWindow = $true
$node.RedirectStandardError = $true
foreach ($target in @('@dodo-test/no-such-package', './missing-dodo-probe.mjs')) {
    $node.Arguments = "--input-type=module -e ""import '$target'"""
    $proc = [System.Diagnostics.Process]::Start($node)
    $output = $proc.StandardError.ReadToEnd()
    $proc.WaitForExit()
    if ($proc.ExitCode -eq 0) { throw 'Expected missing module error' }
    $proc.Dispose()
    foreach ($line in ($output -split '\r?\n')) { $parser.Accept("frontend dev: $line") }
}
$esc = [char]27
$parser.Accept("frontend dev: $esc[31mfailed to load config from D:\測試 目錄\vite.config.ts$esc[0m")
$parser.Accept("Error [ERR_MODULE_NOT_FOUND]: Cannot find module 'file:///D:/frontend/.vite-temp/vite.config.mjs?token=FILTER_ME' imported from D:\app\index.js")
$parser.Accept("Error: Cannot find module 'https://user:FILTER_ME@example.invalid/file' imported from D:\app\src.js")
$parser.Accept("Error: ENOENT: no such file or directory, open 'D:\app\missing.json'")
$parser.Accept("Error: Cannot find module 'pwd=FILTER_ME'")
$parser.Accept("Authorization: Bearer FILTER_ME")
$parser.Accept("at load (file:///D:/app/router.js:30:9)")
$all = $messages -join [Environment]::NewLine
foreach ($part in @('ERR_MODULE_NOT_FOUND','@dodo-test/no-such-package','missing-dodo-probe.mjs','[eval1]','node:internal/', 'D:\測試 目錄\vite.config.ts', '.vite-temp/vite.config.mjs', 'D:\app\index.js','D:\app\missing.json','router.js:30:9')) {
    if (!$all.Contains($part)) { throw "Missing $part" }
}
if ($all.Contains('FILTER_ME') -or $all.Contains($esc)) { throw 'Unsafe diagnostic output' }
if ([regex]::Matches($all,'ERR_MODULE_NOT_FOUND').Count -ne 1) { throw 'Duplicate code' }
$messages | Select-Object -First 5
"PASS: Node ESM, Vite paths, ANSI, deduplication and redaction"
