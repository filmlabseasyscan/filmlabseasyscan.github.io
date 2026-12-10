# FilmLab Scanner Bridge
# A tiny local web server that (1) serves the FilmLab app and (2) lets it drive any
# scanner that has a Windows WIA driver (Canon CanoScan 8800F/9000F/LiDE, Epson
# Perfection V-series, HP, Brother, Plustek...). Nothing leaves your computer: it only
# listens on http://localhost.

param(
  [int]$Port = 8731,
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$AppRoot = Split-Path -Parent $PSScriptRoot
$Version = '1.0.0'
$WIA_FORMAT_TIFF = '{B96B3CB1-0728-11D3-9D7B-0000F81EF32E}'
$WIA_FORMAT_BMP  = '{B96B3CAB-0728-11D3-9D7B-0000F81EF32E}'

$Mime = @{
  '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8'
  '.json' = 'application/json'; '.webmanifest' = 'application/manifest+json'; '.png' = 'image/png'
  '.svg' = 'image/svg+xml'; '.ico' = 'image/x-icon'; '.md' = 'text/plain; charset=utf-8'; '.txt' = 'text/plain; charset=utf-8'
}

function Write-Log($msg) { Write-Host ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $msg) }

function Add-Cors($res) {
  $res.Headers['Access-Control-Allow-Origin'] = '*'
  $res.Headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
  $res.Headers['Access-Control-Allow-Headers'] = '*'
  $res.Headers['Access-Control-Allow-Private-Network'] = 'true'
  $res.Headers['Access-Control-Expose-Headers'] = 'X-Scan-Format'
}

function Send-Bytes($ctx, [int]$status, [string]$type, [byte[]]$bytes) {
  $res = $ctx.Response
  try {
    Add-Cors $res
    $res.StatusCode = $status
    $res.ContentType = $type
    $res.Headers['Cache-Control'] = 'no-cache'
    $res.ContentLength64 = $bytes.Length
    $res.OutputStream.Write($bytes, 0, $bytes.Length)
  } catch { } finally { try { $res.Close() } catch { } }
}

function Send-Json($ctx, [int]$status, $obj) {
  $json = $obj | ConvertTo-Json -Depth 6 -Compress
  Send-Bytes $ctx $status 'application/json; charset=utf-8' ([Text.Encoding]::UTF8.GetBytes($json))
}

# ---------------------------------------------------------------- WIA helpers
function Get-Prop($props, [int]$id) {
  foreach ($p in $props) { if ($p.PropertyID -eq $id) { return $p } }
  return $null
}

function Set-Prop($props, [int]$id, $value) {
  $p = Get-Prop $props $id
  if ($null -eq $p) { return $false }
  try { $p.Value = $value; return $true } catch { return $false }
}

function Get-PropMax($props, [int]$id) {
  $p = Get-Prop $props $id
  if ($null -eq $p) { return $null }
  try { if ($p.SubType -eq 1) { return [int]$p.SubTypeMax } } catch { }   # range
  try { return [int]$p.Value } catch { return $null }
}

function Get-ScannerInfos {
  $dm = New-Object -ComObject WIA.DeviceManager
  $list = @()
  $i = 0
  foreach ($info in $dm.DeviceInfos) {
    $i++
    if ($info.Type -ne 1) { continue }  # 1 = scanner
    $name = 'Scanner'
    try { $name = $info.Properties.Item('Name').Value } catch { }
    $items = @()
    try {
      $dev = $info.Connect()
      $j = 0
      foreach ($it in $dev.Items) {
        $j++
        $iname = "Source $j"
        try { $iname = $it.Properties.Item('Item Name').Value } catch { }
        if ($iname -match '^(Top|Flatbed|Scan)$' -or [string]::IsNullOrWhiteSpace($iname)) { $iname = if ($j -eq 1) { 'Flatbed' } else { "Source $j" } }
        $maxDpi = Get-PropMax $it.Properties 6147
        $depths = @()
        $bp = Get-Prop $it.Properties 4104
        try { if ($bp.SubType -eq 2) { foreach ($v in $bp.SubTypeValues) { $depths += [int]$v } } else { $depths += [int]$bp.Value } } catch { }
        $items += @{ index = $j; name = [string]$iname; maxDpi = $maxDpi; depths = $depths }
      }
    } catch {
      $items += @{ index = 1; name = 'Flatbed' }
    }
    if ($items.Count -eq 0) { $items += @{ index = 1; name = 'Flatbed' } }
    $list += @{ index = $i; name = "$name (basic Windows driver - flatbed only)"; items = $items }
  }
  # TWAIN drivers (e.g. Canon ScanGear) unlock the film backlight, full resolution and 48-bit.
  $tw = @()
  try {
    $r = Invoke-Twain @('-List')
    if ($r.ok) {
      foreach ($s in $r.sources) {
        if ($s -match '^WIA') { continue }
        $tw += @{
          index = "twain:$s"; name = "$s (ScanGear - film & flatbed)"; twain = $true
          items = @(
            @{ index = 'film'; name = 'Film / Transparency (backlight)'; maxDpi = 4800; depths = @(48, 24); ui = $true },
            @{ index = 'flatbed'; name = 'Flatbed (reflective, prints)'; maxDpi = 4800; depths = @(48, 24, 16, 8) }
          )
        }
      }
    }
  } catch { Write-Log "TWAIN listing failed: $($_.Exception.Message)" }
  return ,@($tw + $list)
}

