# Локальный сервер для проверки ДентПульса на iPhone.
# Запуск: двойной клик по serve.cmd или
# powershell -ExecutionPolicy Bypass -File .\serve.ps1

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$port = 8080

$candidates = @(
  (Join-Path $env:USERPROFILE '.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe'),
  (Get-Command python -ErrorAction SilentlyContinue).Source,
  (Get-Command py -ErrorAction SilentlyContinue).Source
)

$python = $null
foreach ($candidate in $candidates) {
  if ($candidate -and (Test-Path -LiteralPath $candidate) -and $candidate -notmatch 'WindowsApps') {
    $python = $candidate
    break
  }
}

if (-not $python) {
  Write-Host 'Python не найден. Установите Python или загрузите приложение на хостинг (см. README).' -ForegroundColor Red
  Read-Host 'Нажмите Enter, чтобы закрыть'
  exit 1
}

$ip = $null
try {
  $cfg = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq 'Up' } | Select-Object -First 1
  if ($cfg) { $ip = $cfg.IPv4Address.IPAddress }
} catch { }

Write-Host ''
Write-Host '  ДентПульс — локальный сервер' -ForegroundColor Cyan
Write-Host "  На компьютере:  http://localhost:$port"
if ($ip) {
  Write-Host "  На iPhone:      http://${ip}:$port" -ForegroundColor Green
  Write-Host '  (iPhone и компьютер должны быть в одной Wi-Fi сети)'
} else {
  Write-Host '  Не удалось определить IP — посмотрите адрес в ipconfig.'
}
Write-Host ''
Write-Host '  Если Windows спросит про доступ к сети — разрешите для частных сетей.'
Write-Host '  Остановить сервер: Ctrl+C'
Write-Host ''

& $python -m http.server $port --bind 0.0.0.0 --directory $root


