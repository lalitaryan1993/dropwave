# Installs a minimal Android SDK (command-line tools + platform 35 + build-tools 35 + platform-tools)
# so the DropWave APK can be built on this PC. Safe to re-run: skips work already done.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$sdk = "$env:LOCALAPPDATA\Android\Sdk"
$zip = "$env:TEMP\cmdline-tools.zip"
$out = "$env:TEMP\cmdline-tools-extract"

if (-not (Test-Path "$sdk\cmdline-tools\latest\bin\sdkmanager.bat")) {
  if (-not (Test-Path $zip) -or (Get-Item $zip).Length -lt 100MB) {
    Write-Host "Downloading command-line tools..."
    Invoke-WebRequest -Uri 'https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip' -OutFile $zip
  }
  if (Test-Path $out) { Remove-Item -Recurse -Force $out }
  Expand-Archive -Path $zip -DestinationPath $out -Force
  New-Item -ItemType Directory -Force "$sdk\cmdline-tools" | Out-Null
  if (Test-Path "$sdk\cmdline-tools\latest") { Remove-Item -Recurse -Force "$sdk\cmdline-tools\latest" }
  Move-Item "$out\cmdline-tools" "$sdk\cmdline-tools\latest"
  Write-Host "command-line tools installed"
}

$sm = "$sdk\cmdline-tools\latest\bin\sdkmanager.bat"
$yes = "$env:TEMP\sdk-yes.txt"
1..40 | ForEach-Object { 'y' } | Set-Content -Path $yes -Encoding ascii

Write-Host "Accepting licences..."
cmd /c "`"$sm`" --sdk_root=`"$sdk`" --licenses < `"$yes`" 2>&1" | Select-Object -Last 5

Write-Host "Installing platform-tools, android-35, build-tools 35.0.0..."
cmd /c "`"$sm`" --sdk_root=`"$sdk`" `"platform-tools`" `"platforms;android-35`" `"build-tools;35.0.0`" < `"$yes`" 2>&1" | Select-Object -Last 15

Write-Host "SDK ready:"
Get-ChildItem $sdk -Directory | Select-Object -ExpandProperty Name
