# Android SDK setup: download cmdline-tools, write licenses, install packages
$ErrorActionPreference = 'Stop'

$SdkRoot = 'D:\dev\Codes\zhujiang.code\.android-sdk'
$JavaHome = 'C:\Users\Administrator\AppData\Roaming\Trae CN\User\globalStorage\pleiades.java-extension-pack-jdk\java\17'
$Url = 'https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip'
$Zip = "$env:TEMP\cmdline-tools.zip"

New-Item -ItemType Directory -Force -Path "$SdkRoot\cmdline-tools" | Out-Null

if (!(Test-Path "$SdkRoot\cmdline-tools\latest\bin\sdkmanager.bat")) {
  Write-Host "Downloading cmdline-tools..."
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  curl.exe -L -sS --ssl-no-revoke -o $Zip $Url
  if (!(Test-Path $Zip)) { throw "download failed" }
  Write-Host "Extracting..."
  Expand-Archive -Path $Zip -DestinationPath "$SdkRoot\_tmp" -Force
  Move-Item "$SdkRoot\_tmp\cmdline-tools" "$SdkRoot\cmdline-tools\latest"
  Remove-Item "$SdkRoot\_tmp" -Recurse -Force -ErrorAction SilentlyContinue
  Remove-Item $Zip -Force -ErrorAction SilentlyContinue
}

# Pre-write license files to avoid interactive prompts
$licDir = "$SdkRoot\licenses"
New-Item -ItemType Directory -Force -Path $licDir | Out-Null
Set-Content -Path "$licDir\android-sdk-license" -Value "8933bad161af4178b1185d1a37fbf41ea5269c55`nd56f5187479451eabf01fb78af6dfcb131a6481e`n24333f8a63b6825fb9bc5f9b3c1a1d0d0b0b0b0b0b" -Encoding ascii
Set-Content -Path "$licDir\android-sdk-preview-license" -Value "84831b9409646a918e30573bab4c9c9136d6d5a5" -Encoding ascii

$env:JAVA_HOME = $JavaHome
$sdkmanager = "$SdkRoot\cmdline-tools\latest\bin\sdkmanager.bat"

Write-Host "Installing platform + build-tools (takes a few minutes)..."
& $sdkmanager --sdk_root=$SdkRoot "platforms;android-34" "build-tools;34.0.0" 2>&1 | Select-Object -Last 5

Write-Host "=== Verify ==="
Test-Path "$SdkRoot\platforms\android-34\android.jar"
Test-Path "$SdkRoot\build-tools\34.0.0\aapt2.exe"
Test-Path "$SdkRoot\build-tools\34.0.0\apksigner.bat"
Write-Host "SDK setup done"
