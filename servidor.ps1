param([ValidateSet('iniciar','detener')][string]$Accion = 'iniciar')
$ErrorActionPreference = 'Stop'
$project = $PSScriptRoot
$scriptPath = Join-Path $project 'local.mjs'
$runtime = Join-Path $project '.runtime'
$pidFile = Join-Path $runtime 'servidor.json'
function Get-OwnedServer {
    if (!(Test-Path -LiteralPath $pidFile)) { return $null }
    try {
        $record = Get-Content -LiteralPath $pidFile -Raw | ConvertFrom-Json
        $process = Get-Process -Id $record.pid -ErrorAction Stop
        $details = Get-CimInstance Win32_Process -Filter "ProcessId = $($record.pid)"
        if ($process.StartTime.ToUniversalTime().Ticks.ToString() -eq $record.started -and $details.Name -eq 'node.exe' -and $details.CommandLine.Contains($scriptPath)) { return $process }
    } catch {}
    Remove-Item -LiteralPath $pidFile -Force -ErrorAction SilentlyContinue
    return $null
}
try {
    $running = Get-OwnedServer
    if ($Accion -eq 'detener') {
        if ($running) {
            Stop-Process -Id $running.Id -ErrorAction Stop
            $running.WaitForExit(5000) | Out-Null
            Remove-Item -LiteralPath $pidFile -Force -ErrorAction SilentlyContinue
            Write-Host 'Servidor SpotiCola detenido.'
        } else { Write-Host 'SpotiCola no esta iniciado por este lanzador.' }
        exit 0
    }
    if ($running) { Write-Host 'SpotiCola ya esta activo: http://127.0.0.1:3217/admin'; exit 0 }
    $node = (Get-Command node.exe -ErrorAction Stop).Source
    if ([version]((& $node --version).TrimStart('v')) -lt [version]'24.0.0') { throw 'Se requiere Node.js 24 o superior.' }
    if (!(Test-Path -LiteralPath (Join-Path $project 'node_modules'))) { throw 'Faltan dependencias. Ejecuta npm install en esta carpeta.' }
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Any,3217)
    try { $listener.Start() } catch { throw 'El puerto 3217 ya esta ocupado. No se modifico el otro proceso.' } finally { $listener.Stop() }
    Push-Location -LiteralPath $project
    try { & $node (Join-Path $project 'build.mjs'); if ($LASTEXITCODE -ne 0) { throw 'No se pudo construir la aplicacion.' } } finally { Pop-Location }
    New-Item -ItemType Directory -Path $runtime -Force | Out-Null
    $process = Start-Process -FilePath $node -ArgumentList ('"' + $scriptPath + '"') -WorkingDirectory $project -WindowStyle Hidden -RedirectStandardOutput (Join-Path $runtime 'servidor.log') -RedirectStandardError (Join-Path $runtime 'errores.log') -PassThru
    @{pid=$process.Id;started=$process.StartTime.ToUniversalTime().Ticks.ToString()} | ConvertTo-Json | Set-Content -LiteralPath $pidFile
    $healthy = $false
    for ($attempt=0; $attempt -lt 20; $attempt++) {
        if ($process.HasExited) { break }
        try { $response = Invoke-WebRequest -Uri 'http://127.0.0.1:3217/admin' -UseBasicParsing -TimeoutSec 1; if ($response.StatusCode -eq 200) { $healthy=$true;break } } catch {}
        Start-Sleep -Milliseconds 250
    }
    if (!$healthy) {
        if (!$process.HasExited) { Stop-Process -Id $process.Id }
        Remove-Item -LiteralPath $pidFile -Force -ErrorAction SilentlyContinue
        throw 'El servidor no arranco. Revisa .runtime\errores.log.'
    }
    Write-Host 'Servidor SpotiCola iniciado: http://127.0.0.1:3217/admin'
    Write-Host 'Para detenerlo, ejecuta detener.bat. Las salas se conservan hasta su vencimiento de 24 horas.'
    exit 0
} catch { Write-Host ('Error: ' + $_.Exception.Message) -ForegroundColor Red; exit 1 }
