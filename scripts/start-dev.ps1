param(
    [string]$EnvFile = '.env',
    [string]$ProjectName = '',
    [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
Push-Location $projectRoot
try {
    docker info *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Start Docker Desktop before running the development launcher.' }
    if (-not (Test-Path -LiteralPath $EnvFile)) {
        if ($EnvFile -ne '.env') { throw 'The selected private env file does not exist.' }
        Copy-Item -LiteralPath '.env.example' -Destination $EnvFile
        Write-Output 'Created .env; configure private passwords and JWT_SECRET before sharing this environment.'
    }
    # Explicit selection keeps HMR development separate from the static demo configuration.
    $compose = @('compose', '--env-file', $EnvFile, '-f', 'compose.yaml')
    if ($ProjectName) { $compose += @('-p', $ProjectName) }
    docker @compose config -q
    if ($LASTEXITCODE -ne 0) { throw 'Development Compose configuration is invalid.' }
    $configuration = docker @compose config --format json | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0) { throw 'Cannot resolve the development project name.' }
    $resolvedProject = $configuration.name
    docker @compose up -d --build --wait --wait-timeout 300
    if ($LASTEXITCODE -ne 0) { throw 'Development services did not become healthy.' }
    & (Join-Path $PSScriptRoot 'smoke-demo.ps1') -ProjectName $resolvedProject -EnvFile $EnvFile -ComposeFile 'compose.yaml'
    if ($LASTEXITCODE -ne 0) { throw 'Development smoke test failed.' }
    $frontInternal = docker @compose exec -T frontend printenv PORT
    $backInternal = docker @compose exec -T backend printenv BACKEND_CONTAINER_PORT
    $frontPort = ((docker @compose port frontend $frontInternal) -split ':')[-1]
    $backPort = ((docker @compose port backend $backInternal) -split ':')[-1]
    $frontUrl = "http://127.0.0.1:$($frontPort.Trim())"
    Write-Output "READY frontend: $frontUrl"
    Write-Output "READY backend: http://127.0.0.1:$($backPort.Trim())/api"
    Write-Output 'Database and AI worker are private Compose services; health was checked inside their containers.'
    docker @compose ps
    if (-not $NoBrowser) { Start-Process $frontUrl }
} finally {
    Pop-Location
}
