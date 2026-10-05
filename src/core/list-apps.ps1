# Windows PowerShell 5.1+. Lists Start Menu apps and caches 32px PNG icons in .\icons (cwd = app data dir).
# Prints JSON [{ name, path, icon, processName }]. Keep this file ASCII: PowerShell 5.1 reads BOM-less files as ANSI.
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Drawing
$shell = New-Object -ComObject WScript.Shell
$out = Join-Path (Get-Location) "icons"
New-Item -ItemType Directory -Force -Path $out | Out-Null
$dirs = @("$env:ProgramData\Microsoft\Windows\Start Menu\Programs", "$env:APPDATA\Microsoft\Windows\Start Menu\Programs")
$seen = @{}
$apps = foreach ($lnk in Get-ChildItem -Path $dirs -Recurse -Filter *.lnk -ErrorAction SilentlyContinue) {
  $s = $shell.CreateShortcut($lnk.FullName)
  $target = $s.TargetPath
  if (-not $target -or -not $target.EndsWith(".exe", "OrdinalIgnoreCase") -or -not (Test-Path $target)) { continue }
  # Squirrel-installed apps (Discord, Slack, ...) start through Update.exe --processStart <real exe>.
  $proc = $null
  if ((Split-Path $target -Leaf) -eq "Update.exe" -and $s.Arguments -match '--processStart\s+"?([^"\s]+)') { $proc = $Matches[1] }
  $key = if ($proc) { $proc } else { $target.ToLower() }
  if ($seen.ContainsKey($key)) { continue }
  $seen[$key] = $true
  $icon = Join-Path $out (($target -replace '[^A-Za-z0-9]', '_') + ".png")
  if (-not (Test-Path $icon)) {
    try { [System.Drawing.Icon]::ExtractAssociatedIcon($target).ToBitmap().Save($icon, [System.Drawing.Imaging.ImageFormat]::Png) } catch { $icon = $null }
  }
  [pscustomobject]@{ name = $lnk.BaseName; path = $target; icon = $icon; processName = $proc }
}
ConvertTo-Json -InputObject @($apps) -Compress
