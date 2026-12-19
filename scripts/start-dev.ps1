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
    # The frontend source is bind-mounted for Vite HMR. Backend and AI source are
    # baked into images, so rebuild only when their build inputs have changed.
    $buildInputs = @(
        'backend/Dockerfile', 'backend/.dockerignore', 'backend/pom.xml', 'backend/src',
        'ai-worker/Dockerfile', 'ai-worker/.dockerignore', 'ai-worker/requirements.txt', 'ai-worker/app',
        'frontend/Dockerfile.dev', 'frontend/package.json', 'frontend/package-lock.json'
    )
    $inputLines = foreach ($relative in $buildInputs) {
        $path = Join-Path $projectRoot $relative
        if (-not (Test-Path -LiteralPath $path)) { throw "Missing build input: $relative" }
        $files = if (Test-Path -LiteralPath $path -PathType Container) {
            Get-ChildItem -LiteralPath $path -File -Recurse
        } else { @(Get-Item -LiteralPath $path) }
        foreach ($file in $files) {
            $name = $file.FullName.Substring($projectRoot.Length).TrimStart('\', '/').Replace('\', '/')
            "$name $((Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash)"
        }
    }
    $inputText = ($inputLines | Sort-Object) -join "`n"
    $hasher = [Security.Cryptography.SHA256]::Create()
    try {
        $inputHash = [BitConverter]::ToString($hasher.ComputeHash([Text.Encoding]::UTF8.GetBytes($inputText))).Replace('-', '')
    } finally { $hasher.Dispose() }
    $stateName = ($resolvedProject -replace '[^A-Za-z0-9_-]', '_')
    $stateDir = Join-Path $projectRoot '.git/info'
    if (-not (Test-Path -LiteralPath $stateDir -PathType Container)) {
        $stateDir = Join-Path $env:LOCALAPPDATA 'MatchaJob/start-dev'
    }
    $stateFile = Join-Path $stateDir "build-$stateName.sha256"
    $previousHash = if (Test-Path -LiteralPath $stateFile) { (Get-Content -LiteralPath $stateFile -Raw).Trim() } else { '' }
    $needsBuild = $previousHash -ne $inputHash
    # Check before a build so another local stack cannot cause a late bind failure.
    $runningIds = @(docker ps -q)
    if ($LASTEXITCODE -ne 0) { throw 'Cannot inspect running containers.' }
    $runningContainers = @()
    if ($runningIds.Count) {
        $runningContainers = docker inspect @runningIds | ConvertFrom-Json
        if ($LASTEXITCODE -ne 0) { throw 'Cannot inspect container port ownership.' }
    }
    foreach ($service in $configuration.services.PSObject.Properties) {
        foreach ($port in $service.Value.ports) {
            if (-not $port.published -or $port.protocol -eq 'udp') { continue }
            $published = [int]$port.published
            $sameService = $false
            foreach ($container in $runningContainers) {
                foreach ($binding in $container.NetworkSettings.Ports.PSObject.Properties) {
                    foreach ($endpoint in $binding.Value) {
                        if ([int]$endpoint.HostPort -ne $published) { continue }
                        $labels = $container.Config.Labels
                        if ($labels.'com.docker.compose.project' -eq $resolvedProject -and
                            $labels.'com.docker.compose.service' -eq $service.Name) {
                            $sameService = $true
                        } else {
                            throw "Port $published for $($service.Name) is occupied by $($container.Name.TrimStart('/')). Stop that container if appropriate, or configure different host ports and matching frontend API/CORS URLs. No containers were stopped."
                        }
                    }
                }
            }
            if (-not $sameService) {
                $listener = $null
                try {
                    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Any, $published)
                    $listener.Start()
                } catch {
                    throw "Port $published for $($service.Name) is unavailable. Release it or configure a different host port before starting."
                } finally {
                    if ($listener) { $listener.Stop() }
                }
            }
        }
    }
    $upArgs = @('up', '-d', '--wait', '--wait-timeout', '300')
    if ($needsBuild) { $upArgs += '--build' }
    Write-Output $(if ($needsBuild) { 'Build inputs changed; building images.' } else { 'Build inputs unchanged; reusing images and containers.' })
    docker @compose @upArgs
    if ($LASTEXITCODE -ne 0) {
        $backendLog = docker @compose logs --no-color --tail 250 backend 2>&1 | Out-String
        if ($backendLog -match 'Migration checksum mismatch for migration version (\d+)') {
            throw "Database migration V$($Matches[1]) checksum differs from this source. Keep the existing database and use the copy/reconciliation runbook before retrying. Do not reset volumes or run Flyway repair blindly."
        }
        throw 'Development services did not become healthy. Inspect docker compose ps and the failing service logs.'
    }
    & (Join-Path $PSScriptRoot 'smoke-demo.ps1') -ProjectName $resolvedProject -EnvFile $EnvFile -ComposeFile 'compose.yaml'
    if ($LASTEXITCODE -ne 0) { throw 'Development smoke test failed.' }
    if ($needsBuild) {
        New-Item -ItemType Directory -Path $stateDir -Force | Out-Null
        Set-Content -LiteralPath $stateFile -Value $inputHash -NoNewline
    }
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
