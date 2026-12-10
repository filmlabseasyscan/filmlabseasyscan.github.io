@echo off
:: Lets FilmLab (http://localhost:8731) use the CanoScan 8800F in Chrome and Edge
:: without the "pick a device" box. Asks for admin rights once.
net session >nul 2>&1 || (powershell -NoProfile -Command "Start-Process -Verb RunAs -FilePath '%~f0'" & exit /b)
set "POL=[{\"devices\":[{\"vendor_id\":1193,\"product_id\":6401}],\"urls\":[\"http://localhost:8731\",\"http://127.0.0.1:8731\"]}]"
reg add "HKLM\SOFTWARE\Policies\Google\Chrome" /v WebUsbAllowDevicesForUrls /t REG_SZ /d "%POL%" /f >nul
reg add "HKLM\SOFTWARE\Policies\Microsoft\Edge" /v WebUsbAllowDevicesForUrls /t REG_SZ /d "%POL%" /f >nul
echo.
echo Done. FilmLab may now use your CanoScan 8800F.
echo Close ALL Chrome windows and open FilmLab again (or visit chrome://policy and press "Reload policies").
echo.
timeout /t 8
