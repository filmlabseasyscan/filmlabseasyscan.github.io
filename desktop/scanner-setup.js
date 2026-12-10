// One-time scanner setup per operating system, done for the user:
//  Linux   : USB permission rule (so FilmLab may talk to the scanner) + offer to add SANE
//            (support for nearly every scanner). The .deb installer does the rule automatically.
//  Windows : Canon CanoScan 8800F -> FilmLab USB driver (WinUSB) through the bundled Zadig, so
//            film scans with the backlight work directly. All other scanners keep their normal driver.
//  macOS   : nothing to install — macOS lets apps use USB scanners directly.
const { dialog, shell, app } = require('electron');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const RULES_FILE = '/etc/udev/rules.d/70-filmlab-scanners.rules';
const RULES = [
  '# FilmLab: let the logged-in user use USB scanners',
  'SUBSYSTEM=="usb", ATTRS{idVendor}=="04a9", ATTRS{idProduct}=="1901", MODE="0666", TAG+="uaccess"',
  'SUBSYSTEM=="usb", ENV{libsane_matched}=="yes", MODE="0666", TAG+="uaccess"',
  '',
].join('\n');

const prefsFile = () => path.join(app.getPath('userData'), 'scanner-setup.json');
const prefs = () => { try { return JSON.parse(fs.readFileSync(prefsFile(), 'utf8')); } catch { return {}; } };
const savePrefs = (p) => { try { fs.writeFileSync(prefsFile(), JSON.stringify({ ...prefs(), ...p })); } catch {} };
const run = (bin, args, opts = {}) => new Promise((resolve) => execFile(bin, args, { timeout: 15 * 60 * 1000, ...opts }, (err, out, errOut) => resolve({ ok: !err, out: String(out || ''), err: String(errOut || err?.message || '') })));
const has = (bin) => ['/usr/bin', '/usr/local/bin', '/bin', '/usr/sbin', '/sbin'].some((d) => fs.existsSync(path.join(d, bin)));

// ---------------- Linux ----------------
async function linuxSetup(win, { force = false } = {}) {
  const p = prefs();
  if (!fs.existsSync(RULES_FILE) && (force || !p.linuxRulesDeclined)) {
    const r = await dialog.showMessageBox(win, {
      type: 'question', buttons: ['Allow', 'Not now'], defaultId: 0, cancelId: 1,
      title: 'Connect your scanner',
      message: 'Let FilmLab use USB scanners?',
      detail: 'Linux only lets programs use USB scanners after a one-time permission is added. Your password is asked once.',
      checkboxLabel: "Don't ask again", checkboxChecked: false,
    });
    if (r.response === 0) {
      const b64 = Buffer.from(RULES).toString('base64');
      const res = await run('pkexec', ['sh', '-c', `echo ${b64} | base64 -d > ${RULES_FILE} && udevadm control --reload-rules && udevadm trigger --subsystem-match=usb --action=add`]);
      if (res.ok) await dialog.showMessageBox(win, { type: 'info', message: 'Scanner access is on.', detail: 'If your scanner was already plugged in, unplug it and plug it back in once.' });
      else await dialog.showMessageBox(win, { type: 'warning', message: 'Could not add the scanner permission.', detail: `Run this in a terminal instead:\n\necho '${b64}' | base64 -d | sudo tee ${RULES_FILE} && sudo udevadm control --reload-rules` });
    } else if (r.checkboxChecked) savePrefs({ linuxRulesDeclined: true });
  }
  // SANE = drivers for almost every scanner (Epson, Canon, HP, Brother, Plustek…)
  if (!has('scanimage') && (force || !prefs().saneDeclined)) {
    const pm = has('apt-get') ? ['apt-get', 'install', '-y', 'sane-utils'] : has('dnf') ? ['dnf', 'install', '-y', 'sane-backends'] : has('pacman') ? ['pacman', '-S', '--noconfirm', 'sane'] : has('zypper') ? ['zypper', '--non-interactive', 'install', 'sane-backends'] : null;
    const r = await dialog.showMessageBox(win, {
      type: 'question', buttons: pm ? ['Install', 'Not now'] : ['OK'], defaultId: 0, cancelId: pm ? 1 : 0,
      title: 'Support for more scanners',
      message: 'Add support for nearly every scanner?',
      detail: pm
        ? 'FilmLab can use SANE, the free Linux scanner drivers (Epson Perfection, Canon, HP, Brother, Plustek…). The Canon CanoScan 8800F already works without it.'
        : 'Install your distribution\'s "sane" / "sane-utils" package to use scanners other than the Canon CanoScan 8800F.',
      checkboxLabel: "Don't ask again", checkboxChecked: false,
    });
    if (pm && r.response === 0) {
      const res = await run('pkexec', pm);
      await dialog.showMessageBox(win, res.ok
        ? { type: 'info', message: 'Scanner drivers installed.', detail: 'Restart FilmLab to use them.' }
        : { type: 'warning', message: 'Installation did not finish.', detail: `You can install it in a terminal: sudo ${pm.join(' ')}` });
    } else if (r.checkboxChecked) savePrefs({ saneDeclined: true });
  }
}

