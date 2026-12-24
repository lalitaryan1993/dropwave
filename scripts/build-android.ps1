# Builds the signed DropWave APKs from GitHub (the "full" flavor: phone + TV) into release/.
# The Google Play build is scripts/build-play.ps1.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$ver = (Get-Content "$root\package.json" -Raw | ConvertFrom-Json).version
Set-Location "$root\mobile"
node build-www.cjs
npx cap sync android
Set-Location "$root\mobile\android"
$out = "$root\mobile\android\app\build\outputs\apk\full\release\app-full-release.apk"

Write-Host "Building the phone APK..."
# Through cmd: Gradle's warnings on stderr would otherwise stop the script in Windows PowerShell.
cmd /c ".\gradlew.bat assembleFullRelease --no-daemon --console=plain 2>&1" | Select-Object -Last 12
if ($LASTEXITCODE) { throw 'Gradle build failed' }
Copy-Item $out "$root\release\DropWave-Android-$ver.apk" -Force
Write-Host "phone APK: $((Get-Item "$root\release\DropWave-Android-$ver.apk").Length) bytes"

Write-Host "Building the TV APK (-PtvBuild, Android 9)..."
cmd /c ".\gradlew.bat assembleFullRelease -PtvBuild --no-daemon --console=plain 2>&1" | Select-Object -Last 12
if ($LASTEXITCODE) { throw 'Gradle build failed' }
Copy-Item $out "$root\release\DropWave-TV-$ver.apk" -Force
# The same file under a name that never changes: dropwave.lalitaryan.com/tv links to it. Upload both.
Copy-Item $out "$root\release\DropWave-TV.apk" -Force
Write-Host "TV APK: $((Get-Item "$root\release\DropWave-TV-$ver.apk").Length) bytes"
