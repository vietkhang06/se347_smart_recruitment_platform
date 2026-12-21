<#
.SYNOPSIS
    P8-16 PayOS Sandbox Verification & Reconciliation Helper (masked secrets).
.DESCRIPTION
    Loads PayOS sandbox credentials from an untracked env file (default: .env.payos.local),
    authenticates as an employer, creates a checkout link, checks payment status / reconciles,
    and prints masked request/response logs plus DB reconciliation queries.
    NEVER prints raw PAYOS_CLIENT_ID, PAYOS_API_KEY, or PAYOS_CHECKSUM_KEY.
#>
param(
    [string]$EnvFile = ".env.payos.local",
    [string]$ApiBaseUrl = "http://127.0.0.1:8081/api",
    [string]$EmployerEmail = "",
    [string]$EmployerPassword = "",
    [string]$CompanyId = "",
    [string]$PlanId = "10000000-0000-0000-0000-000000000002",
    [long]$ReconcileOrderCode = 0
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Mask-Secret([string]$val) {
    if ([string]::IsNullOrWhiteSpace($val)) { return "<EMPTY>" }
    if ($val.Length -le 8) { return "****" }
    return $val.Substring(0, 4) + "..." + $val.Substring($val.Length - 4)
}

if (Test-Path $EnvFile) {
    Get-Content $EnvFile | Where-Object { $_ -match '^[A-Za-z_][A-Za-z0-9_]*=' } | ForEach-Object {
        $parts = $_ -split '=', 2
        $val = $parts[1].Trim().Trim('"', "'")
        [Environment]::SetEnvironmentVariable($parts[0].Trim(), $val, "Process")
    }
    Write-Host "[P8-16] Loaded env from $EnvFile"
} else {
    Write-Host "[P8-16] Env file $EnvFile not found; using current process environment."
}

Write-Host "[P8-16] PayOS Config (masked):"
Write-Host ("  PAYOS_ENABLED      = {0}" -f $env:PAYOS_ENABLED)
Write-Host ("  PAYOS_BASE_URL     = {0}" -f $env:PAYOS_BASE_URL)
Write-Host ("  PAYOS_CLIENT_ID    = {0}" -f (Mask-Secret $env:PAYOS_CLIENT_ID))
Write-Host ("  PAYOS_API_KEY      = {0}" -f (Mask-Secret $env:PAYOS_API_KEY))
Write-Host ("  PAYOS_CHECKSUM_KEY = {0}" -f (Mask-Secret $env:PAYOS_CHECKSUM_KEY))
Write-Host ("  PAYOS_RETURN_URL   = {0}" -f $env:PAYOS_RETURN_URL)
Write-Host ("  PAYOS_CANCEL_URL   = {0}" -f $env:PAYOS_CANCEL_URL)

if ([string]::IsNullOrWhiteSpace($EmployerEmail) -or [string]::IsNullOrWhiteSpace($EmployerPassword) -or [string]::IsNullOrWhiteSpace($CompanyId)) {
    Write-Host "[P8-16] Provide -EmployerEmail, -EmployerPassword, and -CompanyId to run live checkout/reconcile calls."
    exit 0
}

$loginBody = @{ email = $EmployerEmail; password = $EmployerPassword } | ConvertTo-Json
$loginResp = Invoke-RestMethod -Method Post -Uri "$ApiBaseUrl/v1/auth/login" -ContentType "application/json" -Body $loginBody
$token = $loginResp.access_token
if ([string]::IsNullOrWhiteSpace($token)) {
    throw "Login response did not contain access_token."
}
$headers = @{ Authorization = "Bearer $token" }

if ($ReconcileOrderCode -gt 0) {
    Write-Host "[P8-16] Reconciling orderCode=$ReconcileOrderCode ..."
    $recon = Invoke-RestMethod -Method Post -Uri "$ApiBaseUrl/v1/employer/billing/payments/$ReconcileOrderCode/reconcile?companyId=$CompanyId" -Headers $headers
    $recon | ConvertTo-Json -Depth 5
    exit 0
}

$idemKey = "p816-sandbox-" + [guid]::NewGuid().ToString()
$checkoutBody = @{
    companyId      = $CompanyId
    planId         = $PlanId
    idempotencyKey = $idemKey
} | ConvertTo-Json

Write-Host "[P8-16] Creating PayOS sandbox checkout (idempotencyKey=$idemKey) ..."
$checkout = Invoke-RestMethod -Method Post -Uri "$ApiBaseUrl/v1/employer/billing/checkout" -Headers $headers -ContentType "application/json" -Body $checkoutBody
$checkout | ConvertTo-Json -Depth 5

Write-Host ""
Write-Host "[P8-16] Next steps:"
Write-Host "  1. Open checkoutUrl in browser to complete or cancel sandbox payment."
Write-Host ("  2. Reconcile: .\scripts\verify-payos-sandbox.ps1 -EmployerEmail <email> -EmployerPassword <pwd> -CompanyId {0} -ReconcileOrderCode {1}" -f $CompanyId, $checkout.orderCode)
