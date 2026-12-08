$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$runner = Join-Path $PSScriptRoot "run_matching_live_suite.ps1"
$tmpRoot = Join-Path $env:TEMP ("p7-runner-harness-" + [Guid]::NewGuid().ToString("N").Substring(0, 8))
New-Item -ItemType Directory -Force -Path $tmpRoot | Out-Null

function Assert-True([bool]$Cond, [string]$Msg) {
    if (-not $Cond) { throw "ASSERTION FAILED: $Msg" }
}

function Invoke-HarnessCase {
    param(
        [string]$Name,
        [int]$ReadinessMode = 200,
        [int]$HappyPyExit = 0,
        [int]$FailurePyExit = 0,
        [switch]$RestoreFail
    )
    $caseDir = Join-Path $tmpRoot $Name
    $outDir = Join-Path $caseDir "out"
    $logFile = Join-Path $caseDir "calls.log"
    New-Item -ItemType Directory -Force -Path $outDir | Out-Null

    $mockDocker = Join-Path $caseDir "mock-docker.cmd"
    $mockPy = Join-Path $caseDir "mock-python.cmd"

    $restoreCheck = if ($RestoreFail) {
        "echo %* | findstr /C:`"--force-recreate`" >nul && exit /b 9"
    } else {
        "rem ok"
    }

    @"
@echo off
echo docker %*>>"$logFile"
$restoreCheck
exit /b 0
"@ | Set-Content -Path $mockDocker -Encoding ASCII

    @"
@echo off
echo python %*>>"$logFile"
echo %* | findstr /C:"--phase happy" >nul
if %errorlevel%==0 exit /b $HappyPyExit
echo {"status":"PASS","cases":[],"resources":{}}>"$outDir\summary.json"
exit /b $FailurePyExit
"@ | Set-Content -Path $mockPy -Encoding ASCII

    $probeCalls = 0
    $probeFn = {
        param($url)
        $script:probeCalls++
        if ($ReadinessMode -eq 503 -and $url -like "*readiness*") { return 503 }
        return 200
    }.GetNewClosure()

    Push-Location $repoRoot
    try {
        & powershell -NoProfile -ExecutionPolicy Bypass -Command `
            "& '$runner' -ProjectName 'harness-proj' -EnvFile '.env.p7-test.local' -DockerCmd '$mockDocker' -PythonExe '$mockPy' -OutDir '$outDir' -HealthAttempts 2 -PollSeconds 0 -ProbeFn { param(`$u) if ('$ReadinessMode' -eq '503' -and `$u -like '*readiness*') { return 503 }; return 200 }"
        $ec = $LASTEXITCODE
    } finally {
        Pop-Location
    }

    $calls = Get-Content $logFile
    $status = Get-Content (Join-Path $outDir "runner-status.json") -Raw | ConvertFrom-Json
    return @{ ExitCode = $ec; Calls = $calls; Status = $status }
}

try {
    # 1. Phase 1 readiness fail -> nonzero, cleanup runs, restores compose.yaml, records mainError
    $c1 = Invoke-HarnessCase -Name "phase1-readiness-fail" -ReadinessMode 503
    Assert-True ($c1.ExitCode -ne 0) "Case 1 must exit nonzero"
    Assert-True ($c1.Status.mainError -like "*did not become ready*") "Case 1 must record readiness mainError"
    Assert-True ($c1.Status.cleanupErrors.Count -eq 1) "Case 1 restore readiness also fails as expected"
    Assert-True ([bool]($c1.Calls | Where-Object { $_ -like "*--project-name harness-proj --env-file .env.p7-test.local -f compose.yaml up -d --force-recreate backend frontend*" })) "Case 1 must attempt normal restore"
    Write-Host "PASS H1: Phase 1 readiness fail triggers cleanup and preserves mainError"

    # 2. Happy tests fail -> nonzero, cleanup stops failure backend and restores normal backend
    $c2 = Invoke-HarnessCase -Name "happy-fail" -HappyPyExit 1
    Assert-True ($c2.ExitCode -ne 0) "Case 2 must exit nonzero"
    Assert-True ($c2.Status.mainError -like "*--phase happy*") "Case 2 must record happy mainError"
    Assert-True ($c2.Status.restored -eq $true) "Case 2 must restore normal backend"
    Assert-True (-not ($c2.Calls | Where-Object { $_ -like "*--phase failure*" })) "Case 2 must not run phase failure"
    Write-Host "PASS H2: Happy test fail triggers cleanup/restore without running Phase 2"

    # 3. Phase 2 fail -> nonzero, stops failure backend before restoring normal backend
    $c3 = Invoke-HarnessCase -Name "phase2-fail" -FailurePyExit 1
    Assert-True ($c3.ExitCode -ne 0) "Case 3 must exit nonzero"
    Assert-True ($c3.Status.mainError -like "*--phase failure*") "Case 3 must record failure mainError"
    Assert-True ([bool]($c3.Calls | Where-Object { $_ -like "*--force-recreate backend frontend*" })) "Case 3 must restore normal backend"
    $stopIdx = ($c3.Calls | Select-String "stop backend-matching-failure").LineNumber[-1]
    $restoreIdx = ($c3.Calls | Select-String "--force-recreate backend frontend").LineNumber[-1]
    Assert-True ($stopIdx -lt $restoreIdx) "Case 3 must stop failure backend BEFORE restoring normal backend"
    Write-Host "PASS H3: Phase 2 fail stops failure backend before restoring normal backend"

    # 4. Restore fail -> nonzero even if happy/failure succeeded, cleanupErrors recorded
    $c4 = Invoke-HarnessCase -Name "restore-fail" -RestoreFail
    Assert-True ($c4.ExitCode -ne 0) "Case 4 must exit nonzero when restore fails"
    Assert-True ($null -eq $c4.Status.mainError) "Case 4 mainError must remain null"
    Assert-True ($c4.Status.cleanupErrors.Count -gt 0) "Case 4 must record cleanupErrors"
    Assert-True ($c4.Status.restored -eq $false) "Case 4 restored must be false"
    Write-Host "PASS H4: Restore failure exits nonzero and records cleanupErrors"

    Write-Host "ALL 4 RUNNER HARNESS CASES PASSED (Orchestration verification only)"
    exit 0
} finally {
    Remove-Item -Recurse -Force $tmpRoot -ErrorAction SilentlyContinue
}
