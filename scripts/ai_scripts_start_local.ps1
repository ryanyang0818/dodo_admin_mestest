# 啟動內網開發環境；登入與桌面捷徑共用此入口。
# 流程：取得啟動鎖 → 檢查環境 → 依序處理後端、前端 → 彙整結果 → 釋放鎖。
# 本腳本只啟動服務，不會停止既有程序或安裝套件。
# -CheckOnly：仍檢查環境與 Port 歸屬，但不開啟 CMD、不啟動服務。
param([switch]$CheckOnly)

# 將一般非終止錯誤交給 try/catch；個別指令仍可用 -ErrorAction 覆寫。
$ErrorActionPreference = 'Stop'
# $PSScriptRoot 是 scripts 目錄；取上一層作為專案根目錄，不依賴目前工作目錄。
$projectRoot = Split-Path -Parent $PSScriptRoot
# 使用本專案虛擬環境中的 Python，避免選到系統其他版本。
$pythonPath = Join-Path $projectRoot '.venv\Scripts\python.exe'
# Mutex 是啟動流程鎖，不是服務狀態；Local 限同一 Windows 工作階段。
# 名稱含 DodoAdmin2 只是識別字，實際專案仍由 $projectRoot 決定。
$mutex = New-Object System.Threading.Mutex($false, 'Local\DodoAdmin2LocalLauncher')
$locked = $false

# 沿程序父子關係確認服務屬於本專案；無法確認時保守視為占用。
function Test-ProjectProcess($processId, $kind) {
  # 記住走訪過的 PID，避免程序關係異常時反覆查詢。
  $seen = @{}
  while ($processId -gt 0 -and -not $seen.ContainsKey($processId)) {
    $seen[$processId] = $true
    $process = Get-CimInstance Win32_Process -Filter "ProcessId = $processId"
    if (-not $process) { return $false }
    $command = [string]$process.CommandLine
    # 後端須符合專案 Python 路徑及 FastAPI 命令；前端須含專案路徑及 vite 字樣。
    if ($kind -eq 'Backend') {
      if ($process.ExecutablePath -eq $pythonPath -and $command -match 'fastapi\s+dev\s+.*app[\\/]main\.py') { return $true }
    } elseif ($command.IndexOf($projectRoot, [StringComparison]::OrdinalIgnoreCase) -ge 0 -and $command -match 'vite') {
      return $true
    }
    # Port 可能由子程序監聽，因此往父程序追查是否為本專案所啟動。
    $processId = [int]$process.ParentProcessId
  }
  return $false
}

# 檢查連接埠後開啟可見 CMD；等待監聽完成，避免連點競爭。
function Start-DevWindow($kind, $port, $directory, $command) {
  # 查詢監聽者；SilentlyContinue 會抑制查詢錯誤，空結果不是完整的健康檢查。
  $listeners = @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
  if ($listeners.Count -gt 0) {
    # 去除重複 PID；所有監聽者都須屬於本專案，否則報錯且不終止任何程序。
    foreach ($owner in @($listeners.OwningProcess | Select-Object -Unique)) {
      if (-not (Test-ProjectProcess $owner $kind)) {
        throw "$kind port $port is occupied by PID $owner; ownership cannot be confirmed. No process was stopped."
      }
    }
    Write-Host "$kind already running on port $port; skipped."
    return
  }
  # Port 空閒時，檢查模式在此返回；若有占用，前面仍會檢查程序歸屬。
  if ($CheckOnly) {
    Write-Host "$kind port $port is available."
    return
  }
  # 同一 Windows 工作階段以 Mutex 防重複；跨工作階段靠 Port 檢查與 strictPort 防護。
  # ComSpec 通常是 cmd.exe；/d 關閉 CMD AutoRun，/k 讓指令結束後保留視窗。
  # title 設定標題，& 接續執行命令；WorkingDirectory 指定相對路徑基準。
  $cmdText = 'title Dodo Admin ' + $kind + ' & ' + $command
  Start-Process -FilePath $env:ComSpec -WorkingDirectory $directory -ArgumentList @('/d', '/k', $cmdText) -WindowStyle Normal
  # 每個服務各等約 30 秒；查詢本身也耗時，不是嚴格的總時間上限。
  $deadline = (Get-Date).AddSeconds(30)
  do {
    # 每輪先等 0.5 秒再查 Port；監聽後再次確認歸屬，避免誤認其他程序。
    Start-Sleep -Milliseconds 500
    $listeners = @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
    if ($listeners.Count -gt 0) {
      foreach ($owner in @($listeners.OwningProcess | Select-Object -Unique)) {
        if (-not (Test-ProjectProcess $owner $kind)) { throw "$kind port $port was taken by another process (PID $owner)." }
      }
      # 成功只表示 Port 已監聽且歸屬正確，不保證 HTTP、登入或資料庫正常。
      Write-Host "$kind listening on port $port."
      return
    }
  } while ((Get-Date) -lt $deadline)
  # 逾時只報錯，不關閉 CMD 或清除已啟動的程序，需查看服務視窗。
  throw "$kind did not listen on port $port within 30 seconds. Check its CMD window before retrying."
}