// ---------------- Windows ----------------
const CANON_8800F = 'VID_04A9&PID_1901';
async function win8800fState() {
  const ps = `$d = Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue | ? { $_.InstanceId -match '${CANON_8800F}' } | Select -First 1; if ($d) { (Get-PnpDeviceProperty -InstanceId $d.InstanceId -KeyName DEVPKEY_Device_Service).Data } else { 'none' }`;
  const r = await run('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 20000 });
  const s = r.out.trim();
  return s === 'none' || !s ? 'absent' : /^winusb$/i.test(s) ? 'ready' : 'canon';
}
function zadigPaths() {
  const dir = app.isPackaged ? path.join(process.resourcesPath, 'vendor') : path.join(__dirname, 'vendor');
  return { exe: path.join(dir, 'zadig.exe'), ini: path.join(dir, 'zadig.ini') };
}
async function windowsSetup(win, { force = false, onReady } = {}) {
  const state = await win8800fState();
  if (state === 'ready') { onReady && onReady(); return 'ready'; }
  if (state === 'absent') {
    if (force) await dialog.showMessageBox(win, { type: 'info', message: 'No Canon CanoScan 8800F found.', detail: 'Plug it in and switch it on. Other scanners work through their normal Windows driver — just press Scan.' });
    return state;
  }
  if (!force && prefs().winDeclined) return state;
  const r = await dialog.showMessageBox(win, {
    type: 'question', buttons: ['Set up now', 'Later'], defaultId: 0, cancelId: 1,
    title: 'Connect your Canon CanoScan 8800F',
    message: 'Scan film with the backlight directly in FilmLab?',
    detail: 'One time only: the scanner switches to the FilmLab USB driver (about 1 minute).\n\nIn the window that opens:\n  1. Choose "CanoScan" in the list\n  2. Leave "WinUSB" selected on the right\n  3. Click "Replace Driver" and wait for "success"\n\nYou can switch back to Canon\'s driver any time from the Scanner menu.',
    checkboxLabel: "Don't ask again", checkboxChecked: false,
  });
  if (r.response !== 0) { if (r.checkboxChecked) savePrefs({ winDeclined: true }); return state; }
  const z = zadigPaths();
  if (!fs.existsSync(z.exe)) {
    await dialog.showMessageBox(win, { type: 'warning', message: 'The driver tool is missing from this copy of FilmLab.', detail: 'Download Zadig from zadig.akeo.ie and follow the same steps.' });
    shell.openExternal('https://zadig.akeo.ie/');
    return state;
  }
  // Zadig asks Windows for permission itself (shell.openPath shows the normal UAC prompt)
  const err = await shell.openPath(z.exe);
  if (err) { await dialog.showMessageBox(win, { type: 'warning', message: 'Could not start the driver tool.', detail: err }); return state; }
  // wait for the switch, then connect automatically
  for (let i = 0; i < 300; i++) {
    await new Promise((res) => setTimeout(res, 2000));
    if ((await win8800fState()) === 'ready') {
      onReady && onReady();
      dialog.showMessageBox(win, { type: 'info', message: 'Your scanner is connected.', detail: 'Open Scan, choose "Film / Transparency (backlight)" and press Preview.' });
      return 'ready';
    }
  }
  return state;
}
async function windowsRevert(win) {
  const cmd = app.isPackaged ? path.join(process.resourcesPath, 'web', 'Switch-Scanner-To-Canon-Driver.cmd') : path.join(__dirname, '..', 'Switch-Scanner-To-Canon-Driver.cmd');
  const err = await shell.openPath(cmd);
  if (err) dialog.showMessageBox(win, { type: 'warning', message: 'Could not start the switch-back tool.', detail: err });
}

async function setupScanners(win, opts = {}) {
  try {
    if (process.platform === 'linux') return await linuxSetup(win, opts);
    if (process.platform === 'win32') return await windowsSetup(win, opts);
    if (opts.force) {
      await dialog.showMessageBox(win, {
        type: 'info', message: 'Nothing to install on a Mac.',
        detail: 'Plug in your Canon CanoScan 8800F and FilmLab connects to it directly.\n\nFor other scanners: install SANE with Homebrew ("brew install sane-backends") and restart FilmLab, or scan with any program and use Watch folder.',
      });
    }
  } catch (e) {
    console.error('scanner setup', e);
  }
}

module.exports = { setupScanners, windowsRevert, win8800fState, RULES };
