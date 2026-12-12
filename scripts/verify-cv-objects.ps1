[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$ProjectName,
    [Parameter(Mandatory = $true)][string]$EnvFile,
    [Parameter(Mandatory = $true)][string]$CvVolume,
    [Parameter(Mandatory = $true)][string]$DbUser,
    [Parameter(Mandatory = $true)][string]$DbName
)
$ErrorActionPreference = 'Stop'
$sql = "SELECT COALESCE(json_agg(json_build_object('path',file_path,'size',file_size_bytes,'sha256',sha256_hash)),'[]'::json) FROM cv_versions"
$json = docker compose --env-file $EnvFile -p $ProjectName exec -T database psql -X -At -v ON_ERROR_STOP=1 -U $DbUser -d $DbName -c $sql
if ($LASTEXITCODE -ne 0) { throw 'Could not read CV metadata; consistency is unverified.' }
$references = ConvertFrom-Json -InputObject ($json -join "`n")
if ($null -eq $references) { $references = @() }
$records = @($references | ForEach-Object {
    $relative = $_.path -creplace '^/data/cv/', ''
    if (-not $relative -or $relative -match '[\\\x00-\x1f\x7f]' -or
        @($relative.Split('/') | Where-Object { $_ -in @('', '.', '..') }).Count) {
        throw 'Unsafe CV storage key; refusing verification outside storage.'
    }
    if ($_.sha256 -notmatch '^[a-fA-F0-9]{64}$' -or $null -eq $_.size -or [long]$_.size -lt 0) {
        throw 'Invalid CV size/SHA256 metadata.'
    }
    $encoded = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($relative))
    "$encoded|$($_.size)|$($_.sha256.ToLowerInvariant())"
})
$scriptsDirectory = (Resolve-Path $PSScriptRoot).Path
$fileCount = $records | docker run --rm -i -v "${CvVolume}:/source:ro" -v "${scriptsDirectory}:/verification:ro" `
    --entrypoint bash pgvector/pgvector:pg16 /verification/verify-cv-objects.sh
if ($LASTEXITCODE -ne 0) { throw 'CV content/metadata verification failed; refusing success.' }
if ("$fileCount".Trim() -notmatch '^\d+$') { throw 'CV object count could not be verified.' }
[pscustomobject]@{ ReferenceCount = @($references).Count; FileCount = [long]"$fileCount".Trim() }
