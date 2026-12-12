param(
    [string]$BaseUrl = "http://localhost:8081/api",
    [string]$FailureBaseUrl = "http://localhost:18082/api",
    [string]$PythonExe = "python",
    [string]$OutDir = ".matching-evidence",
    [string]$ProjectName = "",
    [string]$EnvFile = "",
    [string]$DockerCmd = "docker",
    [scriptblock]$ProbeFn = $null,
    [int]$HealthAttempts = 45,
    [int]$PollSeconds = 2
)

$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$prepFile = Join-Path $OutDir "failure-prep.json"
$runnerStatusPath = Join-Path $OutDir "runner-status.json"

$composeBase = @()
if ($ProjectName) { $composeBase += @("--project-name", $ProjectName) }
if ($EnvFile) { $composeBase += @("--env-file", $EnvFile) }

function Invoke-Compose([string[]]$ArgsList) {
    $global:LASTEXITCODE = 0
    & $DockerCmd compose @composeBase @ArgsList
    if ($LASTEXITCODE -ne 0) {
        throw "docker compose $($ArgsList -join ' ') failed with exit code $LASTEXITCODE"
    }
}

function Wait-Endpoint([string]$Url, [int]$Attempts) {
    for ($i = 0; $i -lt $Attempts; $i++) {
        try {
            if ($null -ne $ProbeFn) {
                $statusCode = & $ProbeFn $Url
            } else {
                $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 3
                $statusCode = $resp.StatusCode
            }
            if ($statusCode -eq 200) { return $true }
        } catch {}
        if ($PollSeconds -gt 0) { Start-Sleep -Seconds $PollSeconds }
    }
    throw "Endpoint did not become ready in time: $Url"
}

$mainError = $null
$cleanupErrors = @()
$overlayApplied = $false

try {
    Write-Host "=== Phase 1: Healthy backend (TC-L01..TC-L10) ==="
    Invoke-Compose @("-f", "compose.yaml", "-f", "compose.matching-test.yaml", "--profile", "failure", "stop", "backend-matching-failure")
    $overlayApplied = $true
    Invoke-Compose @("-f", "compose.yaml", "-f", "compose.matching-test.yaml", "up", "-d", "--build", "database", "ai-worker", "backend", "frontend")

    Wait-Endpoint "$BaseUrl/actuator/health/readiness" $HealthAttempts | Out-Null

    $global:LASTEXITCODE = 0
    & $PythonExe scripts/contract-tests/test_matching_live.py `
        --base $BaseUrl `
        --expect-cv-queued `
        --phase happy `
        --failure-prep $prepFile `
        --allow-write-test-data `
        --out $OutDir
    if ($LASTEXITCODE -ne 0) {
        throw "Happy phase (test_matching_live.py --phase happy) failed with exit code $LASTEXITCODE"
    }

    Write-Host "=== Phase 2: Isolated failure backend (TC-L11) ==="
    Invoke-Compose @("-f", "compose.yaml", "-f", "compose.matching-test.yaml", "stop", "backend")
    Invoke-Compose @("-f", "compose.yaml", "-f", "compose.matching-test.yaml", "--profile", "failure", "up", "-d", "--no-deps", "--build", "backend-matching-failure")

    Wait-Endpoint "$FailureBaseUrl/actuator/health/liveness" $HealthAttempts | Out-Null

    $global:LASTEXITCODE = 0
    & $PythonExe scripts/contract-tests/test_matching_live.py `
        --base $BaseUrl `
        --failure-base $FailureBaseUrl `
        --phase failure `
        --failure-prep $prepFile `
        --allow-write-test-data `
        --out $OutDir
    if ($LASTEXITCODE -ne 0) {
        throw "Failure phase (test_matching_live.py --phase failure) failed with exit code $LASTEXITCODE"
    }
} catch {
    $mainError = $_.Exception.Message
    Write-Warning "Live suite error: $mainError"
} finally {
    Remove-Item -Force $prepFile -ErrorAction SilentlyContinue
    if ($overlayApplied) {
        Write-Host "=== Cleanup: Stopping failure backend and restoring normal backend/frontend ==="
        try {
            Invoke-Compose @("-f", "compose.yaml", "-f", "compose.matching-test.yaml", "--profile", "failure", "stop", "backend-matching-failure")
        } catch {
            $cleanupErrors += $_.Exception.Message
        }

        if ($cleanupErrors.Count -eq 0) {
            try {
                Invoke-Compose @("-f", "compose.yaml", "up", "-d", "--force-recreate", "backend", "frontend")
                Wait-Endpoint "$BaseUrl/actuator/health/readiness" $HealthAttempts | Out-Null
            } catch {
                $cleanupErrors += $_.Exception.Message
            }
        }
    }

    $runnerStatus = [ordered]@{
        projectName = $ProjectName
        envFile = $EnvFile
        mainError = $mainError
        cleanupErrors = $cleanupErrors
        restored = ($overlayApplied -and $cleanupErrors.Count -eq 0)
    }
    [System.IO.File]::WriteAllText(
        $runnerStatusPath,
        ($runnerStatus | ConvertTo-Json -Depth 4),
        [System.Text.UTF8Encoding]::new($false)
    )
}

if ($mainError -or $cleanupErrors.Count -gt 0) {
    if ($cleanupErrors.Count -gt 0) {
        Write-Error ("Cleanup failed: " + ($cleanupErrors -join "; "))
    }
    exit 1
}

$summaryPath = Join-Path $OutDir "summary.json"
if (-not (Test-Path $summaryPath)) {
    Write-Error "Missing summary.json at $summaryPath"
    exit 1
}
$summary = Get-Content $summaryPath -Raw | ConvertFrom-Json
Write-Host "=== Suite finished with status: $($summary.status) ==="
if ($summary.status -ne "PASS") { exit 1 }
exit 0
