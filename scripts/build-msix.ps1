param(
    [string]$IdentityName = "fruyorsan.Kiro",
    [string]$Publisher = "CN=00000000-0000-0000-0000-000000000000",
    [string]$PublisherDisplayName = "fruyorsan",
    [string]$Version = "",
    [switch]$SkipBuild,
    [string]$OutDir = ""
)

$ErrorActionPreference = "Stop"

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$TauriConf = Get-Content (Join-Path $RepoRoot "src-tauri\tauri.conf.json") -Raw | ConvertFrom-Json
if (-not $Version) {
    $Version = "$($TauriConf.version).0"
}
if ($Version -notmatch '^\d+\.\d+\.\d+\.\d+$') {
    throw "MSIX version must be 4-part (e.g. 1.20.50.0). Got: $Version"
}

if (-not $OutDir) {
    $OutDir = Join-Path $RepoRoot "packaging\msix\dist"
}
$StageDir = Join-Path $OutDir "stage"
$AssetsDir = Join-Path $StageDir "Assets"

# 1. Build Kiro binary with ms-store feature (disables self-updater for Store compliance)
if (-not $SkipBuild) {
    Write-Host "==> Building Kiro (ms-store feature, no self-updater)..." -ForegroundColor Cyan
    Push-Location $RepoRoot
    try {
        bunx tauri build --no-bundle -- --features ms-store
        if ($LASTEXITCODE -ne 0) { throw "tauri build failed with exit code $LASTEXITCODE" }
    } finally {
        Pop-Location
    }
}

$ExePath = Join-Path $RepoRoot "src-tauri\target\release\kiro.exe"
if (-not (Test-Path $ExePath)) {
    throw "Release binary not found at $ExePath. Run without -SkipBuild first."
}

# 2. Locate Windows SDK makeappx.exe
$MakeAppx = Get-ChildItem "C:\Program Files (x86)\Windows Kits\10\bin" -Filter "makeappx.exe" -Recurse -ErrorAction SilentlyContinue |
    Where-Object { $_.FullName -match '\\x64\\makeappx\.exe$' } |
    Sort-Object FullName -Descending |
    Select-Object -First 1 -ExpandProperty FullName

if (-not $MakeAppx) {
    throw "makeappx.exe (x64) not found in Windows Kits 10. Install the Windows SDK."
}
Write-Host "==> Using makeappx: $MakeAppx" -ForegroundColor Cyan

# 3. Prepare staging folder
if (Test-Path $StageDir) { Remove-Item $StageDir -Recurse -Force }
New-Item -ItemType Directory -Path $AssetsDir -Force | Out-Null

Copy-Item $ExePath (Join-Path $StageDir "Kiro.exe") -Force

# 4. Generate required MSIX logo assets from src-tauri/icons/icon.png
$SrcIcon = Join-Path $RepoRoot "src-tauri\icons\icon.png"
if (-not (Test-Path $SrcIcon)) {
    throw "Source icon not found: $SrcIcon"
}

Add-Type -AssemblyName System.Drawing
function New-StoreAsset {
    param(
        [string]$OutName,
        [int]$Width,
        [int]$Height,
        [string]$BgHex = ""
    )
    $bmp = New-Object System.Drawing.Bitmap $Width, $Height
    $gfx = [System.Drawing.Graphics]::FromImage($bmp)
    $gfx.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $gfx.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $gfx.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    if ($BgHex) {
        $gfx.Clear([System.Drawing.ColorTranslator]::FromHtml($BgHex))
    } else {
        $gfx.Clear([System.Drawing.Color]::Transparent)
    }

    $src = [System.Drawing.Image]::FromFile($SrcIcon)
    $padRatio = if ($Width -ne $Height) { 0.62 } else { 0.86 }
    $maxSide = [Math]::Min($Width, $Height) * $padRatio
    $scale = [Math]::Min($maxSide / $src.Width, $maxSide / $src.Height)
    $drawW = [int][Math]::Round($src.Width * $scale)
    $drawH = [int][Math]::Round($src.Height * $scale)
    $drawX = [int][Math]::Round(($Width - $drawW) / 2)
    $drawY = [int][Math]::Round(($Height - $drawH) / 2)

    $gfx.DrawImage($src, $drawX, $drawY, $drawW, $drawH)
    $outPath = Join-Path $AssetsDir $OutName
    $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)

    $src.Dispose()
    $gfx.Dispose()
    $bmp.Dispose()
}

New-StoreAsset -OutName "StoreLogo.png"         -Width 50  -Height 50
New-StoreAsset -OutName "Square44x44Logo.png"   -Width 44  -Height 44
New-StoreAsset -OutName "Square150x150Logo.png" -Width 150 -Height 150
New-StoreAsset -OutName "Wide310x150Logo.png"   -Width 310 -Height 150 -BgHex "#0b0f1a"
New-StoreAsset -OutName "SplashScreen.png"      -Width 620 -Height 300 -BgHex "#0b0f1a"

# 5. Render Package.appxmanifest
$Template = Get-Content (Join-Path $RepoRoot "packaging\msix\Package.appxmanifest.template") -Raw
$Manifest = $Template `
    -replace '\{\{IDENTITY_NAME\}\}', $IdentityName `
    -replace '\{\{PUBLISHER\}\}', $Publisher `
    -replace '\{\{PUBLISHER_DISPLAY_NAME\}\}', $PublisherDisplayName `
    -replace '\{\{VERSION\}\}', $Version
[System.IO.File]::WriteAllText((Join-Path $StageDir "AppxManifest.xml"), $Manifest, [System.Text.UTF8Encoding]::new($false))

# 6. Pack unsigned MSIX (Microsoft Store signs it for free upon certification!)
$MsixOut = Join-Path $OutDir "Kiro_${Version}_x64.msix"
if (Test-Path $MsixOut) { Remove-Item $MsixOut -Force }

& $MakeAppx pack /d $StageDir /p $MsixOut /o
if ($LASTEXITCODE -ne 0) { throw "makeappx failed with exit code $LASTEXITCODE" }

Write-Host ""
Write-Host "SUCCESS: Built unsigned MSIX ready for Microsoft Store upload:" -ForegroundColor Green
Write-Host "  $MsixOut"
if ($Publisher -eq "CN=00000000-0000-0000-0000-000000000000") {
    Write-Warning "Placeholder Publisher detected! Before uploading, re-run with real values from Partner Center:"
    Write-Host '  .\scripts\build-msix.ps1 -IdentityName "..." -Publisher "CN=..." -PublisherDisplayName "..."' -ForegroundColor Yellow
}
