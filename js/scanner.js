// Client for the FilmLab Scanner Bridge (bridge/ScannerBridge.ps1), a tiny local server
// that drives any WIA scanner on Windows. When the app itself is served by the bridge the
// API is same-origin; otherwise we talk to http://localhost:8731.

const PORT = 8731;
const BASE = location.port === String(PORT) && /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? '' : `http://localhost:${PORT}`;

async function getJSON(path, opts = {}) {
  const r = await fetch(BASE + path, opts);
  const t = await r.text();
  let j;
  try { j = JSON.parse(t); } catch { throw new Error(t || `HTTP ${r.status}`); }
  if (!r.ok || j.error) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

export async function bridgeStatus() {
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), 1500);
  try {
    return await getJSON('/api/status', { signal: ctl.signal });
  } catch {
    return null;
  } finally {
    clearTimeout(to);
  }
}

export function listDevices() {
  return getJSON('/api/devices');
}

// opts: { device, item, dpi, depth, region:{x,y,w,h} normalized, dialog }
export async function scan(opts) {
  const q = new URLSearchParams({
    device: opts.device ?? 1,
    item: opts.item ?? 1,
    dpi: opts.dpi ?? 300,
    depth: opts.depth ?? 24,
    dialog: opts.dialog ? 1 : 0,
  });
  if (opts.region) {
    q.set('x', opts.region.x.toFixed(5));
    q.set('y', opts.region.y.toFixed(5));
    q.set('w', opts.region.w.toFixed(5));
    q.set('h', opts.region.h.toFixed(5));
  }
  const { files } = await getJSON(`/api/scan?${q}`, { method: 'POST' });
  // one scan can return several frames (e.g. ScanGear film strip)
  const blobs = [];
  for (const f of files || []) {
    const r = await fetch(`${BASE}/api/file?id=${encodeURIComponent(f.id)}`);
    if (!r.ok) throw new Error('Could not fetch the scanned image.');
    blobs.push(await r.blob());
  }
  if (!blobs.length) throw new Error('The scanner returned no image.');
  return blobs;
}
