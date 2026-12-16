[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$BackupDirectory, [string]$ProjectName='matchajob-restore-test', [string]$EnvFile='.env.example')
$ErrorActionPreference='Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    python "$PSScriptRoot/phase7_ops.py" restore --directory $BackupDirectory --project-name $ProjectName --env-file $EnvFile
    if ($LASTEXITCODE -ne 0) { throw 'Isolated restore failed; do not boot target; no success reported.' }
} finally { Pop-Location }
