param(
    [string]$ProjectName = 'matchajob-demo',
    [string]$EnvFile = '.env',
    [string]$ComposeFile = '',
    [int]$TimeoutSeconds = 180
)

$ErrorActionPreference = 'Stop'
$compose = @('compose', '--env-file', $EnvFile, '-p', $ProjectName)
if ($ComposeFile) { $compose += @('-f', $ComposeFile) }
$services = @('database', 'ai-worker', 'backend', 'frontend')
$deadline = (Get-Date).AddSeconds($TimeoutSeconds)
$failed = $false

foreach ($service in $services) {
    $healthy = $false
    do {
        $id = docker @compose ps -q $service
        if ($LASTEXITCODE -eq 0 -and $id) {
            $state = docker inspect --format '{{.State.Health.Status}}' $id
            if ($LASTEXITCODE -eq 0 -and $state -eq 'healthy') { $healthy = $true; break }
        }
        Start-Sleep -Seconds 2
    } while ((Get-Date) -lt $deadline)
    if ($healthy) { Write-Output "PASS $service healthy" }
    else { Write-Output "FAIL $service healthy"; $failed = $true }
}

if (-not $failed) {
    try {
        $frontInternalPort = docker @compose exec -T frontend printenv PORT
        $backInternalPort = docker @compose exec -T backend printenv BACKEND_CONTAINER_PORT
        if (-not $frontInternalPort -or -not $backInternalPort) { throw 'container ports not configured' }
        $frontPort = ((docker @compose port frontend $frontInternalPort) -split ':')[-1]
        $backPort = ((docker @compose port backend $backInternalPort) -split ':')[-1]
        if (-not $frontPort -or -not $backPort) { throw 'published ports not found' }
        $front = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$frontPort/" -TimeoutSec 15
        if ($front.StatusCode -ne 200 -or $front.Content -notmatch '<html') { throw 'frontend response invalid' }
        Write-Output 'PASS frontend HTTP'
        $mode = docker @compose exec -T frontend printenv VITE_DATA_SOURCE
        $apiBase = docker @compose exec -T frontend printenv VITE_API_BASE_URL
        if ($mode -ne 'api' -or -not $apiBase) { throw 'frontend API configuration invalid' }
        $servingMode = docker @compose exec -T frontend sh -c 'printf %s "${FRONTEND_SERVING_MODE:-dev}"'
        if ($servingMode -eq 'static') {
            $builtConfig = Invoke-RestMethod -Uri "http://127.0.0.1:$frontPort/build-config.json" -TimeoutSec 15
            if ($builtConfig.data_source -ne $mode -or $builtConfig.api_base_url -ne $apiBase) {
                throw 'frontend bundle configuration differs from runtime env; rebuild frontend with the current VITE_* values'
            }
            $entry = [regex]::Match($front.Content, '<script[^>]+src="([^"]+)"')
            if (-not $entry.Success) { throw 'frontend JavaScript entry not found' }
            $entryUrl = [Uri]::new([Uri]"http://127.0.0.1:$frontPort/", $entry.Groups[1].Value)
            $asset = Invoke-WebRequest -UseBasicParsing -Uri $entryUrl -TimeoutSec 15
            if ($asset.StatusCode -ne 200 -or $asset.Headers['Content-Type'] -notmatch 'javascript') {
                throw 'frontend JavaScript entry unavailable or invalid MIME type'
            }
            Write-Output 'PASS frontend built API configuration and JavaScript asset'
        }
        $browserApi = Invoke-RestMethod -Uri "$($apiBase.TrimEnd('/'))/actuator/health/readiness" -TimeoutSec 15
        if ($browserApi.status -ne 'UP') { throw 'frontend API URL cannot reach backend' }
        Write-Output 'PASS frontend API URL'
        $back = Invoke-RestMethod -Uri "http://127.0.0.1:$backPort/api/actuator/health/readiness" -TimeoutSec 15
        if ($back.status -ne 'UP') { throw 'backend not ready' }
        Write-Output 'PASS backend readiness (DB/pgvector)'
        $ai = docker @compose exec -T ai-worker python -c "import json,urllib.request; print(json.load(urllib.request.urlopen('http://127.0.0.1:8000/health/ready',timeout=5))['status'])"
        if ($LASTEXITCODE -ne 0 -or $ai -ne 'ready') { throw 'AI not ready' }
        Write-Output 'PASS AI readiness'
        docker @compose exec -T database pg_isready -h 127.0.0.1 | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'database not ready' }
        Write-Output 'PASS database readiness'
    } catch {
        Write-Output "FAIL HTTP/readiness: $($_.Exception.Message)"
        $failed = $true
    }
}

if ($failed) { exit 1 }
Write-Output 'PASS smoke demo'
