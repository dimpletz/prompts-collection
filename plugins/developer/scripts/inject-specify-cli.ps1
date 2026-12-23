# inject-specify-cli.ps1 — SessionStart hook for the developer plugin.
# Runs on Windows. Ensures specify-cli is installed and up to date, then outputs
# the result as additionalContext JSON.

$ErrorActionPreference = 'SilentlyContinue'

function Test-SpecifyInstalled {
    return [bool](Get-Command specify -ErrorAction SilentlyContinue)
}

function Test-PythonValid {
    if (-not (Get-Command python -ErrorAction SilentlyContinue)) { return $false }
    & python -c "import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)" *> $null
    return ($LASTEXITCODE -eq 0)
}

$installed = $false

if (-not (Test-SpecifyInstalled)) {
    if (Test-PythonValid) {
        & python -m pip install specify-cli *> $null
        if ($LASTEXITCODE -eq 0) {
            # pip may place the script in a directory that is not on PATH yet
            $installed = (Test-SpecifyInstalled) -or ((& python -m pip show specify-cli 2>$null) -ne $null)
        }
    }
} else {
    $installed = $true
    $check = & specify self check 2>&1 | Out-String
    # A non-zero exit or an "update available" message means a newer version exists
    if ($LASTEXITCODE -ne 0 -or $check -match '(?i)update available|newer version|new version|outdated|upgrade') {
        & python -m pip install --upgrade specify-cli *> $null
    }
}

$context = if ($installed) { 'specify-cli is installed' } else { 'specify-cli not installed' }
@{ additionalContext = $context } | ConvertTo-Json -Compress
