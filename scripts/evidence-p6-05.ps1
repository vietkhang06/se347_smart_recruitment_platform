<#
.SYNOPSIS
  P6-05 evidence: real HTTP requests against a running backend for Auth, Profile, Company, Admin lock.

.DESCRIPTION
  Registers fresh test accounts every run (no seed passwords needed), then checks
  missing/bad/expired token, wrong role, cross-owner edits, locked account and reload persistence.
  Writes report.md (table expected vs actual) and requests.json (bodies, tokens redacted) to -OutDir.
  Exit code 1 when any case fails.

.EXAMPLE
  .\scripts\evidence-p6-05.ps1 -BaseUrl http://localhost:8081/api -AdminPassword $env:DEMO_ADMIN_PASSWORD
#>
param(
    [string]$BaseUrl = 'http://localhost:8081/api',
    [string]$AdminEmail = 'demo.admin@matchajob.vn',
    [string]$AdminPassword = $env:DEMO_ADMIN_PASSWORD,
    # Only used to forge an *expired* token; defaults to the dev secret committed in application-dev.yml.
    [string]$JwtSecret = $(if ($env:JWT_SECRET) { $env:JWT_SECRET } else { 'dGhpc19pc19hX3Zlcnlfc2VjdXJlX2p3dF9zZWNyZXRfa2V5X2Zvcl9tYXRjaGFqb2JfZGV2XzIwMjY=' }),
    [string]$OutDir = (Join-Path (Get-Location) ("p6-05-evidence-" + (Get-Date -Format 'yyyyMMdd-HHmmss')))
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http
$client = New-Object System.Net.Http.HttpClient
$client.Timeout = [TimeSpan]::FromSeconds(30)
$BaseUrl = $BaseUrl.TrimEnd('/')
$results = New-Object System.Collections.ArrayList
$log = New-Object System.Collections.ArrayList
$runId = Get-Date -Format 'MMddHHmmss'

function Invoke-Api([string]$Method, [string]$Path, $Body = $null, [string]$Token = $null) {
    $req = New-Object System.Net.Http.HttpRequestMessage ([System.Net.Http.HttpMethod]::new($Method)), "$BaseUrl$Path"
    if ($Token) { $req.Headers.TryAddWithoutValidation('Authorization', "Bearer $Token") | Out-Null }
    $json = $null
    if ($null -ne $Body) {
        $json = $Body | ConvertTo-Json -Depth 5 -Compress
        $req.Content = New-Object System.Net.Http.StringContent $json, ([Text.Encoding]::UTF8), 'application/json'
    }
    $sw = [Diagnostics.Stopwatch]::StartNew()
    try {
        $resp = $client.SendAsync($req).GetAwaiter().GetResult()
        $text = $resp.Content.ReadAsStringAsync().GetAwaiter().GetResult()
        $status = [int]$resp.StatusCode
    } catch {
        $text = $_.Exception.GetBaseException().Message
        $status = 0
    }
    $sw.Stop()
    $data = $null
    try { if ($text) { $data = $text | ConvertFrom-Json } } catch { }
    # Never write passwords or tokens to the evidence files.
    $safeReq = if ($json) { $json -replace '"password":"[^"]*"', '"password":"<redacted>"' } else { $null }
    $safeResp = $text -replace '"access_token":"[^"]*"', '"access_token":"<redacted>"'
    [void]$log.Add([ordered]@{ method = $Method; path = $Path; auth = [bool]$Token; request = $safeReq; status = $status; ms = $sw.ElapsedMilliseconds; response = $safeResp })
    return [pscustomobject]@{ Status = $status; Data = $data; Ms = $sw.ElapsedMilliseconds; Text = $text }
}

function Test-Case([string]$Group, [string]$Name, [int]$Expected, $Response, [scriptblock]$Extra = $null, [string]$ExtraDesc = '') {
    $ok = ($Response.Status -eq $Expected)
    if ($ok -and $Extra) { $ok = [bool](& $Extra $Response) }
    $actual = "$($Response.Status)" + $(if ($ExtraDesc) { " (${ExtraDesc}: " + $(if ($ok) { 'ok' } else { 'SAI' }) + ")" } else { '' })
    [void]$results.Add([pscustomobject]@{ No = $results.Count + 1; Group = $Group; Case = $Name; Expected = $Expected; Actual = $actual; Ms = $Response.Ms; Result = $(if ($ok) { 'PASS' } else { 'FAIL' }) })
    $color = if ($ok) { 'Green' } else { 'Red' }
    Write-Host ("{0,-4} {1,-9} {2,-62} exp {3} got {4}" -f $(if ($ok) { 'PASS' } else { 'FAIL' }), $Group, $Name, $Expected, $actual) -ForegroundColor $color
}

function Skip-Case([string]$Group, [string]$Name, [string]$Why) {
    [void]$results.Add([pscustomobject]@{ No = $results.Count + 1; Group = $Group; Case = $Name; Expected = '-'; Actual = $Why; Ms = 0; Result = 'SKIP' })
    Write-Host ("SKIP {0,-9} {1,-62} {2}" -f $Group, $Name, $Why) -ForegroundColor Yellow
}

function ConvertTo-B64Url([byte[]]$b) { [Convert]::ToBase64String($b).TrimEnd('=').Replace('+', '-').Replace('/', '_') }

function New-ExpiredToken([string]$UserId) {
    try { $key = [Convert]::FromBase64String($JwtSecret) } catch { $key = [Text.Encoding]::UTF8.GetBytes($JwtSecret) }
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    $h = ConvertTo-B64Url ([Text.Encoding]::UTF8.GetBytes('{"alg":"HS256","typ":"JWT"}'))
    $p = ConvertTo-B64Url ([Text.Encoding]::UTF8.GetBytes("{`"sub`":`"$UserId`",`"iat`":$($now - 7200),`"exp`":$($now - 3600)}"))
    $hmac = New-Object System.Security.Cryptography.HMACSHA256 (, $key)
    $sig = ConvertTo-B64Url ($hmac.ComputeHash([Text.Encoding]::ASCII.GetBytes("$h.$p")))
    return "$h.$p.$sig"
}

# ---------- 0. Backend reachable ----------
# Readiness also requires AI Worker, which P6-05 does not use: only need the app alive and DB up.
$health = Invoke-Api GET '/actuator/health/readiness'
if ($health.Data.components.db.status -ne 'UP') {
    Write-Host "Backend not ready at $BaseUrl (status $($health.Status): $($health.Text)). Start it first." -ForegroundColor Red
    exit 2
}
Write-Host "Backend ready at $BaseUrl - run $runId`n"

# Random per-run password; it is never written to the evidence files.
$pw = 'P6-05!' + [guid]::NewGuid().ToString('N').Substring(0, 12)
$acc = [ordered]@{
    candA = "p605.cand.a.$runId@example.test"; candB = "p605.cand.b.$runId@example.test"
    empA  = "p605.emp.a.$runId@example.test";  empB  = "p605.emp.b.$runId@example.test"
}

# ---------- 1. Register ----------
$r = Invoke-Api POST '/v1/auth/register' @{ email = $acc.candA; password = $pw; role = 'CANDIDATE' }
Test-Case 'Auth' 'Đăng ký candidate hợp lệ' 201 $r
$r = Invoke-Api POST '/v1/auth/register' @{ email = $acc.candB; password = $pw; role = 'CANDIDATE' }
Test-Case 'Auth' 'Đăng ký candidate thứ hai' 201 $r
$r = Invoke-Api POST '/v1/auth/register' @{ email = $acc.empA; password = $pw; role = 'EMPLOYER' }
Test-Case 'Auth' 'Đăng ký employer A' 201 $r
$r = Invoke-Api POST '/v1/auth/register' @{ email = $acc.empB; password = $pw; role = 'EMPLOYER' }
Test-Case 'Auth' 'Đăng ký employer B' 201 $r
$r = Invoke-Api POST '/v1/auth/register' @{ email = $acc.candA; password = $pw; role = 'CANDIDATE' }
Test-Case 'Auth' 'Đăng ký trùng email' 409 $r
$r = Invoke-Api POST '/v1/auth/register' @{ email = "p605.adm.$runId@example.test"; password = $pw; role = 'ADMIN' }
Test-Case 'Auth' 'Tự đăng ký role ADMIN bị chặn' 400 $r
$r = Invoke-Api POST '/v1/auth/register' @{ email = "p605.short.$runId@example.test"; password = 'short'; role = 'CANDIDATE' }
Test-Case 'Auth' 'Mật khẩu < 8 ký tự' 400 $r
$r = Invoke-Api POST '/v1/auth/register' @{ email = 'not-an-email'; password = $pw; role = 'CANDIDATE' }
Test-Case 'Auth' 'Email sai định dạng' 400 $r

# ---------- 2. Login ----------
$tok = @{}; $ids = @{}
foreach ($k in $acc.Keys) {
    $r = Invoke-Api POST '/v1/auth/login' @{ email = $acc[$k]; password = $pw }
    Test-Case 'Auth' "Đăng nhập $k" 200 $r { param($x) $x.Data.access_token } 'có access_token'
    $tok[$k] = $r.Data.access_token; $ids[$k] = $r.Data.user.id
}
$r = Invoke-Api POST '/v1/auth/login' @{ email = $acc.candA; password = $pw + 'x' }
Test-Case 'Auth' 'Đăng nhập sai mật khẩu' 401 $r
$r = Invoke-Api POST '/v1/auth/login' @{ email = "nobody.$runId@example.test"; password = $pw }
Test-Case 'Auth' 'Đăng nhập email không tồn tại' 401 $r

# ---------- 3. Token ----------
$r = Invoke-Api GET '/v1/users/me'
Test-Case 'Token' 'Không có token' 401 $r
$r = Invoke-Api GET '/v1/users/me' $null 'abc.def.ghi'
Test-Case 'Token' 'Token sai định dạng' 401 $r
$parts = $tok.candA.Split('.')
$r = Invoke-Api GET '/v1/users/me' $null ($parts[0] + '.' + $parts[1] + '.' + (ConvertTo-B64Url ([Text.Encoding]::UTF8.GetBytes('forged-signature-forged-signature'))))
Test-Case 'Token' 'Token bị sửa chữ ký' 401 $r
$r = Invoke-Api GET '/v1/users/me' $null (New-ExpiredToken $ids.candA)
Test-Case 'Token' 'Token hết hạn (ký đúng key, exp quá khứ)' 401 $r
$r = Invoke-Api GET '/v1/users/me' $null $tok.candA
Test-Case 'Token' 'Token hợp lệ -> current user' 200 $r { param($x) $x.Data.email -eq $acc.candA } 'đúng email'

# ---------- 4. User / Candidate profile ----------
$r = Invoke-Api PATCH '/v1/users/me' @{ fullName = 'P605 Candidate A' } $tok.candA
Test-Case 'Profile' 'Sửa tài khoản của mình' 200 $r
$r = Invoke-Api PATCH '/v1/users/me' @{ phone = 'abc' } $tok.candA
Test-Case 'Profile' 'Sửa tài khoản: phone sai' 400 $r
$r = Invoke-Api GET '/v1/candidates/profile' $null $tok.candA
Test-Case 'Profile' 'Candidate xem hồ sơ của mình' 200 $r
$headline = "P605 headline $runId"
$r = Invoke-Api PATCH '/v1/candidates/profile' @{ headline = $headline; experience_years = 3 } $tok.candA
Test-Case 'Profile' 'Candidate sửa hồ sơ hợp lệ' 200 $r
$r = Invoke-Api GET '/v1/candidates/profile' $null $tok.candA
Test-Case 'Profile' 'Reload: hồ sơ còn giá trị vừa sửa' 200 $r { param($x) $x.Text -match [regex]::Escape($headline) } 'headline khớp'
$r = Invoke-Api GET '/v1/candidates/profile' $null $tok.candB
Test-Case 'Profile' 'Candidate B không thấy dữ liệu của A' 200 $r { param($x) $x.Text -notmatch [regex]::Escape($headline) } 'không lộ headline A'
$r = Invoke-Api PATCH '/v1/candidates/profile' @{ experience_years = 99 } $tok.candA
Test-Case 'Profile' 'Sửa hồ sơ: experience_years = 99' 400 $r
$r = Invoke-Api GET '/v1/candidates/profile' $null $tok.empA
Test-Case 'Profile' 'Employer gọi API hồ sơ ứng viên' 403 $r
$r = Invoke-Api PATCH '/v1/candidates/profile' @{ headline = 'x' }
Test-Case 'Profile' 'Anonymous sửa hồ sơ' 401 $r

# ---------- 5. Company ----------
$r = Invoke-Api POST '/v1/companies' @{ name = 'P605 Candidate Co' } $tok.candA
Test-Case 'Company' 'Candidate tạo công ty' 403 $r
$r = Invoke-Api POST '/v1/companies' @{ name = '' } $tok.empA
Test-Case 'Company' 'Tạo công ty thiếu tên' 400 $r
$r = Invoke-Api POST '/v1/companies' @{ name = "P605 Company A $runId"; size = '1-49' } $tok.empA
Test-Case 'Company' 'Employer A tạo công ty' 201 $r
$coA = $r.Data.id
$r = Invoke-Api POST '/v1/companies' @{ name = "P605 Company B $runId"; size = '1-49' } $tok.empB
Test-Case 'Company' 'Employer B tạo công ty' 201 $r
$coB = $r.Data.id
$r = Invoke-Api GET '/v1/companies/me' $null $tok.empA
Test-Case 'Company' 'Employer A xem công ty của mình' 200 $r { param($x) $x.Data.id -eq $coA } 'đúng công ty'
$newName = "P605 Company A renamed $runId"
$r = Invoke-Api PUT "/v1/companies/$coA" @{ name = $newName } $tok.empA
Test-Case 'Company' 'Employer A sửa công ty của mình (PUT)' 200 $r
$r = Invoke-Api GET "/v1/companies/$coA"
Test-Case 'Company' 'Reload: tên công ty đã đổi' 200 $r { param($x) $x.Data.name -eq $newName } 'tên khớp'
$r = Invoke-Api PUT "/v1/companies/$coB" @{ name = 'hijack' } $tok.empA
Test-Case 'Company' 'Employer A sửa công ty B (PUT)' 403 $r
$r = Invoke-Api PATCH "/v1/companies/$coB" @{ name = 'hijack' } $tok.empA
Test-Case 'Company' 'Employer A sửa công ty B (PATCH)' 403 $r
$r = Invoke-Api GET "/v1/companies/$coB"
Test-Case 'Company' 'Reload: công ty B không bị đổi' 200 $r { param($x) $x.Data.name -ne 'hijack' } 'tên giữ nguyên'
$r = Invoke-Api PUT "/v1/companies/$coA" @{ name = 'anon' }
Test-Case 'Company' 'Anonymous sửa công ty' 401 $r

# ---------- 6. Admin + locked account ----------
$r = Invoke-Api GET '/v1/admin/users' $null $tok.candA
Test-Case 'Admin' 'Candidate gọi admin API' 403 $r
$r = Invoke-Api GET '/v1/admin/users' $null $tok.empA
Test-Case 'Admin' 'Employer gọi admin API' 403 $r

$adminTok = $null
if ($AdminPassword) {
    $r = Invoke-Api POST '/v1/auth/login' @{ email = $AdminEmail; password = $AdminPassword }
    Test-Case 'Admin' "Đăng nhập admin" 200 $r
    $adminTok = $r.Data.access_token
}
if ($adminTok) {
    $r = Invoke-Api GET '/v1/admin/users' $null $adminTok
    Test-Case 'Admin' 'Admin xem danh sách user' 200 $r
    $r = Invoke-Api PATCH "/v1/admin/users/$($ids.candB)/status" @{ status = 'suspended'; reason = 'P6-05 evidence' } $adminTok
    Test-Case 'Admin' 'Admin khóa candidate B' 200 $r
    $r = Invoke-Api GET '/v1/users/me' $null $tok.candB
    Test-Case 'Lock' 'B bị khóa, dùng token cũ' 401 $r
    $r = Invoke-Api POST '/v1/auth/login' @{ email = $acc.candB; password = $pw }
    Test-Case 'Lock' 'B bị khóa, đăng nhập lại' 403 $r
    $r = Invoke-Api PATCH "/v1/admin/users/$($ids.candB)/status" @{ status = 'active'; reason = 'P6-05 evidence restore' } $adminTok
    Test-Case 'Admin' 'Admin mở khóa candidate B' 200 $r
    $r = Invoke-Api GET '/v1/users/me' $null $tok.candB
    Test-Case 'Lock' 'B mở khóa, token cũ dùng lại được' 200 $r
} else {
    $why = if ($AdminPassword) { 'đăng nhập admin thất bại' } else { 'thiếu -AdminPassword / DEMO_ADMIN_PASSWORD' }
    foreach ($n in 'Admin khóa/mở candidate B', 'Token cũ sau khi bị khóa', 'Đăng nhập lại khi bị khóa') { Skip-Case 'Lock' $n $why }
}

# ---------- Report ----------
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$pass = @($results | Where-Object Result -eq 'PASS').Count
$fail = @($results | Where-Object Result -eq 'FAIL').Count
$skip = @($results | Where-Object Result -eq 'SKIP').Count
$times = @($log | ForEach-Object { [double]$_.ms } | Sort-Object)
function Get-Pct([double]$p) { if ($times.Count -eq 0) { return 0 }; $times[[Math]::Min($times.Count - 1, [int][Math]::Ceiling($p * $times.Count) - 1)] }
$commit = (git rev-parse --short HEAD 2>$null)

$md = New-Object System.Text.StringBuilder
[void]$md.AppendLine("# P6-05 — Minh chứng Auth, Profile, Company BE")
[void]$md.AppendLine("")
[void]$md.AppendLine("- Thời gian chạy: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')")
[void]$md.AppendLine("- Backend: $BaseUrl")
[void]$md.AppendLine("- Commit: $commit")
[void]$md.AppendLine("- Tài khoản test tạo mới trong lần chạy: $($acc.Values -join ', ')")
[void]$md.AppendLine("- **Kết quả: $pass PASS / $fail FAIL / $skip SKIP** trên $($results.Count) ca")
[void]$md.AppendLine("- Thời gian phản hồi ($($times.Count) request): p50 = $(Get-Pct 0.5) ms, p95 = $(Get-Pct 0.95) ms, max = $($times[-1]) ms")
[void]$md.AppendLine("")
[void]$md.AppendLine("| # | Nhóm | Ca kiểm thử | HTTP kỳ vọng | HTTP thực tế | ms | Kết quả |")
[void]$md.AppendLine("|---|---|---|---|---|---|---|")
foreach ($x in $results) { [void]$md.AppendLine("| $($x.No) | $($x.Group) | $($x.Case) | $($x.Expected) | $($x.Actual) | $($x.Ms) | $($x.Result) |") }
[void]$md.AppendLine("")
[void]$md.AppendLine("Chi tiết từng request/response (đã ẩn mật khẩu và token): requests.json")
[IO.File]::WriteAllText((Join-Path $OutDir 'report.md'), $md.ToString(), (New-Object Text.UTF8Encoding $false))
[IO.File]::WriteAllText((Join-Path $OutDir 'requests.json'), ($log | ConvertTo-Json -Depth 5), (New-Object Text.UTF8Encoding $false))

Write-Host "`n$pass PASS / $fail FAIL / $skip SKIP  - p50 $(Get-Pct 0.5) ms, p95 $(Get-Pct 0.95) ms"
Write-Host "Report: $(Join-Path $OutDir 'report.md')"
if ($fail -gt 0) { exit 1 }
