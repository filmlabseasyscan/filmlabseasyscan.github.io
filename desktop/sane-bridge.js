// FilmLab Scanner Bridge for macOS and Linux, built on SANE (the standard scanner system on Linux,
// also available on Mac through Homebrew). It speaks exactly the same little HTTP API as the
// Windows bridge (bridge/ScannerBridge.ps1), so the app's Scan dialog works unchanged:
//   GET  /api/status            -> { ok, app, sane }
//   GET  /api/devices           -> { devices: [{ index, name, items: [{ index, name, maxDpi, dpis, depths }] }] }
//   POST /api/scan?device&item&dpi&depth&x&y&w&h -> { files: [{ id, type }] }
//   GET  /api/file?id           -> the scanned TIFF
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');

const SANE_PATHS = ['/usr/bin', '/usr/local/bin', '/opt/homebrew/bin', '/opt/local/bin'];
function findScanimage() {
  for (const d of SANE_PATHS) { const p = path.join(d, 'scanimage'); if (fs.existsSync(p)) return p; }
  return null;
}

const run = (bin, args, timeout = 60000) => new Promise((resolve, reject) => {
  execFile(bin, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
    if (err) reject(new Error((stderr || err.message || '').toString().trim().split('\n').pop() || 'scanimage failed'));
    else resolve(stdout.toString());
  });
});

// "--source Flatbed|Transparency Unit [Flatbed]"  /  "--resolution 75..4800dpi [75]"  /  "-x 0..216.069mm [216.069]"
function parseOptions(text) {
  const opts = {};
  for (const line of text.split('\n')) {
    const m = line.match(/^\s+(--?[\w-]+)\s+(.*?)\s*\[([^\]]*)\]\s*$/);
    if (!m) continue;
    const [, name, spec, cur] = m;
    const o = { cur, list: null, min: null, max: null, unit: '' };
    const range = spec.match(/^(-?[\d.]+)\.\.(-?[\d.]+)\s*([a-z%]*)/i);
    if (range) { o.min = +range[1]; o.max = +range[2]; o.unit = range[3]; }
    else { const u = spec.match(/([a-z%]+)$/i); o.unit = u && /dpi|mm|bit/i.test(u[1]) ? u[1] : ''; o.list = spec.replace(/(dpi|mm|bit)$/i, '').split('|').map((s) => s.trim()).filter(Boolean); }
    opts[name.replace(/^-+/, '')] = o;
  }
  return opts;
}

function startSaneBridge(port = 8731) {
  const scanimage = findScanimage();
  if (!scanimage) return Promise.resolve(null);
  const files = new Map();
  let cache = null, cacheAt = 0;
  const optCache = new Map();

  async function deviceOptions(dev) {
    if (!optCache.has(dev)) optCache.set(dev, parseOptions(await run(scanimage, ['-d', dev, '-A'], 45000)));
    return optCache.get(dev);
  }
  async function listDevices() {
    if (cache && Date.now() - cacheAt < 20000) return cache;
    const out = await run(scanimage, ['-f', '%d|%v|%m%n'], 30000).catch(() => '');
    const devices = [];
    for (const line of out.split('\n')) {
      const [dev, vendor, model] = line.split('|');
      if (!dev) continue;
      let o = {};
      try { o = await deviceOptions(dev); } catch {}
      const dpiList = o.resolution?.list ? o.resolution.list.map(Number).filter(Boolean) : null;
      const maxDpi = dpiList ? Math.max(...dpiList) : o.resolution?.max || 1200;
      const depths = o.depth?.list?.includes('16') ? [48, 24] : [24];
      const sources = o.source?.list?.length ? o.source.list : ['Flatbed'];
      devices.push({
        index: 'sane:' + dev,
        name: `${vendor || ''} ${model || dev}`.trim() + ' — FilmLab (SANE)',
        items: sources.map((s) => ({ index: s, name: /transpar|film|tpu|tma|negative|positive|slide/i.test(s) ? `${s} (film / backlight)` : s, maxDpi, dpis: dpiList || undefined, depths })),
      });
    }
    cache = { devices }; cacheAt = Date.now();
    return cache;
  }

  async function scan(q) {
    const dev = String(q.device || '').replace(/^sane:/, '');
    if (!dev) throw new Error('No scanner selected.');
    const o = await deviceOptions(dev);
    const args = ['-d', dev, '--format=tiff'];
    if (o.source && q.item && o.source.list?.includes(q.item)) args.push('--source', q.item);
    if (o.mode?.list?.some((m) => /^colou?r$/i.test(m))) args.push('--mode', o.mode.list.find((m) => /^colou?r$/i.test(m)));
    if (o.depth?.list?.includes('16') && Number(q.depth) >= 48) args.push('--depth', '16');
    let dpi = Number(q.dpi) || 300;
    const dl = (o.resolution?.list || []).map(Number).filter((v) => v > 0); // lists may contain "auto"
    if (dl.length) { const want = dpi; dpi = dl.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a), dl[0]); }
    else if (o.resolution?.max) dpi = Math.min(o.resolution.max, Math.max(o.resolution.min || 1, dpi));
    args.push('--resolution', String(dpi));
    // region of the glass (normalised 0..1 -> millimetres)
    const W = o.x?.max, H = o.y?.max;
    if (W && H && q.w != null) {
      const x = +q.x || 0, y = +q.y || 0, w = +q.w || 1, h = +q.h || 1;
      args.push('-l', (x * W).toFixed(2), '-t', (y * H).toFixed(2), '-x', (w * W).toFixed(2), '-y', (h * H).toFixed(2));
    }
    const id = `scan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const file = path.join(os.tmpdir(), `filmlab-${id}.tif`);
    await new Promise((resolve, reject) => {
      const p = spawn(scanimage, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      const outS = fs.createWriteStream(file);
      let err = '';
      p.stdout.pipe(outS);
      p.stderr.on('data', (d) => { err += d; });
      const t = setTimeout(() => { p.kill(); reject(new Error('The scanner took too long.')); }, 20 * 60 * 1000);
      p.on('error', (e) => { clearTimeout(t); reject(e); });
      p.on('close', (code) => {
        clearTimeout(t);
        outS.end(() => (code === 0 ? resolve() : reject(new Error(err.trim().split('\n').pop() || `scanimage exited with ${code}`))));
      });
    });
    files.set(id, file);
    return { files: [{ id, type: 'image/tiff' }] };
  }

  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://localhost');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    try {
      if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
      if (u.pathname === '/api/status') return json(200, { ok: true, app: 'FilmLab SANE Bridge', sane: true });
      if (u.pathname === '/api/devices') return json(200, await listDevices());
      if (u.pathname === '/api/scan') return json(200, await scan(Object.fromEntries(u.searchParams)));
      if (u.pathname === '/api/file') {
        const f = files.get(u.searchParams.get('id'));
        if (!f || !fs.existsSync(f)) return json(404, { error: 'Scan file not found.' });
        files.delete(u.searchParams.get('id'));
        res.writeHead(200, { 'Content-Type': 'image/tiff' });
        const s = fs.createReadStream(f);
        s.pipe(res);
        s.on('close', () => fs.unlink(f, () => {}));
        return;
      }
      json(404, { error: 'Not found' });
    } catch (e) {
      json(500, { error: e.message || String(e) });
    }
  });
  return new Promise((resolve) => {
    server.once('error', () => resolve(null)); // port busy: another bridge already runs
    server.listen(port, '127.0.0.1', () => resolve({ server, scanimage }));
  });
}

module.exports = { startSaneBridge, findScanimage, parseOptions };
