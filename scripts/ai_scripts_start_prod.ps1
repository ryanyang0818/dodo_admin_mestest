<#
.SYNOPSIS
可搬移到正式區的 Windows 啟動腳本；依使用者需求沿用 FastAPI dev + Vite dev。
.DESCRIPTION
重點參數集中在下方 param。可修改預設值，也可從桌面捷徑以參數覆寫。
預設專案路徑為本檔所在 scripts 目錄的上一層，沒有寫死磁碟機或電腦名稱。
只負責檢查與啟動，不安裝依賴、不更新程式、不執行資料庫遷移、不停止程序。
檔名 prod 代表部署用途，並未將開發伺服器改為正式 Web Server。
.EXAMPLE
.\ai_scripts_start_prod.ps1 -CheckOnly
.EXAMPLE
.\ai_scripts_start_prod.ps1 -ProjectRoot 'D:\Web\DodoAdmin' -BackendPort 8001 -FrontendPort 5180
.EXAMPLE
.\ai_scripts_start_prod.ps1 -PythonPath 'D:\Web\venv\Scripts\python.exe' -BunPath 'D:\Tools\bun.exe' -CheckOnly
.NOTES
改 Port / IP 後，還須確認 frontend 的 VITE_API_URL、後端的 FRONTEND_HOST 與
BACKEND_CORS_ORIGINS。此腳本不修改 .env；後端仍依現有設定讀取 .env / .env.local。
關閉啟動腳本不會停止兩個 CMD 服務視窗。成功只確認 Port 監聽與程序歸屬。
#>
[CmdletBinding()]
param(
  # ===== 路徑：相對路徑以 ProjectRoot 為基準；BackendEntry 以 BackendDirectory 為基準 =====
  [string]$ProjectRoot = '',                     # 空字串：本腳本所在 scripts 目錄的上一層
  [string]$BackendDirectory = 'backend',
  [string]$FrontendDirectory = 'frontend',
  [string]$PythonPath = '.venv\Scripts\python.exe',
  [string]$BunPath = '',                         # 空字串：自動從 PATH 尋找 bun.exe
  [string]$BackendEntry = 'app\main.py',

  # ===== 網路：0.0.0.0 開放所有 IPv4 介面；127.0.0.1 僅限本機 =====
  [string]$BackendBindAddress = '0.0.0.0',
  [string]$FrontendBindAddress = '0.0.0.0',
  [ValidateRange(1, 65535)][int]$BackendPort = 8000,
  [ValidateRange(1, 65535)][int]$FrontendPort = 5173,

  # ===== 等待與視窗 =====
  [ValidateRange(1, 600)][int]$StartupTimeoutSeconds = 30,
  [ValidateRange(100, 5000)][int]$PollIntervalMilliseconds = 500,
  # 沿用 local 腳本的鎖名稱，避免兩種啟動器同時啟動；獨立專案可指定其他名稱。
  [ValidateNotNullOrEmpty()][string]$MutexName = 'Local\DodoAdmin2LocalLauncher',
  [switch]$CheckOnly,                           # 僅檢查，不啟動服務
  [switch]$NoPause                              # 錯誤時不等待 Enter，適合呼叫端接收 exit code
)

$ErrorActionPreference = 'Stop'
$mutex = $null
$locked = $false

function Resolve-LauncherPath([string]$Value, [string]$BaseDirectory) {
  if ([string]::IsNullOrWhiteSpace($Value)) { throw '路徑不可為空白。' }
  if (-not [IO.Path]::IsPathRooted($Value)) { $Value = Join-Path $BaseDirectory $Value }
  return [IO.Path]::GetFullPath($Value)
}

function Quote-CmdPath([string]$Value) {
  # 引號處理一般空白路徑；拒絕 CMD 會展開或解讀的特殊字元，避免參數成為額外命令。
  if ($Value -match '["%!^&|<>\r\n]') { throw '路徑含不支援的 CMD 特殊字元，請使用一般目錄名稱。' }
  return '"' + $Value + '"'
}

