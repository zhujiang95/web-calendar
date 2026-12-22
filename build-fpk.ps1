# web-calendar fpk build script (Feiniu fnOS app package)
# Usage: powershell -ExecutionPolicy Bypass -File build-fpk.ps1
$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path      # web-calendar/
$FpkDir = Join-Path $Root 'fpk'
$Dist = Join-Path $Root 'dist'
$Fnpack = 'D:\dev\Codes\zhujiang.code\.tools\fnpack.exe'

# 1. Sync web assets into fpk/app/www (package source = current web code)
$Www = Join-Path $FpkDir 'app\www'
if (Test-Path $Www) { Remove-Item $Www -Recurse -Force }
New-Item -ItemType Directory -Force -Path $Www | Out-Null
Copy-Item (Join-Path $Root 'index.html') $Www -Force
Copy-Item (Join-Path $Root 'css') "$Www\css" -Recurse -Force
Copy-Item (Join-Path $Root 'js') "$Www\js" -Recurse -Force
Write-Host "Web assets synced to fpk/app/www"

# 2. Normalize cmd scripts to LF line endings (NAS bash rejects CRLF)
Get-ChildItem (Join-Path $FpkDir 'cmd') -File | ForEach-Object {
  $bytes = [System.IO.File]::ReadAllBytes($_.FullName)
  $text = [System.Text.Encoding]::UTF8.GetString($bytes)
  $text = $text -replace "`r`n", "`n"
  [System.IO.File]::WriteAllText($_.FullName, $text, (New-Object System.Text.UTF8Encoding($false)))
}
Write-Host "cmd scripts normalized to LF"

# 3. Generate icons (icon-src.jpg -> 64/256 PNG)
Add-Type -AssemblyName System.Drawing
function New-Icon([int]$Size, [string]$OutPath) {
  $src = [System.Drawing.Image]::FromFile((Join-Path $Root 'android\icon-src.jpg'))
  $bmp = New-Object System.Drawing.Bitmap $Size, $Size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.DrawImage($src, 0, 0, $Size, $Size)
  $g.Dispose()
  $src.Dispose()
  $bmp.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}
$ImgDir = Join-Path $FpkDir 'app\ui\images'
New-Item -ItemType Directory -Force -Path $ImgDir | Out-Null
New-Icon 64  (Join-Path $FpkDir 'ICON.PNG')
New-Icon 256 (Join-Path $FpkDir 'ICON_256.PNG')
New-Icon 64  (Join-Path $ImgDir 'icon-64.png')
New-Icon 256 (Join-Path $ImgDir 'icon-256.png')
Write-Host "Icons generated"

# 4. Pack with fnpack (unsigned, for manual install on NAS)
Push-Location $Root
& $Fnpack build --nosign -d $FpkDir
Pop-Location
if ($LASTEXITCODE -ne 0) { throw "fnpack build failed" }

# 5. Locate produced fpk and move it into dist
$Produced = Get-ChildItem $FpkDir -Filter *.fpk -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $Produced) { $Produced = Get-ChildItem $Root -Filter *.fpk | Sort-Object LastWriteTime -Descending | Select-Object -First 1 }
if (-not $Produced) { throw "fpk not found after build" }

New-Item -ItemType Directory -Force -Path $Dist | Out-Null
$Target = Join-Path $Dist 'web-calendar_v1.2.5.fpk'
Move-Item $Produced.FullName $Target -Force
Write-Host "=== Build done ==="
Get-Item $Target | Select-Object FullName, Length
