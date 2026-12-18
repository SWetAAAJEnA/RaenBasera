$ErrorActionPreference = "Stop"

$SamCmd = Get-Command sam -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source
if (-not $SamCmd) {
    $SamCmd = "C:\Program Files\Amazon\AWSSAMCLI\bin\sam.cmd"
}

Write-Host "Running sam build..." -ForegroundColor Cyan
& $SamCmd build

$IntakeBuildDir = Join-Path $PSScriptRoot ".aws-sam\build\IntakeFunction"
if (-not (Test-Path $IntakeBuildDir)) {
    throw "Expected IntakeFunction build directory at $IntakeBuildDir"
}

Write-Host "Installing Linux x86_64 wheels (Python 3.14) for IntakeFunction..." -ForegroundColor Cyan
Get-ChildItem -Path $IntakeBuildDir -Exclude "app.py" | Remove-Item -Recurse -Force

python -m pip install `
    --platform manylinux2014_x86_64 `
    --target $IntakeBuildDir `
    --implementation cp `
    --python-version 3.14 `
    --only-binary=:all: `
    --upgrade `
    -r (Join-Path $PSScriptRoot "intake\requirements-linux.txt")

Write-Host "Build complete! Run 'sam deploy --guided' next." -ForegroundColor Green
