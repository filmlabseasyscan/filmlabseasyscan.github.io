@echo off
:: Switches the CanoScan 8800F back from WinUSB (FilmLab direct USB) to Canon's own driver,
:: so ScanGear / Windows Scan work again. Asks for admin rights.
net session >nul 2>&1 || (powershell -NoProfile -Command "Start-Process -Verb RunAs -FilePath '%~f0'" & exit /b)
echo Switching the CanoScan 8800F back to Canon's driver...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$d = Get-PnpDevice | ? { $_.InstanceId -match 'VID_04A9&PID_1901' } | Select -First 1;" ^
  "if (-not $d) { Write-Host 'Scanner not found - is it plugged in and switched on?'; exit 1 };" ^
  "$inf = (Get-PnpDeviceProperty -InstanceId $d.InstanceId -KeyName DEVPKEY_Device_DriverInfPath).Data;" ^
  "$prov = (Get-PnpDeviceProperty -InstanceId $d.InstanceId -KeyName DEVPKEY_Device_DriverProvider).Data;" ^
  "if ($prov -ne 'libwdi') { Write-Host 'Already using Canon''s driver.'; exit 0 };" ^
  "pnputil /delete-driver $inf /uninstall /force | Out-Null;" ^
  "pnputil /remove-device $d.InstanceId | Out-Null;" ^
  "pnputil /scan-devices | Out-Null; Start-Sleep 3;" ^
  "$d2 = Get-PnpDevice | ? { $_.InstanceId -match 'VID_04A9&PID_1901' } | Select -First 1;" ^
  "Write-Host ('Now using: ' + (Get-PnpDeviceProperty -InstanceId $d2.InstanceId -KeyName DEVPKEY_Device_Service).Data)"
echo.
echo Done. If it still says WinUSB, unplug the scanner and plug it back in.
pause
