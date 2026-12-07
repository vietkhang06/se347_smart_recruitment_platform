param(
    [string]$BaseUrl = "http://localhost:8081/api",
    [string]$FailureBaseUrl = "http://localhost:18082/api",
    [string]$PythonExe = "python",
    [string]$OutDir = ".matching-evidence",
    [string]$ProjectName = "",
    [string]$EnvFile = ""
)

$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$prepFile = Join-Path $OutDir "failure-prep.json"

$composeBase = @()
if ($ProjectName) { $composeBase += @("--project-name", $ProjectName) }
if ($EnvFile) { $composeBase += @("--env-file", $EnvFile) }

function Wait-Endpoint([string]$Url, [int]$Attempts = 40) {
    for ($i = 0; $i -lt $Attempts; $i++) {
        try {
            $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 3
            if ($resp.StatusCode -eq 200) { return $true }
        } catch {}
        Start-Sleep -Seconds 2
    }
    throw "Endpoint did not become ready in time: $Url"
}

Write-Host "=== Phase 1: Healthy backend (TC-L01..TC-L10) ==="
& docker compose @composeBase -f compose.yaml -f compose.matching-test.yaml --profile failure stop backend-matching-failure | Out-Null
& docker compose @composeBase -f compose.yaml -f compose.matching-test.yaml up -d --build database ai-worker backend frontend
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Wait-Endpoint "$BaseUrl/actuator/health/readiness" 45 | Out-Null

& $PythonExe scripts/contract-tests/test_matching_live.py `
    --base $BaseUrl `
    --expect-cv-queued `
    --phase happy `
    --failure-prep $prepFile `
    --allow-write-test-data `
    --out $OutDir
if ($LASTEXITCODE -ne 0) {
    Remove-Item -Force $prepFile -ErrorAction SilentlyContinue
    exit $LASTEXITCODE
}

Write-Host "=== Phase 2: Isolated failure backend (TC-L11) ==="
$liveEc = 1
try {
    & docker compose @composeBase -f compose.yaml -f compose.matching-test.yaml stop backend
    if ($LASTEXITCODE -ne 0) { throw "Failed to stop healthy backend before failure phase" }

    & docker compose @composeBase -f compose.yaml -f compose.matching-test.yaml --profile failure up -d --no-deps --build backend-matching-failure
    if ($LASTEXITCODE -ne 0) { throw "Failed to start backend-matching-failure" }

    Wait-Endpoint "$FailureBaseUrl/actuator/health/liveness" 45 | Out-Null

    & $PythonExe scripts/contract-tests/test_matching_live.py `
        --base $BaseUrl `
        --failure-base $FailureBaseUrl `
        --phase failure `
        --failure-prep $prepFile `
        --allow-write-test-data `
        --out $OutDir
    $liveEc = $LASTEXITCODE
} finally {
    Remove-Item -Force $prepFile -ErrorAction SilentlyContinue
    & docker compose @composeBase -f compose.yaml -f compose.matching-test.yaml --profile failure stop backend-matching-failure | Out-Null
    Write-Host "=== Restoring normal backend & frontend (CV scheduler enabled) ==="
    & docker compose @composeBase -f compose.yaml up -d --force-recreate backend frontend | Out-Null
}

if ($liveEc -ne 0) { exit $liveEc }

Wait-Endpoint "$BaseUrl/actuator/health/readiness" 45 | Out-Null

$summary = Get-Content (Join-Path $OutDir "summary.json") -Raw | ConvertFrom-Json
Write-Host "=== Suite finished with status: $($summary.status) ==="
if ($summary.status -ne "PASS") { exit 1 }
exit 0
