<#
 CORTEXA Scan Bridge installer for Windows. Installs for the current person only. No administrator rights needed.
   .\install-windows.ps1 -Origin https://office.example.org [-Escl http://192.168.1.50/eSCL] [-BinaryPath .\cortexa-scan-bridge.exe] [-NoStart] [-NoPair]
   .\install-windows.ps1 -Uninstall [-Purge]
#>
param(
  [string[]]$Origin = @(), [string[]]$Escl = @(), [string]$BinaryPath = '',
  [switch]$NoStart, [switch]$NoPair, [switch]$Uninstall, [switch]$Purge
)
$ErrorActionPreference = 'Stop'
$Dir = if ($env:CSB_INSTALL_DIR) { $env:CSB_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA 'CORTEXA Scan Bridge' }
$Exe = Join-Path $Dir 'cortexa-scan-bridge.exe'; $Vbs = Join-Path $Dir 'launch-hidden.vbs'
$RunKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'; $RunName = 'CORTEXAScanBridge'
$Lnk = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\CORTEXA Scan pairing code.lnk'

if ($Uninstall) {
  Get-Process -Name 'cortexa-scan-bridge' -ErrorAction SilentlyContinue | Stop-Process -Force
  Remove-ItemProperty -Path $RunKey -Name $RunName -ErrorAction SilentlyContinue
  Remove-Item $Lnk -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 500; Remove-Item $Dir -Recurse -Force -ErrorAction SilentlyContinue
  if ($Purge) { Remove-Item (Join-Path $env:APPDATA 'CORTEXA Scan Bridge') -Recurse -Force -ErrorAction SilentlyContinue }
  Write-Host ('CORTEXA Scan Bridge removed.' + $(if (-not $Purge) { ' Settings and pairings were kept. Use -Purge to remove them too.' }))
  return
}

if ($Origin.Count -eq 0) { throw 'Give the CORTEXA website address, for example: -Origin https://office.example.org' }
if (-not $BinaryPath) { $BinaryPath = Join-Path $PSScriptRoot 'cortexa-scan-bridge.exe' }
if (-not (Test-Path $BinaryPath)) { throw "The program was not found at $BinaryPath. Use -BinaryPath to say where it is." }

Get-Process -Name 'cortexa-scan-bridge' -ErrorAction SilentlyContinue | Stop-Process -Force   # so the file can be replaced
New-Item -ItemType Directory -Force -Path $Dir | Out-Null
Copy-Item $BinaryPath $Exe -Force
Unblock-File $Exe -ErrorAction SilentlyContinue                                                # removes the "downloaded from the internet" mark

$cfg = @(); foreach ($o in $Origin) { $cfg += '--origin'; $cfg += $o }; foreach ($e in $Escl) { $cfg += '--escl'; $cfg += $e }
& $Exe configure @cfg
if ($LASTEXITCODE -ne 0) { throw 'The settings could not be saved.' }

# Start without a console window flashing up: a tiny launcher runs the program hidden.
Set-Content -Path $Vbs -Encoding ASCII -Value @('Set sh = CreateObject("WScript.Shell")', ('sh.Run """{0}""", 0, False' -f $Exe))
$Launch = 'wscript.exe //B //Nologo "{0}"' -f $Vbs
New-Item -Path $RunKey -Force | Out-Null; Set-ItemProperty -Path $RunKey -Name $RunName -Value $Launch

$sh = New-Object -ComObject WScript.Shell; $s = $sh.CreateShortcut($Lnk)
$s.TargetPath = "$env:SystemRoot\System32\cmd.exe"; $s.Arguments = ('/k ""{0}" pair"' -f $Exe); $s.Description = "Show the code that connects CORTEXA Scan to this computer's scanners"; $s.Save()

if (-not $NoStart) { Start-Process -FilePath 'wscript.exe' -ArgumentList @('//B', '//Nologo', ('"{0}"' -f $Vbs)) -WindowStyle Hidden }
Write-Host "CORTEXA Scan Bridge installed in $Dir"
if (-not $NoStart -and -not $NoPair) {
  $ok = $false; for ($i = 0; $i -lt 15 -and -not $ok; $i++) { & $Exe pair --no-open *> $null; if ($LASTEXITCODE -eq 0) { $ok = $true } else { Start-Sleep -Seconds 1 } }
  & $Exe pair
} else { Write-Host 'To get the pairing code later, open "CORTEXA Scan pairing code" from the Start menu.' }
