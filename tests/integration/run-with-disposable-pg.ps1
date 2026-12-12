param([ValidateRange(1024,65535)][int]$Port = $(if ($env:Q2C_TEST_PG_PORT) { $env:Q2C_TEST_PG_PORT } else { 55432 }))

$ErrorActionPreference = 'Stop'

$pgBin = "C:\Program Files\PostgreSQL\18\bin"
$testRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$pgData = [IO.Path]::GetFullPath((Join-Path $testRoot ("q2c_test_pg_" + [guid]::NewGuid())))
if ([IO.Path]::GetDirectoryName($pgData).TrimEnd('\') -ne $testRoot.TrimEnd('\')) {
    throw 'Disposable PostgreSQL data directory is outside the test root'
}

if (-not (Test-Path "$pgBin\initdb.exe")) {
    throw "PostgreSQL 18 binaries not found at $pgBin"
}

$pgProc = $null
try {
    & "$pgBin\initdb.exe" -D $pgData -U postgres -A trust --encoding=UTF8
    if ($LASTEXITCODE -ne 0) { throw "initdb failed" }

    $pgProc = Start-Process -FilePath "$pgBin\postgres.exe" -ArgumentList "-D `"$pgData`" -h 127.0.0.1 -p $port -k `"$pgData`"" -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $pgData "pg_stdout.log") -RedirectStandardError (Join-Path $pgData "pg_stderr.log")
    # Wait for PostgreSQL to accept connections
    $ready = $false
    for ($i = 0; $i -lt 30; $i++) {
        if ($pgProc.HasExited) { break }
        & "$pgBin\pg_isready.exe" -h 127.0.0.1 -p $port > $null 2>&1
        if ($LASTEXITCODE -eq 0) {
            $directory = & "$pgBin\psql.exe" -X -h 127.0.0.1 -p $port -U postgres -d postgres -Atc 'SHOW data_directory'
            if ($LASTEXITCODE -ne 0 -or [IO.Path]::GetFullPath($directory) -ne $pgData) {
                throw "Port $port belongs to a different PostgreSQL data directory"
            }
            $ready = $true
            break
        }
        Start-Sleep -Milliseconds 300
    }
    if (-not $ready) { throw "Disposable PostgreSQL failed to start on port $port" }

    & "$pgBin\createdb.exe" -h 127.0.0.1 -p $port -U postgres q2c_test
    if ($LASTEXITCODE -ne 0) { throw "createdb failed" }

    $env:TEST_DATABASE_URL = "postgresql://postgres@127.0.0.1:$port/q2c_test"
    $env:DATABASE_URL = $env:TEST_DATABASE_URL

    npx.cmd prisma migrate deploy
    if ($LASTEXITCODE -ne 0) { throw "prisma migrate deploy failed" }

    npm.cmd run test:integration
    if ($LASTEXITCODE -ne 0) { throw "integration tests failed" }
}
finally {
    if ($pgProc -and -not $pgProc.HasExited) {
        & "$pgBin\pg_ctl.exe" -D $pgData stop -m fast > $null 2>&1
        if (-not $pgProc.HasExited) { Stop-Process -Id $pgProc.Id -Force -ErrorAction SilentlyContinue }
    }
    Start-Sleep -Milliseconds 500
    if (Test-Path -LiteralPath $pgData) {
        Remove-Item -LiteralPath $pgData -Recurse -Force -ErrorAction SilentlyContinue
    }
}
