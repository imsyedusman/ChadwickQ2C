$ErrorActionPreference = 'Stop'

$pgBin = "C:\Program Files\PostgreSQL\18\bin"
$pgData = Join-Path $env:TEMP "q2c_test_pg"
$port = 55432

if (-not (Test-Path "$pgBin\initdb.exe")) {
    throw "PostgreSQL 18 binaries not found at $pgBin"
}

if (Test-Path (Join-Path $pgData "postmaster.pid")) {
    $prevErr = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    & "$pgBin\pg_ctl.exe" -D $pgData stop -m immediate > $null 2>&1
    $ErrorActionPreference = $prevErr
}
if (Test-Path $pgData) {
    Remove-Item -Recurse -Force $pgData
}

& "$pgBin\initdb.exe" -D $pgData -U postgres -A trust --encoding=UTF8 > (Join-Path $env:TEMP "q2c_initdb.log") 2>&1
if ($LASTEXITCODE -ne 0) { throw "initdb failed" }

$pgProc = Start-Process -FilePath "$pgBin\postgres.exe" -ArgumentList "-D `"$pgData`" -p $port -k `"$pgData`"" -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $pgData "pg_stdout.log") -RedirectStandardError (Join-Path $pgData "pg_stderr.log")

try {
    # Wait for PostgreSQL to accept connections
    $ready = $false
    for ($i = 0; $i -lt 30; $i++) {
        & "$pgBin\pg_isready.exe" -h 127.0.0.1 -p $port > $null 2>&1
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Milliseconds 300
    }
    if (-not $ready) { throw "Disposable PostgreSQL failed to start on port $port" }

    & "$pgBin\createdb.exe" -h 127.0.0.1 -p $port -U postgres q2c_test
    if ($LASTEXITCODE -ne 0) { throw "createdb failed" }

    $env:TEST_DATABASE_URL = "postgresql://postgres@127.0.0.1:$port/q2c_test"
    $env:DATABASE_URL = $env:TEST_DATABASE_URL

    npx prisma db push --skip-generate --accept-data-loss
    if ($LASTEXITCODE -ne 0) { throw "prisma db push failed" }

    npm run test:integration
    if ($LASTEXITCODE -ne 0) { throw "integration tests failed" }
}
finally {
    if ($pgProc -and -not $pgProc.HasExited) {
        & "$pgBin\pg_ctl.exe" -D $pgData stop -m fast > $null 2>&1
        if (-not $pgProc.HasExited) { Stop-Process -Id $pgProc.Id -Force -ErrorAction SilentlyContinue }
    }
    Start-Sleep -Milliseconds 500
    if (Test-Path $pgData) {
        Remove-Item -Recurse -Force $pgData -ErrorAction SilentlyContinue
    }
}
