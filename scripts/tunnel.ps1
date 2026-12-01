param([switch]$Stop, [switch]$NoBrowser)

$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
$stateDirectory = Join-Path $taskRoot '.local'
$pidFile = Join-Path $stateDirectory 'tunnel.pid'
$sourceFile = Join-Path $taskRoot 'src\local-proxy.mjs'
$envFile = Join-Path $taskRoot '.env'

if ($Stop) {
  if (-not (Test-Path -LiteralPath $pidFile)) {
    Write-Output 'No background client recorded. Stop a foreground client with Ctrl+C.'
    return
  }
  $clientId = [int](Get-Content -LiteralPath $pidFile -Raw)
  $clientInfo = Get-CimInstance Win32_Process -Filter "ProcessId=$clientId" -ErrorAction SilentlyContinue
  if ($clientInfo -and $clientInfo.Name -eq 'node.exe' -and
      $clientInfo.CommandLine.Contains($sourceFile)) {
    Stop-Process -Id $clientId
    Write-Output 'Tunnel client stopped. Close the separate tunnel browser as well.'
  } elseif ($clientInfo) {
    throw 'Recorded PID belongs to another process; refusing to stop it.'
  } else {
    Write-Output 'Tunnel client is already stopped.'
  }
  return
}

if (-not (Test-Path -LiteralPath $envFile)) { throw 'Configure .env first; see README.md.' }
$portMatch = [regex]::Match((Get-Content -LiteralPath $envFile -Raw), '(?m)^LOCAL_PORT=(\d+)\s*$')
$port = if ($portMatch.Success) { [int]$portMatch.Groups[1].Value } else { 8788 }
if ($port -lt 1024 -or $port -gt 65535) { throw 'Invalid LOCAL_PORT.' }

function Test-TunnelPort {
  $probe = [Net.Sockets.TcpClient]::new()
  try { return $probe.ConnectAsync('127.0.0.1', $port).Wait(500) -and $probe.Connected }
  catch { return $false }
  finally { $probe.Dispose() }
}

if (-not (Test-TunnelPort)) {
  New-Item -ItemType Directory -Path $stateDirectory -Force | Out-Null
  $nodePath = (Get-Command node.exe -ErrorAction Stop).Source
  $clientArguments = @('--use-system-ca', ('--env-file="' + $envFile + '"'), ('"' + $sourceFile + '"'))
  $client = Start-Process -FilePath $nodePath -ArgumentList $clientArguments -WorkingDirectory $taskRoot `
    -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $stateDirectory 'client.stdout.log') `
    -RedirectStandardError (Join-Path $stateDirectory 'client.stderr.log')
  [IO.File]::WriteAllText($pidFile, [string]$client.Id)
  $ready = $false
  for ($attempt = 0; $attempt -lt 10; $attempt++) {
    if ($client.HasExited) { throw 'Client exited; inspect .local/client.stderr.log.' }
    if (Test-TunnelPort) { $ready = $true; break }
    Start-Sleep -Milliseconds 300
  }
  if (-not $ready) { throw 'Client is not ready; inspect .local/client.stderr.log.' }
}
Write-Output "Local proxy ready: http://127.0.0.1:$port"
if ($NoBrowser) { return }

$browserPaths = @(
  'C:\Program Files\Mozilla Firefox\firefox.exe',
  'C:\Program Files (x86)\Mozilla Firefox\firefox.exe',
  (Join-Path $env:LOCALAPPDATA 'Mozilla Firefox\firefox.exe')
)
$browserPath = $browserPaths | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $browserPath) { throw 'Mozilla Firefox not found. Install Firefox or configure a separate browser profile manually.' }
$profilePath = Join-Path $stateDirectory 'tunnel-firefox'
$bypassRules = @('<local>', '10.0.0.0/8', '127.0.0.0/8', '169.254.0.0/16',
  '172.16.0.0/12', '192.168.0.0/16', '[::1]')
$officeSuffix = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().DomainName
if ($officeSuffix -and $officeSuffix -match '^[a-zA-Z0-9.-]+$') {
  $bypassRules += @($officeSuffix, ('.' + $officeSuffix))
}
New-Item -ItemType Directory -Path $profilePath -Force | Out-Null
# Firefox reads user.js at profile startup; keep the normal Firefox profile separate.
$proxyPreferences = @(
  'user_pref("network.proxy.type", 1);',
  'user_pref("network.proxy.http", "127.0.0.1");',
  ('user_pref("network.proxy.http_port", ' + $port + ');'),
  'user_pref("network.proxy.ssl", "127.0.0.1");',
  ('user_pref("network.proxy.ssl_port", ' + $port + ');'),
  ('user_pref("network.proxy.no_proxies_on", ' + (ConvertTo-Json -InputObject ($bypassRules -join ',') -Compress) + ');')
)
[IO.File]::WriteAllLines((Join-Path $profilePath 'user.js'), $proxyPreferences, [Text.UTF8Encoding]::new($false))
$browserArguments = @(
  '-no-remote', '-profile', ('"' + $profilePath + '"'),
  'https://github.com/', 'https://www.youtube.com/watch?v=kqtD5dpn9C8'
)
# This window is interactive: the user controls the tutorial browser.
Start-Process -FilePath $browserPath -ArgumentList $browserArguments | Out-Null
Write-Output 'Opened a separate Firefox profile. Close this tunnel Firefox before launching it again. Windows proxy and VPN settings are unchanged.'
