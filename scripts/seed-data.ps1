[CmdletBinding()]
param([string]$ProjectName='matchajob-demo', [string]$EnvFile='.env')
$ErrorActionPreference='Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    python "$PSScriptRoot/phase7_ops.py" seed --project-name $ProjectName --env-file $EnvFile
    if ($LASTEXITCODE -ne 0) { throw 'Idempotent API seed failed; no success reported.' }
} finally { Pop-Location }