$Ps32 = Join-Path $env:WINDIR 'SysWOW64\WindowsPowerShell\v1.0\powershell.exe'
if (-not (Test-Path $Ps32)) { $Ps32 = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe' }
function Invoke-Twain([string[]]$argList) {
  $helper = Join-Path $PSScriptRoot 'TwainScan.ps1'
  $out = & $Ps32 -NoProfile -ExecutionPolicy Bypass -STA -File $helper @argList 2>&1 | Out-String
  $line = ($out -split "`r?`n" | Where-Object { $_.Trim().StartsWith('{') } | Select-Object -Last 1)
  if (-not $line) { throw "Scanner helper failed: $($out.Trim())" }
  return $line | ConvertFrom-Json
}

$ScanFiles = @{}
function Register-ScanFile([string]$path, [string]$type) {
  $id = [guid]::NewGuid().ToString('N')
  $ScanFiles[$id] = @{ path = $path; type = $type }
  return @{ id = $id; type = $type }
}

function Invoke-TwainScan($q) {
  $src = ([string]$q['device']).Substring(6)
  $film = $q['item'] -ne 'flatbed'
  $base = Join-Path $env:TEMP ("filmlab_" + [guid]::NewGuid().ToString('N') + '.tif')
  $a = @('-Source', $src, '-Out', $base, '-Dpi', [string]([int]$q['dpi']), '-Depth', [string]([int]$q['depth']), '-Light', $(if ($film) { 'transmissive' } else { 'reflective' }))
  if ($q['w']) { $a += @('-Region', ("{0},{1},{2},{3}" -f $q['x'], $q['y'], $q['w'], $q['h'])) }
  if ($q['dialog'] -eq '1' -or $film) { $a += '-ShowUI' }
  Write-Log ("Scanning via TWAIN: {0} / {1} @ {2} dpi, {3}-bit{4}" -f $src, $(if ($film) { 'film' } else { 'flatbed' }), $q['dpi'], $q['depth'], $(if ($a -contains '-ShowUI') { ' (ScanGear window)' } else { '' }))
  $r = Invoke-Twain $a
  if ($r.notes) { Write-Log ("  driver: " + ($r.notes -join '; ')) }
  if (-not $r.ok) { throw $r.error }
  return @($r.files | ForEach-Object { Register-ScanFile $_ 'image/tiff' })
}

function Invoke-Scan($q) {
  $tmp = Join-Path $env:TEMP ("filmlab_" + [guid]::NewGuid().ToString('N'))
  $useDialog = $q['dialog'] -eq '1'
  if ($useDialog) {
    $cd = New-Object -ComObject WIA.CommonDialog
    # DeviceType=Scanner, Intent=Color, Bias=MaximizeQuality, TIFF, don't force device pick, show UI, no cancel error
    $img = $cd.ShowAcquireImage(1, 1, 131072, $WIA_FORMAT_TIFF, $false, $true, $false)
    if ($null -eq $img) { throw 'Scan cancelled.' }
  } else {
    $dm = New-Object -ComObject WIA.DeviceManager
    $devIndex = [int]($q['device']); if ($devIndex -lt 1) { $devIndex = 1 }
    $info = $dm.DeviceInfos.Item($devIndex)
    $dev = $info.Connect()
    $itemIndex = [int]($q['item']); if ($itemIndex -lt 1) { $itemIndex = 1 }
    if ($itemIndex -gt $dev.Items.Count) { $itemIndex = 1 }
    $item = $dev.Items.Item($itemIndex)
    $props = $item.Properties

    $dpi = [int]($q['dpi']); if ($dpi -lt 50) { $dpi = 300 }
    $depth = [int]($q['depth']); if ($depth -le 0) { $depth = 24 }
    $gray = ($depth -eq 8 -or $depth -eq 16)

    # Intent first (it resets other properties), then data type / depth, then resolution
    [void](Set-Prop $props 6146 ($(if ($gray) { 2 } else { 1 })))        # WIA_IPS_CUR_INTENT
    [void](Set-Prop $props 4103 ($(if ($gray) { 2 } else { 3 })))        # WIA_IPA_DATATYPE gray/color
    $depthOk = Set-Prop $props 4104 $depth                                 # WIA_IPA_DEPTH
    if (-not $depthOk) { [void](Set-Prop $props 4104 ($(if ($gray) { 8 } else { 24 }))) }
    if (-not (Set-Prop $props 6147 $dpi)) { throw "This scanner does not support $dpi dpi on this source. Try a different resolution." }
    [void](Set-Prop $props 6148 $dpi)

    if ($q['w']) {
      $fullW = Get-PropMax $props 6151
      $fullH = Get-PropMax $props 6152
      if ($fullW -and $fullH) {
        $x = [math]::Floor([double]$q['x'] * $fullW); $y = [math]::Floor([double]$q['y'] * $fullH)
        $w = [math]::Max(16, [math]::Floor([double]$q['w'] * $fullW)); $h = [math]::Max(16, [math]::Floor([double]$q['h'] * $fullH))
        if ($x + $w -gt $fullW) { $w = $fullW - $x }
        if ($y + $h -gt $fullH) { $h = $fullH - $y }
        [void](Set-Prop $props 6149 0); [void](Set-Prop $props 6150 0)
        [void](Set-Prop $props 6151 $w); [void](Set-Prop $props 6152 $h)
        [void](Set-Prop $props 6149 $x); [void](Set-Prop $props 6150 $y)
      }
    }
    Write-Log ("Scanning: {0} / item {1} @ {2} dpi, {3}-bit" -f $info.Properties.Item('Name').Value, $itemIndex, $dpi, $depth)
    try {
      $img = $item.Transfer($WIA_FORMAT_TIFF)
    } catch {
      # Some drivers refuse TIFF and/or high bit depth — fall back gracefully
      Write-Log "TIFF transfer refused, retrying as 24-bit BMP ($($_.Exception.Message))"
      [void](Set-Prop $props 4104 ($(if ($gray) { 8 } else { 24 })))
      $img = $item.Transfer($WIA_FORMAT_BMP)
    }
  }
  $ext = switch ($img.FormatID) { $WIA_FORMAT_TIFF { '.tif' } $WIA_FORMAT_BMP { '.bmp' } '{B96B3CAF-0728-11D3-9D7B-0000F81EF32E}' { '.png' } '{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}' { '.jpg' } default { '.bmp' } }
  $path = $tmp + $ext
  $img.SaveFile($path)
  $type = switch ($ext) { '.tif' { 'image/tiff' } '.png' { 'image/png' } '.jpg' { 'image/jpeg' } default { 'image/bmp' } }
  return @(Register-ScanFile $path $type)
}

function Get-WiaError($err) {
  $m = $err.Exception.Message
  $code = '{0:X8}' -f $err.Exception.HResult
  switch -Regex ($code) {
    '80210006' { return 'The scanner is busy. Wait a moment and try again.' }
    '80210005' { return 'The scanner is offline or unplugged.' }
    '80210015' { return 'The scanner could not be found. Is it switched on?' }
    '80210003' { return 'There is no document on the scanner.' }
    '8021000[AC]' { return 'The scanner reported a hardware or lamp problem. Try again.' }
    '80210064' { return 'Scan cancelled.' }
  }
  return $m
}

# ---------------------------------------------------------------- static files
function Send-Static($ctx, [string]$path) {
  if ($path -eq '/' -or $path -eq '') { $path = '/index.html' }
  $rel = [Uri]::UnescapeDataString($path.TrimStart('/')).Replace('/', '\')
  $full = [IO.Path]::GetFullPath((Join-Path $AppRoot $rel))
  if (-not $full.StartsWith($AppRoot, [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $full -PathType Leaf)) {
    Send-Bytes $ctx 404 'text/plain' ([Text.Encoding]::UTF8.GetBytes('Not found'))
    return
  }
  if ($full -like '*\bridge\*') { Send-Bytes $ctx 403 'text/plain' ([Text.Encoding]::UTF8.GetBytes('Forbidden')); return }
  $ext = [IO.Path]::GetExtension($full).ToLower()
  $type = if ($Mime.ContainsKey($ext)) { $Mime[$ext] } else { 'application/octet-stream' }
  Send-Bytes $ctx 200 $type ([IO.File]::ReadAllBytes($full))
}

# ---------------------------------------------------------------- main loop
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
try { $listener.Start() } catch {
  Write-Host "Could not start on port $Port. Is FilmLab already running? ($($_.Exception.Message))" -ForegroundColor Red
  if (-not $NoBrowser) { Start-Process "http://localhost:$Port/" }
  exit 1
}

Write-Host ''
Write-Host '  FilmLab is running' -ForegroundColor Yellow
Write-Host "  Open  http://localhost:$Port/  in Chrome or Edge" -ForegroundColor Yellow
Write-Host '  (click "Install app" in the app or the install icon in the address bar to add it to your computer)'
Write-Host '  Keep this window open while scanning. Close it or press Ctrl+C to stop.'
Write-Host ''
if (-not $NoBrowser) { Start-Process "http://localhost:$Port/" }

try {
  while ($listener.IsListening) {
    $task = $listener.GetContextAsync()
    while (-not $task.AsyncWaitHandle.WaitOne(300)) { }
    $ctx = $task.Result
    $req = $ctx.Request
    $path = $req.Url.AbsolutePath
    try {
      if ($req.HttpMethod -eq 'OPTIONS') { Send-Bytes $ctx 204 'text/plain' ([byte[]]@()); continue }
      switch ($path) {
        '/api/status' {
          $wia = $true
          try { [void](New-Object -ComObject WIA.DeviceManager) } catch { $wia = $false }
          Send-Json $ctx 200 @{ ok = $true; app = 'FilmLab Scanner Bridge'; version = $Version; wia = $wia }
        }
        '/api/devices' {
          # Is a Canon scanner switched to WinUSB (FilmLab direct USB)? Then Windows' scanner
          # drivers can't reach it, and only the browser's USB driver can.
          $winusb = $false
          try {
            foreach ($d in (Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue | Where-Object { $_.InstanceId -match 'VID_04A9' })) {
              if ((Get-PnpDeviceProperty -InstanceId $d.InstanceId -KeyName DEVPKEY_Device_Service -ErrorAction SilentlyContinue).Data -eq 'WinUSB') { $winusb = $true }
            }
          } catch { }
          $devs = if ($winusb) { @() } else { Get-ScannerInfos }
          Send-Json $ctx 200 @{ devices = @($devs); winusb = $winusb }
        }
        '/api/scan' {
          $q = @{}
          foreach ($k in $req.QueryString.AllKeys) { $q[$k] = $req.QueryString[$k] }
          try {
            $files = if (([string]$q['device']).StartsWith('twain:')) { Invoke-TwainScan $q } else { Invoke-Scan $q }
            Write-Log ("Scan done: {0} image(s)" -f @($files).Count)
            Send-Json $ctx 200 @{ files = @($files) }
          } catch {
            $msg = Get-WiaError $_
            Write-Log "Scan error: $msg"
            Send-Json $ctx 500 @{ error = $msg }
          }
        }
        '/api/save' {
          # saves an exported image into FilmLab\_work (local review of results)
          $name = [IO.Path]::GetFileName([string]$req.QueryString['name'])
          if (-not $name -or $name -notmatch '^[\w\-. ]+\.(jpg|png|tif)$') { Send-Json $ctx 400 @{ error = 'bad name' }; break }
          $dir = Join-Path $AppRoot '_work'
          New-Item -ItemType Directory -Force $dir | Out-Null
          $ms = New-Object IO.MemoryStream
          $req.InputStream.CopyTo($ms)
          [IO.File]::WriteAllBytes((Join-Path $dir $name), $ms.ToArray())
          Send-Json $ctx 200 @{ ok = $true; bytes = $ms.Length }
        }
        '/api/file' {
          $id = $req.QueryString['id']
          if (-not $id -or -not $ScanFiles.ContainsKey($id)) { Send-Json $ctx 404 @{ error = 'Scan file not found.' }; break }
          $f = $ScanFiles[$id]
          $bytes = [IO.File]::ReadAllBytes($f.path)
          Send-Bytes $ctx 200 $f.type $bytes
          Remove-Item $f.path -ErrorAction SilentlyContinue
          $ScanFiles.Remove($id)
        }
        default { Send-Static $ctx $path }
      }
    } catch {
      Write-Log "Error: $($_.Exception.Message)"
      try { Send-Json $ctx 500 @{ error = $_.Exception.Message } } catch { }
    }
  }
} finally {
  $listener.Stop()
}
