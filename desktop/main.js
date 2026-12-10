// FilmLab desktop app (Windows, macOS, Linux).
// Wraps the FilmLab web app in its own window. Differences from the browser version:
//  * the scanner is allowed straight away (no "pick a device" box) — Canon USB scanners via WebUSB
//  * on Windows the FilmLab Scanner Bridge starts with the app, so every TWAIN/WIA scanner works
//  * runs fully offline; photos never leave the computer
const { app, BrowserWindow, protocol, net, session, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');

const WEB_ROOT = app.isPackaged ? path.join(process.resourcesPath, 'web') : path.join(__dirname, '..');
const BRIDGE_PORT = 8731;
const SCANNER_VENDORS = [0x04a9 /* Canon */, 0x04b8 /* Epson */, 0x04f9 /* Brother */, 0x03f0 /* HP */, 0x07b3 /* Plustek */];

protocol.registerSchemesAsPrivileged([
  { scheme: 'filmlab', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, allowServiceWorkers: false } },
]);

let bridge = null;
function startBridge() {
  if (process.platform !== 'win32') return Promise.resolve(false);
  const script = path.join(WEB_ROOT, 'bridge', 'ScannerBridge.ps1');
  if (!fs.existsSync(script)) return Promise.resolve(false);
  return new Promise((resolve) => {
    // already running (e.g. started by Start-FilmLab.cmd)?
    http.get({ host: '127.0.0.1', port: BRIDGE_PORT, path: '/api/status', timeout: 800 }, () => resolve(true)).on('error', () => {
      bridge = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-STA', '-WindowStyle', 'Hidden', '-File', script, '-NoBrowser'], { windowsHide: true, stdio: 'ignore' });
      let tries = 0;
      const poll = () => http.get({ host: '127.0.0.1', port: BRIDGE_PORT, path: '/api/status', timeout: 800 }, () => resolve(true))
        .on('error', () => (++tries > 25 ? resolve(false) : setTimeout(poll, 300)));
      poll();
    });
  });
}

function createWindow(url) {
  const win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1000, minHeight: 640,
    backgroundColor: '#121110', title: 'FilmLab ScanEasy',
    icon: path.join(WEB_ROOT, 'icons', 'icon-512.png'),
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  win.loadURL(url);
  // links to websites open in the normal browser
  win.webContents.setWindowOpenHandler(({ url: u }) => { if (/^https?:/.test(u) && !u.includes('localhost')) shell.openExternal(u); return { action: 'deny' }; });
  return win;
}

app.whenReady().then(async () => {
  // serve the app from disk under filmlab:// (a secure origin, needed for WebUSB)
  protocol.handle('filmlab', (req) => {
    const u = new URL(req.url);
    let p = decodeURIComponent(u.pathname);
    if (p === '/' || p === '') p = '/index.html';
    const file = path.normalize(path.join(WEB_ROOT, p));
    if (!file.startsWith(WEB_ROOT)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });

  // scanners: allow USB scanners without the browser's chooser box
  const ses = session.defaultSession;
  ses.setDevicePermissionHandler((d) => d.deviceType === 'usb' && SCANNER_VENDORS.includes(d.device.vendorId));
  ses.setPermissionCheckHandler((wc, permission) => permission === 'usb' || permission === 'clipboard-read' || permission === 'clipboard-sanitized-write');
  ses.on('select-usb-device', (event, details, callback) => {
    event.preventDefault();
    const dev = details.deviceList.find((d) => SCANNER_VENDORS.includes(d.vendorId)) || details.deviceList[0];
    callback(dev ? dev.deviceId : '');
  });

  const { setupScanners, windowsRevert } = require('./scanner-setup');
  let mainWin = null;
  const scannerChanged = () => mainWin && !mainWin.isDestroyed() && mainWin.webContents.executeJavaScript('window.dispatchEvent(new Event("filmlab-scanner-changed"))').catch(() => {});
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { role: 'fileMenu' }, { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    {
      label: 'Scanner', submenu: [
        { label: 'Connect / set up my scanner…', click: () => setupScanners(mainWin, { force: true, onReady: scannerChanged }) },
        ...(process.platform === 'win32' ? [{ label: 'Switch Canon 8800F back to Canon’s driver…', click: () => windowsRevert(mainWin) }] : []),
      ],
    },
    { role: 'windowMenu' },
    { label: 'Help', submenu: [{ label: 'FilmLab ScanEasy website', click: () => shell.openExternal(require('./package.json').homepage) }] },
  ]));

  // Windows: the Scanner Bridge (TWAIN/WIA for every scanner). Mac/Linux: the SANE bridge when
  // SANE is installed. Everywhere: FilmLab's own USB driver for the Canon CanoScan 8800F.
  let bridgeOk = await startBridge();
  if (!bridgeOk && process.platform !== 'win32') {
    try { bridgeOk = !!(await require('./sane-bridge').startSaneBridge(BRIDGE_PORT)); } catch (e) { console.error('SANE bridge', e); }
  }
  const url = process.platform === 'win32' && bridgeOk ? `http://localhost:${BRIDGE_PORT}/` : 'filmlab://app/index.html';
  mainWin = createWindow(url);
  // first start: make sure the scanner can connect (asks before changing anything)
  mainWin.webContents.once('did-finish-load', () => setTimeout(() => setupScanners(mainWin, { onReady: scannerChanged }), 1500));
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) mainWin = createWindow(url); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('quit', () => { if (bridge) try { bridge.kill(); } catch {} });
