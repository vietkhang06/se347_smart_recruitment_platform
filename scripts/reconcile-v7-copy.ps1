[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$ProjectName,
    [Parameter(Mandatory = $true)][string]$EnvFile,
    [switch]$Apply,
    [string]$ConfirmDatabase,
    [string]$BackupDirectory = 'backups/v7-reconciliation'
)

# Deliberately limited to an offline test/copy project, never the live database.
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    if ($ProjectName -notmatch '(^|[-_])(copy|test|restore)([-_]|$)' -or $ProjectName -match 'prod|live') {
        throw 'Use a separate copy/test/restore Compose project. Live repair is not supported.'
    }
    if (-not (Test-Path -LiteralPath $EnvFile)) { throw 'Env file does not exist.' }
    $compose = @('compose', '--env-file', $EnvFile, '-p', $ProjectName)
    $backend = & docker @compose ps -q backend
    if ($LASTEXITCODE -ne 0) { throw 'Cannot inspect backend.' }
    if ($backend) { throw 'Stop the COPY backend before inspecting/reconciling V7.' }
    $db = & docker @compose ps -q database
    if ($LASTEXITCODE -ne 0 -or -not $db) { throw 'Copy database must be running.' }
    $dbName = & docker exec $db printenv POSTGRES_DB
    if ($LASTEXITCODE -ne 0) { throw 'Cannot resolve database name.' }
    $dbUser = & docker exec $db printenv POSTGRES_USER
    if ($LASTEXITCODE -ne 0) { throw 'Cannot resolve database user.' }
    $migration = 'backend/src/main/resources/db/migration/V7__job_performance_and_stats_indexes.sql'
    $text = [IO.File]::ReadAllText((Resolve-Path $migration)).Replace("`r`n", "`n")
    $expectedHash = 'b631027c25ce3b3dbb68ff7d7e737921b3587fc09b74dd9ceb069c355c90dbb7'
    $sha = [Security.Cryptography.SHA256]::Create()
    try { $hash = [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($text))).Replace('-', '').ToLowerInvariant() }
    finally { $sha.Dispose() }
    if ($hash -ne $expectedHash) { throw 'V7 artifact changed; review the reconciliation tool before using it.' }
    if ($Apply) {
        if ($ConfirmDatabase -cne $dbName) { throw 'Pass -ConfirmDatabase with the exact COPY database name.' }
        New-Item -ItemType Directory -Path $BackupDirectory -Force | Out-Null
        $backup = Join-Path (Resolve-Path $BackupDirectory) "$ProjectName-$(Get-Date -Format yyyyMMdd-HHmmss-fff).dump"
        & docker exec $db pg_dump -Fc -U $dbUser -d $dbName -f /tmp/p6-v7-before.dump
        if ($LASTEXITCODE -ne 0) { throw 'Pre-reconciliation backup failed.' }
        & docker exec $db pg_restore --list /tmp/p6-v7-before.dump | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'Backup archive validation failed.' }
        & docker cp "${db}:/tmp/p6-v7-before.dump" $backup
        if ($LASTEXITCODE -ne 0 -or (Get-Item $backup).Length -eq 0) { throw 'Could not save backup locally.' }
        Write-Output "Backup: $backup (keep private; do not commit)"
    }
    & docker cp scripts/reconcile-v7-copy.sql "${db}:/tmp/p6-v7.sql"
    if ($LASTEXITCODE -ne 0) { throw 'Could not copy reconciliation SQL.' }
    $applyValue = if ($Apply) { 'true' } else { 'false' }
    & docker exec $db psql -X -v ON_ERROR_STOP=1 -v "apply=$applyValue" -U $dbUser -d $dbName -f /tmp/p6-v7.sql
    if ($LASTEXITCODE -ne 0) { throw 'V7 reconciliation refused/failed; transaction not committed.' }
    Write-Output "PASS V7 schema/history check (apply=$applyValue); run Backend with Flyway validation still enabled."
} finally { Pop-Location }
