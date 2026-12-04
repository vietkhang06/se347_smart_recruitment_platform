param(
    [string]$BaseUrl = "http://localhost:8081/api",
    [string]$FailureBaseUrl = "http://localhost:18082/api",
    [string]$PythonExe = "python",
    [string]$OutDir = ".matching-evidence"
)

$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$prepFile = Join-Path $OutDir "failure-prep.json"

Write-Host "=== Phase 1: Healthy backend (TC-L01..TC-L10) ==="
docker compose -f compose.yaml -f compose.matching-test.yaml --profile failure stop backend-matching-failure | Out-Null
docker compose -f compose.yaml -f compose.matching-test.yaml up -d --build database ai-worker backend frontend
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

for ($i = 0; $i -lt 40; $i++) {
    try {
        $resp = Invoke-WebRequest -Uri "$BaseUrl/actuator/health/readiness" -UseBasicParsing -TimeoutSec 3
        if ($resp.StatusCode -eq 200) { break }
    } catch {}
    Start-Sleep -Seconds 2
}

& $PythonExe scripts/contract-tests/test_matching_live.py `
    --base $BaseUrl `
    --expect-cv-queued `
    --phase happy `
    --failure-prep $prepFile `
    --allow-write-test-data `
    --out $OutDir
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "=== Phase 2: Isolated failure backend (TC-L11) ==="
docker compose -f compose.yaml -f compose.matching-test.yaml stop backend
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

docker compose -f compose.yaml -f compose.matching-test.yaml --profile failure up -d --no-deps --build backend-matching-failure
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

try {
    for ($i = 0; $i -lt 40; $i++) {
        try {
            $resp = Invoke-WebRequest -Uri "$FailureBaseUrl/actuator/health/liveness" -UseBasicParsing -TimeoutSec 3
            if ($resp.StatusCode -eq 200) { break }
        } catch {}
        Start-Sleep -Seconds 2
    }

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
    docker compose -f compose.yaml -f compose.matching-test.yaml --profile failure stop backend-matching-failure | Out-Null
    docker compose -f compose.yaml -f compose.matching-test.yaml start backend | Out-Null
}

if ($liveEc -ne 0) { exit $liveEc }

for ($i = 0; $i -lt 30; $i++) {
    try {
        $resp = Invoke-WebRequest -Uri "$BaseUrl/actuator/health/readiness" -UseBasicParsing -TimeoutSec 3
        if ($resp.StatusCode -eq 200) { break }
    } catch {}
    Start-Sleep -Seconds 2
}

$summary = Get-Content (Join-Path $OutDir "summary.json") -Raw | ConvertFrom-Json
Write-Host "=== Suite finished with status: $($summary.status) ==="
if ($summary.status -ne "PASS") { exit 1 }
exit 0
