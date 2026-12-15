[CmdletBinding()]
param([string]$ProjectName='matchajob-demo', [string]$EnvFile='.env', [string]$OutputDirectory="backups/$(Get-Date -Format 'yyyyMMdd-HHmmss')")
$ErrorActionPreference='Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    python "$PSScriptRoot/phase7_ops.py" backup --directory $OutputDirectory --project-name $ProjectName --env-file $EnvFile
    if ($LASTEXITCODE -ne 0) { throw 'Consistent DB/CV/media backup failed; no success reported.' }
} finally { Pop-Location }
