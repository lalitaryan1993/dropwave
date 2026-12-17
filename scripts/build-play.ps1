# Builds the Google Play version of DropWave (the "play" flavor, see docs/play-store.md) into release/:
#   DropWave-Play-<ver>.aab  the bundle to upload to Play Console
#   DropWave-Play-<ver>.apk  the same build as an APK, for testing on a phone with adb
# Then checks that the restricted permissions are really gone and that it's signed with the DropWave key.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$ver = (Get-Content "$root\package.json" -Raw | ConvertFrom-Json).version
Set-Location "$root\mobile"
node build-www.cjs
npx cap sync android
Set-Location "$root\mobile\android"

Write-Host "Building the Play bundle and APK..."
# Through cmd: Gradle's warnings on stderr would otherwise stop the script in Windows PowerShell.
cmd /c ".\gradlew.bat bundlePlayRelease assemblePlayRelease --no-daemon --console=plain 2>&1" | Select-Object -Last 12
if ($LASTEXITCODE) { throw 'Gradle build failed' }
New-Item -ItemType Directory -Force "$root\release" | Out-Null
$aab = "$root\release\DropWave-Play-$ver.aab"
$apk = "$root\release\DropWave-Play-$ver.apk"
Copy-Item "$root\mobile\android\app\build\outputs\bundle\playRelease\app-play-release.aab" $aab -Force
Copy-Item "$root\mobile\android\app\build\outputs\apk\play\release\app-play-release.apk" $apk -Force
Write-Host "AAB: $((Get-Item $aab).Length) bytes   APK: $((Get-Item $apk).Length) bytes"

$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { "$env:LOCALAPPDATA\Android\Sdk" }
$bt = Get-ChildItem "$sdk\build-tools" | Sort-Object Name | Select-Object -Last 1
$perms = & "$($bt.FullName)\aapt.exe" dump permissions $apk
$banned = 'READ_SMS', 'SEND_SMS', 'RECEIVE_SMS', 'READ_CALL_LOG', 'MANAGE_EXTERNAL_STORAGE', 'REQUEST_INSTALL_PACKAGES', 'USE_FULL_SCREEN_INTENT', 'REQUEST_IGNORE_BATTERY_OPTIMIZATIONS', 'QUERY_ALL_PACKAGES', 'ACCESS_BACKGROUND_LOCATION', 'BIND_ACCESSIBILITY_SERVICE'
$found = $banned | Where-Object { $perms -match "android\.permission\.$_'" }
if ($found) { throw "The Play APK still asks for: $($found -join ', ')" }
Write-Host "Permissions: none of the restricted ones are in the Play APK."

$cert = & "$($bt.FullName)\apksigner.bat" verify --print-certs $apk | Select-String 'SHA-256 digest'
Write-Host "Signed by: $cert"
if ($cert -notmatch 'c4861041eca67cddb8a121938ebfa57b7ebd86b9b74c51647230736f82dc87c2') { throw 'Not signed with the DropWave release key' }

# The Android TV build for Play's separate "Android TV" track: Android 9+, TVs only
# (leanback required), version code 1,000,000 + the phone's. Same Play restrictions.
Write-Host "Building the Play TV bundle and APK (-PtvBuild)..."
cmd /c ".\gradlew.bat bundlePlayRelease assemblePlayRelease -PtvBuild --no-daemon --console=plain 2>&1" | Select-Object -Last 12
if ($LASTEXITCODE) { throw 'Gradle TV build failed' }
$tvAab = "$root\release\DropWave-PlayTV-$ver.aab"
$tvApk = "$root\release\DropWave-PlayTV-$ver.apk"
Copy-Item "$root\mobile\android\app\build\outputs\bundle\playRelease\app-play-release.aab" $tvAab -Force
Copy-Item "$root\mobile\android\app\build\outputs\apk\play\release\app-play-release.apk" $tvApk -Force
$badging = & "$($bt.FullName)\aapt.exe" dump badging $tvApk
$badging | Select-String "^package:|sdkVersion|uses-feature: name='android.software.leanback'|leanback-launchable" | ForEach-Object { Write-Host "  $_" }
if (-not ($badging -match "uses-feature: name='android.software.leanback'")) { throw 'The TV APK does not require leanback' }
$tvPerms = & "$($bt.FullName)\aapt.exe" dump permissions $tvApk
$found = $banned | Where-Object { $tvPerms -match "android\.permission\.$_'" }
if ($found) { throw "The Play TV APK still asks for: $($found -join ', ')" }
$cert = & "$($bt.FullName)\apksigner.bat" verify --print-certs $tvApk | Select-String 'SHA-256 digest'
if ($cert -notmatch 'c4861041eca67cddb8a121938ebfa57b7ebd86b9b74c51647230736f82dc87c2') { throw 'TV build not signed with the DropWave release key' }
Write-Host "TV AAB: $((Get-Item $tvAab).Length) bytes, signed with the DropWave key."