try {
  # 不等待鎖；若其他啟動流程持有同名鎖，直接略過並 exit 0。
  $locked = $mutex.WaitOne(0)
  if (-not $locked) {
    Write-Host 'Another launcher is starting Dodo Admin; skipped.'
    exit 0
  }
  # 共用前置檢查：Python 檔案及 PATH 中的 bun.exe 都要存在；CheckOnly 也會檢查。
  # 此處失敗直接進外層 catch，尚未開始處理任何服務。
  if (-not (Test-Path -LiteralPath $pythonPath -PathType Leaf)) { throw "Python not found: $pythonPath" }
  $bunPath = (Get-Command bun.exe -ErrorAction Stop).Source
  $errors = @()
  # 依序處理後端 8000，再處理前端 5173，不是平行啟動。
  # 0.0.0.0 監聽所有 IPv4 網路介面；外部連線仍受防火牆與網路設定影響。
  # 兩者皆為開發模式；Vite 的 --strictPort 禁止 Port 被占用時自動換號。
  foreach ($service in @(
    @{ Kind = 'Backend'; Port = 8000; Directory = 'backend'; Command = ('"{0}" -m fastapi dev app\main.py --host 0.0.0.0 --port 8000' -f $pythonPath) },
    @{ Kind = 'Frontend'; Port = 5173; Directory = 'frontend'; Command = ('"{0}" run dev --host 0.0.0.0 --port 5173 --strictPort' -f $bunPath) }
  )) {
    try {
      $directory = Join-Path $projectRoot $service.Directory
      if (-not (Test-Path -LiteralPath $directory -PathType Container)) { throw "Directory not found: $directory" }
      Start-DevWindow $service.Kind $service.Port $directory $service.Command
    } catch {
      # 單一服務失敗只收集錯誤，仍繼續下一個服務，不回滾已成功啟動者。
      $errors += $_.Exception.Message
      Write-Host $_.Exception.Message -ForegroundColor Red
    }
  }
  # 全部處理後，只要有一個服務失敗，就統一回報失敗。
  if ($errors.Count -gt 0) { throw 'Some services could not be started.' }
} catch {
  Write-Host $_.Exception.Message -ForegroundColor Red
  # 一般模式等待 Enter 讓人閱讀錯誤；CheckOnly 不等待，直接 exit 1。
  if (-not $CheckOnly) { Read-Host 'Press Enter to close' | Out-Null }
  exit 1
} finally {
  # finally 負責收尾：僅取得鎖者可釋放鎖，接著處置 Mutex。
  # 釋放鎖不會停止已開啟的 CMD、FastAPI 或 Vite。
  if ($locked) { $mutex.ReleaseMutex() }
  $mutex.Dispose()
}
