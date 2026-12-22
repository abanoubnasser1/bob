# Creates "Bob" shortcuts on the Desktop, in the Start menu, and in the Startup folder
# (so Bob opens when you sign in to Windows). Run again any time; it just overwrites them.
# Usage:  npm run shortcuts      (or: powershell -ExecutionPolicy Bypass -File scripts\install-shortcuts.ps1)
#         add -Remove to delete them.
param([switch]$Remove)

$root = Split-Path -Parent $PSScriptRoot
$electron = Join-Path $root 'node_modules\electron\dist\electron.exe'
$icon = Join-Path $root 'assets\bob.ico'
if (-not (Test-Path $electron)) { Write-Error "electron.exe not found - run 'npm install' first"; exit 1 }

$places = [ordered]@{
  'Desktop'    = [Environment]::GetFolderPath('Desktop')
  'Start menu' = [Environment]::GetFolderPath('Programs')
  'Startup'    = [Environment]::GetFolderPath('Startup')
}

$ws = New-Object -ComObject WScript.Shell
foreach ($name in $places.Keys) {
  $file = Join-Path $places[$name] 'Bob.lnk'
  if ($Remove) { Remove-Item $file -ErrorAction SilentlyContinue; Write-Output "removed  $file"; continue }
  $lnk = $ws.CreateShortcut($file)
  $lnk.TargetPath = $electron
  $lnk.Arguments = "`"$root`"" + $(if ($name -eq 'Startup') { ' --startup' } else { '' })
  $lnk.WorkingDirectory = $root
  $lnk.IconLocation = "$icon,0"
  $lnk.Description = 'Bob - personal assistant'
  $lnk.WindowStyle = 7 # minimized (Bob has no normal window anyway)
  $lnk.Save()
  Write-Output "created  $file"
}