function Get-ServiceListeners([int]$Port) {
  # 先取得監聽清單再篩選，沒有指定 Port 的資料時可正常回傳空集合。
  # 查詢權限不足等錯誤則向外拋出，不把查詢失敗誤認為 Port 空閒。
  return @(Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object { $_.LocalPort -eq $Port })
}

function Test-ProjectProcess([int]$ProcessId, [string]$Kind) {
  $seen = @{}
  while ($ProcessId -gt 0 -and -not $seen.ContainsKey($ProcessId)) {
    $seen[$ProcessId] = $true
    $process = Get-CimInstance Win32_Process -Filter "ProcessId = $ProcessId" -ErrorAction Stop
    if (-not $process) { return $false }
    $command = ([string]$process.CommandLine).Replace('/', '\')
    if ($Kind -eq 'Backend') {
      # Python 路徑須正確，且須為指定入口的 FastAPI dev 命令。
      # 同時接受絕對入口與相對入口，以辨識原本 local 腳本啟動的後端。
      $entryPattern = '"?(?:' + [regex]::Escape($backendEntryPath) + '|' + [regex]::Escape($BackendEntry.Replace('/', '\')) + ')"?(?:\s|$)'
      if ($process.ExecutablePath -eq $PythonPath -and $command -match ('\bfastapi\s+dev\s+' + $entryPattern)) { return $true }
    } elseif ($command.IndexOf($FrontendDirectory.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase) -ge 0 -and $command -match '\bvite\b') {
      return $true
    }
    # 監聽者可能是子程序，向父程序追查；若父 PID 已被重用，不繼續追蹤。
    $parent = Get-CimInstance Win32_Process -Filter "ProcessId = $($process.ParentProcessId)" -ErrorAction Stop
    if (-not $parent -or $parent.CreationDate -gt $process.CreationDate) { return $false }
    $ProcessId = [int]$parent.ProcessId
  }
  return $false
}

function Assert-ProjectListeners($Listeners, [string]$Kind, [int]$Port) {
  foreach ($owner in @($Listeners.OwningProcess | Select-Object -Unique)) {
    if (-not (Test-ProjectProcess $owner $Kind)) {
      throw "$Kind Port $Port 被 PID $owner 占用，無法確認為本專案；未停止任何程序。"
    }
  }
}

function Start-ServiceWindow($Service) {
  $listeners = @(Get-ServiceListeners $Service.Port)
  if ($listeners.Count -gt 0) {
    Assert-ProjectListeners $listeners $Service.Kind $Service.Port
    Write-Host "$($Service.Kind) 已在 Port $($Service.Port) 運行，略過啟動。"
    return
  }
  if ($CheckOnly) {
    Write-Host "$($Service.Kind) Port $($Service.Port) 可用；檢查模式不啟動。"
    return
  }

  # 沿用原有可見 CMD：/d 不載入 AutoRun，/k 保留服務輸出視窗。
  $cmdText = 'title Dodo Admin ' + $Service.Kind + ' & ' + $Service.Command
  Start-Process -FilePath $env:ComSpec -WorkingDirectory $Service.Directory -ArgumentList @('/d', '/k', $cmdText) -WindowStyle Normal
  $deadline = (Get-Date).AddSeconds($StartupTimeoutSeconds)
  do {
    Start-Sleep -Milliseconds $PollIntervalMilliseconds
    $listeners = @(Get-ServiceListeners $Service.Port)
    if ($listeners.Count -gt 0) {
      Assert-ProjectListeners $listeners $Service.Kind $Service.Port
      Write-Host "$($Service.Kind) 已開始監聽 Port $($Service.Port)。"
      return
    }
  } while ((Get-Date) -lt $deadline)
  throw "$($Service.Kind) 等待 $StartupTimeoutSeconds 秒後尚未監聽；請查看 CMD 視窗。程序未被自動終止。"
}

try {
  # ===== 設定解析與共同檢查：完成後才可能啟動任何服務 =====
  if ($BackendPort -eq $FrontendPort) { throw '前後端 Port 不可相同。' }
  foreach ($address in @($BackendBindAddress, $FrontendBindAddress)) {
    $parsedAddress = $null
    if ($address -ne 'localhost' -and -not [Net.IPAddress]::TryParse($address, [ref]$parsedAddress)) {
      throw '監聽位址須為 IP 位址或 localhost。'
    }
  }
  if ([string]::IsNullOrWhiteSpace($ProjectRoot)) { $ProjectRoot = Split-Path -Parent $PSScriptRoot }
  $ProjectRoot = Resolve-LauncherPath $ProjectRoot $PSScriptRoot
  $BackendDirectory = Resolve-LauncherPath $BackendDirectory $ProjectRoot
  $FrontendDirectory = Resolve-LauncherPath $FrontendDirectory $ProjectRoot
  $PythonPath = Resolve-LauncherPath $PythonPath $ProjectRoot
  $backendEntryPath = Resolve-LauncherPath $BackendEntry $BackendDirectory
  if ([string]::IsNullOrWhiteSpace($BunPath)) { $BunPath = (Get-Command bun.exe -CommandType Application -ErrorAction Stop).Source }
  else { $BunPath = Resolve-LauncherPath $BunPath $ProjectRoot }

  foreach ($directory in @($ProjectRoot, $BackendDirectory, $FrontendDirectory)) {
    if (-not (Test-Path -LiteralPath $directory -PathType Container)) { throw "找不到目錄：$directory" }
    $null = Quote-CmdPath $directory
  }
  foreach ($file in @($PythonPath, $BunPath, $backendEntryPath, (Join-Path $FrontendDirectory 'package.json'))) {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "找不到檔案：$file" }
    $null = Quote-CmdPath $file
  }
  $package = Get-Content -LiteralPath (Join-Path $FrontendDirectory 'package.json') -Raw | ConvertFrom-Json
  if ($package.scripts.dev -ne 'vite') { throw '前端 package.json 的 dev 指令須為 vite，請先確認此專案的啟動方式。' }

  $mutex = New-Object System.Threading.Mutex($false, $MutexName)
  try { $locked = $mutex.WaitOne(0) }
  catch [System.Threading.AbandonedMutexException] { $locked = $true }
  if (-not $locked) { Write-Host '另一個啟動器正在執行，本次略過。'; exit 0 }

  Write-Host "專案：$ProjectRoot"
  Write-Host "後端：$BackendDirectory | $BackendBindAddress`:$BackendPort"
  Write-Host "前端：$FrontendDirectory | $FrontendBindAddress`:$FrontendPort"
  Write-Host '模式：FastAPI dev + Vite dev；不修改環境檔、不執行資料庫遷移。'

  $services = @(
    @{ Kind = 'Backend'; Port = $BackendPort; Directory = $BackendDirectory;
       Command = ('{0} -m fastapi dev {1} --host {2} --port {3}' -f (Quote-CmdPath $PythonPath), (Quote-CmdPath $backendEntryPath), $BackendBindAddress, $BackendPort) },
    @{ Kind = 'Frontend'; Port = $FrontendPort; Directory = $FrontendDirectory;
       Command = ('{0} run dev --host {1} --port {2} --strictPort' -f (Quote-CmdPath $BunPath), $FrontendBindAddress, $FrontendPort) }
  )
  # 依序處理後端與前端；單一服務失敗仍繼續下一個，最後統一回報。
  $errors = @()
  foreach ($service in $services) {
    try { Start-ServiceWindow $service }
    catch { $errors += $_.Exception.Message; Write-Host $_.Exception.Message -ForegroundColor Red }
  }
  if ($errors.Count -gt 0) { throw '部分服務檢查或啟動失敗。' }
} catch {
  Write-Host $_.Exception.Message -ForegroundColor Red
  if (-not $CheckOnly -and -not $NoPause) { Read-Host '按 Enter 關閉' | Out-Null }
  exit 1
} finally {
  if ($locked) { $mutex.ReleaseMutex() }
  if ($null -ne $mutex) { $mutex.Dispose() }
}
