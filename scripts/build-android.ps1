# Builds the signed DropWave APKs (phone + TV) into release/ for 1.14.0.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$ver = (Get-Content "$root\package.json" -Raw | ConvertFrom-Json).version
Set-Location "$root\mobile"
node build-www.cjs
npx cap sync android
Set-Location "$root\mobile\android"
$out = "$root\mobile\android\app\build\outputs\apk\release\app-release.apk"

Write-Host "Building the phone APK..."
.\gradlew.bat assembleRelease --no-daemon --console=plain 2>&1 | Select-Object -Last 12
Copy-Item $out "$root\release\DropWave-Android-$ver.apk" -Force
Write-Host "phone APK: $((Get-Item "$root\release\DropWave-Android-$ver.apk").Length) bytes"

Write-Host "Building the TV APK (-PtvBuild, Android 9)..."
.\gradlew.bat assembleRelease -PtvBuild --no-daemon --console=plain 2>&1 | Select-Object -Last 12
Copy-Item $out "$root\release\DropWave-TV-$ver.apk" -Force
Write-Host "TV APK: $((Get-Item "$root\release\DropWave-TV-$ver.apk").Length) bytes"
