$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSCommandPath
$python = Join-Path $projectRoot '.venv\Scripts\python.exe'
$frontend = Join-Path $projectRoot 'frontend'

if (-not (Test-Path -LiteralPath $python)) {
    throw 'Python environment is missing. Run the installation steps in README.md first.'
}
if (-not (Test-Path -LiteralPath (Join-Path $frontend 'node_modules'))) {
    throw 'Frontend dependencies are missing. Run npm install in the frontend folder first.'
}
$npm = (Get-Command npm.cmd -ErrorAction Stop).Source

if ((Get-NetTCPConnection -State Listen -LocalPort 8001, 5173 -ErrorAction SilentlyContinue)) {
    throw 'Ports 8001 or 5173 are already in use. Stop the previous servers before starting this launcher.'
}

$backendProcess = $null
$frontendProcess = $null
try {
    $backendProcess = Start-Process -FilePath $python -ArgumentList '-m', 'backend.main' -WorkingDirectory $projectRoot -NoNewWindow -PassThru
    $frontendProcess = Start-Process -FilePath $npm -ArgumentList 'run', 'dev' -WorkingDirectory $frontend -NoNewWindow -PassThru
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        if ($backendProcess.HasExited -or $frontendProcess.HasExited) { throw 'A server exited during startup.' }
        if ((Get-NetTCPConnection -State Listen -LocalPort 8001 -ErrorAction SilentlyContinue) -and
            (Get-NetTCPConnection -State Listen -LocalPort 5173 -ErrorAction SilentlyContinue)) {
            Start-Process 'http://127.0.0.1:5173/'
            Write-Host 'LLM Council is running. Close this terminal or press Ctrl+C to stop both servers.'
            while (-not $backendProcess.HasExited -and -not $frontendProcess.HasExited) {
                Start-Sleep -Milliseconds 500
            }
            throw 'A server stopped unexpectedly.'
        }
        Start-Sleep -Milliseconds 500
    }
    throw 'LLM Council did not start. Check that ports 8001 and 5173 are available.'
} finally {
    if ($frontendProcess -and -not $frontendProcess.HasExited) { taskkill.exe /PID $frontendProcess.Id /T /F | Out-Null }
    if ($backendProcess -and -not $backendProcess.HasExited) { taskkill.exe /PID $backendProcess.Id /T /F | Out-Null }
}
