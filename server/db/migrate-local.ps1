[CmdletBinding()]
param([ValidateSet('test', 'development')][string]$Environment = 'test', [switch]$CheckOnly, [switch]$IsolatedTest)

$ErrorActionPreference = 'Stop'
$Environment = $Environment.ToLowerInvariant()
if ($IsolatedTest -and $Environment -ne 'test') { throw 'Isolated mode requires test' }
$server = Split-Path -Parent $PSScriptRoot
$start = [System.Diagnostics.ProcessStartInfo]::new()
$start.FileName = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$start.WorkingDirectory = $server
$useOwner = -not $CheckOnly -or $IsolatedTest
$start.Arguments = '--experimental-strip-types src/db/migrate.ts'
if (-not $IsolatedTest) { $start.Arguments = '--env-file=.env.local ' + $start.Arguments }
if ($useOwner) { $start.Arguments += ' --local-owner' }
if ($CheckOnly) { $start.Arguments += ' --check-only' }
$start.RedirectStandardOutput = $true
$start.RedirectStandardError = $true
$start.UseShellExecute = $false
$start.CreateNoWindow = $true
$start.RedirectStandardInput = $true
$start.EnvironmentVariables['NODE_ENV'] = $Environment
$port = 5432
if ($IsolatedTest) {
    $port = 55432
    $start.EnvironmentVariables['RIBOYO_TEST_ISOLATED'] = '1'
} else {
    $start.EnvironmentVariables['RIBOYO_TEST_ISOLATED'] = '0'
    # Only the child uses the pinned local file. Do not change the parent shell.
    foreach ($name in 'RIBOYO_TEST_DATABASE_URL','RIBOYO_DEV_DATABASE_URL','RIBOYO_ADMIN_ISSUER','RIBOYO_TEST_ADMIN_ISSUER','RIBOYO_DEV_ADMIN_ISSUER') {
        $start.EnvironmentVariables.Remove($name)
    }
}
$database = if ($Environment -eq 'test') { 'riboyo_test' } else { 'riboyo_dev' }
$secret = [Security.SecureString]::new()
if ($useOwner) {
    $secret.Dispose()
    $secret = Read-Host "PostgreSQL 127.0.0.1:$port / $database - postgres" -AsSecureString
    if ($secret.Length -eq 0) { throw 'Missing migration password' }
}
$process = [System.Diagnostics.Process]::new()
$process.StartInfo = $start
$ptr = [IntPtr]::Zero
try {
    if (-not $process.Start()) { throw 'Migration runner did not start' }
    $stdout = $process.StandardOutput.ReadToEndAsync()
    $stderr = $process.StandardError.ReadToEndAsync()
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
    $writer = [System.IO.StreamWriter]::new($process.StandardInput.BaseStream, [System.Text.UTF8Encoding]::new($false))
    try {
        for ($i = 0; $i -lt $secret.Length; $i++) {
            $writer.Write([char]([int][Runtime.InteropServices.Marshal]::ReadInt16($ptr, 2 * $i) -band 65535))
        }
        $writer.Dispose()
    } catch [System.IO.IOException] {
        # An early Node startup failure may close stdin before the write.
        $process.StandardInput.Close()
    }
    $process.WaitForExit()
    $out = $stdout.GetAwaiter().GetResult()
    $err = $stderr.GetAwaiter().GetResult()
    foreach ($line in ($out -split '\r?\n')) {
        if ($line -cmatch '^RIBOYO_CHECK applied=\d+ pending=\d+ issuer=(match|empty|not_created)$') { Write-Output $line }
    }
    if ($process.ExitCode -ne 0) {
        $reason = 'Unexpected child failure (raw stderr withheld)'
        if ($err -cmatch '(?m)^RIBOYO_ERROR stage=[a-z0-9_]+ code=[A-Z0-9_]+ position=(na|[0-9]+) rollback=[a-z_]+\r?$') {
            $reason = $Matches[0].Trim()
        } elseif ($err -match 'bad option|ERR_UNKNOWN_FILE_EXTENSION|ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX') {
            $reason = 'Unsupported Node runtime. Use Node 24.22.3'
        } elseif ($err -match 'env.local.*not found|ENOENT.*env.local') {
            $reason = 'Missing server/.env.local'
        } elseif ($err -match 'MODULE_NOT_FOUND') {
            $reason = 'Missing runner or dependency'
        }
        throw "$database exit=$($process.ExitCode) $reason"
    }
    $expected = if ($CheckOnly) { 'RIBOYO_OK read_only' } else { 'RIBOYO_OK migrated' }
    if (($out -split '\r?\n') -cnotcontains $expected) { throw 'No migration confirmation from Node' }
    Write-Output $expected
} finally {
    if ($ptr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
    $secret.Dispose()
    $process.Dispose()
}
