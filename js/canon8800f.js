// FilmLab direct USB driver for the Canon CanoScan 8800F (WebUSB, runs in the browser).
//
// The USB protocol implemented here follows the open-source SANE "pixma" backend
// (backend/pixma/pixma_mp800.c and pixma_common.c, https://gitlab.com/sane-project/backends),
// which is licensed GPL-2.0-or-later. This file is therefore also GPL-2.0-or-later.
// Copyright of the protocol research: the SANE pixma authors. JS implementation: FilmLab.
//
// Needs the scanner to use the WinUSB driver on Windows (see the Scan dialog for help).

const VID = 0x04a9, PID = 0x1901;
const ST_OK = 0x0606, ST_FAILED = 0x1515, ST_BUSY = 0x1414;
const CMD = {
  startSession: 0xdb20, gamma: 0xee20, status: 0xf320, abortSession: 0xef20, readImage: 0xd420,
  errorInfo: 0xff20, startCalibrate: 0xd520, endCalibrate: 0xd720, scanParam: 0xd820,
  scanStart: 0xd920, status3: 0xda20, getTpuInfo: 0xf520,
};
// Scan area in 1/75 inch units (from the SANE device table)
export const AREA = { flatbed: { w: 638, h: 877 }, film: { w: 638, h: 740 } };
export const DPIS = { flatbed: [75, 150, 300, 600, 1200, 2400, 4800], film: [300, 600, 1200, 2400, 4800] };
const BLOCK = 512 * 1024;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class ScanError extends Error {}

export function webUsbSupported() {
  return typeof navigator !== 'undefined' && !!navigator.usb;
}

export async function pairedScanner() {
  if (!webUsbSupported()) return null;
  const list = await navigator.usb.getDevices();
  const d = list.find((x) => x.vendorId === VID && x.productId === PID);
  return d ? new CanoScan8800F(d) : null;
}

export async function requestScanner() {
  const d = await navigator.usb.requestDevice({ filters: [{ vendorId: VID, productId: PID }] });
  return new CanoScan8800F(d);
}

export class CanoScan8800F {
  constructor(device) {
    this.dev = device;
    this.lastSource = null;
    this.onProgress = null;
    this.cancelled = false;
  }
  get name() { return 'Canon CanoScan 8800F'; }

  async open() {
    const d = this.dev;
    if (!d.opened) await d.open();
    if (!d.configuration) await d.selectConfiguration(1);
    const iface = d.configuration.interfaces[0];
    try { await d.claimInterface(iface.interfaceNumber); }
    catch (e) {
      throw new ScanError('The scanner is busy: another FilmLab tab or window (or another program) is using it. Close the other FilmLab tabs and try again. (First time on Windows? Switch the scanner to the FilmLab USB driver: Scan → “Set up direct USB”.)');
    }
    this.ifaceNo = iface.interfaceNumber;
    const eps = iface.alternate.endpoints;
    this.epOut = eps.find((e) => e.direction === 'out' && e.type === 'bulk').endpointNumber;
    this.epIn = eps.find((e) => e.direction === 'in' && e.type === 'bulk').endpointNumber;
    this.pkt = eps.find((e) => e.direction === 'in' && e.type === 'bulk').packetSize || 512;
    // "Canoscan 8800F ignores commands if not initialized"
    try { await this.exec(CMD.abortSession); } catch {}
  }

  async close() {
    try { if (this.dev.opened) { await this.dev.releaseInterface(this.ifaceNo); await this.dev.close(); } } catch {}
  }

  // ---------------- low level ----------------
  async write(buf) {
    const r = await this.dev.transferOut(this.epOut, buf);
    if (r.status !== 'ok' || r.bytesWritten !== buf.length) throw new ScanError('USB write failed');
  }
  async read(len, timeoutMs = 20000) {
    const want = Math.max(this.pkt, Math.ceil(len / this.pkt) * this.pkt);
    let timer;
    const t = new Promise((_, rej) => { timer = setTimeout(() => rej(new ScanError('The scanner stopped responding.')), timeoutMs); });
    try {
      const r = await Promise.race([this.dev.transferIn(this.epIn, want), t]);
      if (r.status === 'stall') { await this.dev.clearHalt('in', this.epIn); throw new ScanError('USB stall'); }
      return new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength);
    } catch (e) {
      if (e instanceof ScanError && /stopped responding/.test(e.message)) { try { await this.dev.reset(); } catch {} }
      throw e;
    } finally { clearTimeout(timer); }
  }

  // Build a command: 16-byte header (+ data out with checksum), expect 8-byte header (+ data in).
  async exec(cmd, dataOut = null, dataInLen = 0, tpuFlag = null) {
    const outLen = dataOut ? dataOut.length : 0;
    const buf = new Uint8Array(16 + outLen);
    buf[0] = cmd >> 8; buf[1] = cmd & 0xff;
    if (tpuFlag !== null) buf[3] = tpuFlag;
    const plen = outLen + dataInLen;
    buf[14] = (plen >> 8) & 0xff; buf[15] = plen & 0xff;
    if (dataOut) {
      buf.set(dataOut, 16);
      let sum = 0;
      for (let i = 16; i < buf.length - 1; i++) sum += buf[i];
      buf[buf.length - 1] = (-sum) & 0xff;
    }
    await this.write(buf);
    const r = await this.read(8 + dataInLen);
    if (r.length < 8) throw new ScanError('Short reply from scanner');
    const st = (r[0] << 8) | r[1];
    if (st === ST_BUSY) { const e = new ScanError('busy'); e.busy = true; throw e; }
    if (st === ST_FAILED) { const e = new ScanError('The scanner cancelled the command (lid open, lamp or film-holder problem?).'); e.failed = true; throw e; }
    if (st !== ST_OK) throw new ScanError('Unexpected scanner status 0x' + st.toString(16));
    if (dataInLen) {
      if (r.length !== 8 + dataInLen) throw new ScanError('Reply length mismatch');
      let sum = 0;
      for (let i = 8; i < r.length; i++) sum += r[i];
      if (sum & 0xff) throw new ScanError('Reply checksum error');
      return r.slice(8);
    }
    return null;
  }

  // ---------------- scan ----------------
  // opts: { source: 'film'|'flatbed', dpi, depth: 8|16, x, y, w, h (pixels at dpi) }
  async scan(opts) {
    this.cancelled = false;
    const tpu = opts.source === 'film';
    const dpi = opts.dpi;
    const depth = tpu ? 16 : opts.depth === 16 ? 16 : 8;
    const c = depth === 16 ? 6 : 3; // bytes per pixel delivered
    const area = AREA[tpu ? 'film' : 'flatbed'];
    let { x = 0, y = 0, w, h } = opts;
    const maxW = Math.floor((area.w * dpi) / 75), maxH = Math.floor((area.h * dpi) / 75);
    w = Math.max(8, Math.min(w ?? maxW, maxW - x));
    h = Math.max(8, Math.min(h ?? maxH, maxH - y));
    if (tpu && y > 0) y += Math.round((140 * dpi) / 300); // TPU vertical offset (see SANE)
    const xs = x % 32;
    const wx = Math.ceil((w + xs) / 32) * 32;
    const lineSize = wx * c;
    const colorShift = dpi > 75 ? Math.floor(dpi / 50) : 0;
    const stripePx = dpi === 4800 ? (tpu ? 2 : 1) : 0;
    const shifting = 2 * colorShift + (dpi === 4800 ? (tpu ? 6 : 3) : 0);
    const hSend = Math.min(h + shifting, Math.floor((area.h * dpi) / 75));
    this.progress('Starting the scanner…', 0);

    // 1. session
    for (let tries = 0; ; tries++) {
      try { await this.exec(CMD.startSession, null, 0, tpu ? 1 : 0); break; }
      catch (e) {
        if (!e.busy || tries >= 10) {
          if (e.busy) { try { await this.exec(CMD.abortSession); } catch {} await sleep(500); await this.exec(CMD.startSession, null, 0, tpu ? 1 : 0); break; }
          throw e;
        }
        this.progress('Scanner is busy, waiting…', 0);
        await sleep(1000);
      }
    }
    try {
      // 2. lamp / CCD calibration
      this.progress(tpu ? 'Warming up the film light…' : 'Warming up the lamp…', 0);
      await this.exec(CMD.status, null, 16);
      await this.exec(CMD.status, null, 16);
      { const b = new Uint8Array(16); b[0] = CMD.startCalibrate >> 8; b[1] = CMD.startCalibrate & 0xff; b[3] = 1; await this.write(b); await this.checkReply(); }
      await this.exec(CMD.status, null, 16);
      for (let t = 20; t > 0; t--) {
        const s = await this.exec(CMD.endCalibrate, null, 8);
        if (s[0] === 3 || !tpu) break;
        await sleep(1000);
        if (this.cancelled) throw new ScanError('Scan cancelled.');
      }
      // 3. gamma (flatbed only; film is read raw/linear)
      if (!tpu) {
        const g = new Uint8Array(2048 + 8);
        g[0] = 0x10; g[2] = 0x08; g[3] = 0x04;
        for (let i = 0; i < 1024; i++) {
          const v = Math.round(65535 * Math.pow(i / 1023, 1 / 2.2));
          g[4 + i * 2] = v & 0xff; g[5 + i * 2] = v >> 8;
        }
        for (let k = 0; k < 3; k++) await this.exec(CMD.gamma, g);
      }
      // 4. scan parameters
      const p = new Uint8Array(0x38);
      p[0x00] = tpu ? 0x04 : 0x01;
      p[0x01] = tpu ? 0x02 : 0x01;
      p[0x02] = 0x01;
      // Always ask for calibration: with 0x00 (skip) the 8800F sends the 2nd+ scan of a session in a
      // different CCD layout, which came out as vertical stripes and a diagonal shear (tested at 2400 dpi).
      p[0x05] = 0x01;
      be16(p, 0x08, dpi | 0x8000); be16(p, 0x0a, dpi | 0x8000);
      be32(p, 0x0c, x - xs); be32(p, 0x10, y); be32(p, 0x14, wx); be32(p, 0x18, hSend);
      p[0x1c] = 0x08;
      p[0x1d] = tpu ? 48 : depth * 3;
      p[0x1e] = tpu ? 0x01 : 0x00; // film: positive/raw (FilmLab does the conversion)
      p[0x1f] = 0x01; p[0x20] = 0xff; p[0x21] = 0x81; p[0x23] = 0x02; p[0x24] = 0x01;
      p[0x25] = tpu ? 0x00 : 0x01;
      p[0x30] = 0x01;
      await this.exec(CMD.scanParam, p);
      // 5. start
      await this.exec(CMD.scanStart, null, 0, tpu ? 1 : 0);
      this.lastSource = opts.source;
      // 6. wait until calibrated
      this.progress('Calibrating…', 0);
      for (let t = 0; ; t++) {
        const s = await this.exec(CMD.status3, null, 8);
        if (s[0] & 1) break;
        if (t > 90) throw new ScanError('The scanner did not get ready (calibration timeout).');
        if (this.cancelled) throw new ScanError('Scan cancelled.');
        await sleep(1000);
      }
      await sleep(1000);
      // 7. read image blocks
      const expected = hSend * lineSize;
      const chunks = [];
      let got = 0, last = 0;
      while ((last & 0x28) !== 0x28) {
        if (this.cancelled) throw new ScanError('Scan cancelled.');
        const cmd = new Uint8Array(16);
        cmd[0] = CMD.readImage >> 8; cmd[1] = CMD.readImage & 0xff;
        be32(cmd, 0x0c, (last & 0x20) === 0 ? BLOCK + 8 : 32 + 8);
        await this.write(cmd);
        const first = await this.read(512, 120000);
        if (first.length < 16) throw new ScanError('Bad image block');
        const st = (first[0] << 8) | first[1];
        if (st === ST_FAILED) throw new ScanError('The scanner stopped the scan.');
        if (st !== ST_OK && st !== ST_BUSY) throw new ScanError('Unexpected status while reading 0x' + st.toString(16));
        last = first[8] & 0x38;
        const blockLen = ((first[12] << 24) | (first[13] << 16) | (first[14] << 8) | first[15]) >>> 0;
        let data = first.slice(16);
        if (first.length === 512 && data.length < blockLen) {
          const rest = await this.read(blockLen - data.length + 16, 120000);
          const all = new Uint8Array(data.length + rest.length);
          all.set(data); all.set(rest, data.length);
          data = all;
        }
        if (data.length > blockLen) data = data.subarray(0, blockLen);
        if (blockLen === 0) await sleep(10);
        else { chunks.push(data); got += data.length; }
        this.progress('Scanning…', Math.min(0.99, got / expected));
      }
      // 8. assemble + undo the CCD colour-line offsets / pixel interleave
      this.progress('Processing…', 1);
      const raw = concat(chunks, got);
      const img = postProcess(raw, { c, depth, wx, w, xs, lineSize, colorShift, stripePx, dpi, h, tpu });
      return { ...img, dpi, source: opts.source };
    } finally {
      try { if (tpu) await this.exec(CMD.getTpuInfo, null, 0x34); } catch {}
      try { await this.exec(CMD.abortSession); } catch {}
    }
  }

  async checkReply() {
    const r = await this.read(8);
    const st = (r[0] << 8) | r[1];
    if (st !== ST_OK && st !== ST_BUSY) throw new ScanError('Calibration command failed 0x' + st.toString(16));
  }

  progress(text, frac) { if (this.onProgress) this.onProgress(text, frac); }
  cancel() { this.cancelled = true; }
}

function be16(b, o, v) { b[o] = (v >> 8) & 0xff; b[o + 1] = v & 0xff; }
function be32(b, o, v) { b[o] = (v >>> 24) & 0xff; b[o + 1] = (v >>> 16) & 0xff; b[o + 2] = (v >>> 8) & 0xff; b[o + 3] = v & 0xff; }
function concat(chunks, n) {
  const out = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

// Turns the raw CCD stream into RGB lines. The CCD's red, green and blue rows sit a few
// lines apart, so green/blue come from later lines; above 600 dpi pixels arrive interleaved.
function postProcess(raw, q) {
  const { c, depth, wx, w, xs, lineSize, colorShift, stripePx, dpi, tpu } = q;
  const lines = Math.floor(raw.length / lineSize);
  const reduce = 2 * colorShift + (dpi === 4800 ? (tpu ? 6 : 3) : 0);
  const outH = Math.max(0, Math.min(q.h, lines - reduce));
  const bps = c / 3; // bytes per sample
  const sG = colorShift * lineSize, sB = 2 * colorShift * lineSize;
  const st = stripePx * c;
  let n = Math.min(4, Math.floor(dpi / 600));
  const m = n > 0 ? Math.floor(wx / n) : 1;
  const line = new Uint8Array(lineSize), tmp = new Uint8Array(lineSize);
  const out = depth === 16 ? new Uint16Array(w * outH * 3) : new Uint8Array(w * outH * 3);
  for (let y = 0; y < outH; y++) {
    const base = y * lineSize;
    // colour plane shift (+ stripe shift on even pixels at 4800 dpi)
    for (let i = 0; i < wx; i++) {
      const sh = i % 2 === 0 ? st : 0;
      const p = base + i * c;
      for (let k = 0; k < bps; k++) {
        line[i * c + k] = raw[p + k + sh];
        line[i * c + bps + k] = raw[p + bps + k + sG + sh];
        line[i * c + 2 * bps + k] = raw[p + 2 * bps + k + sB + sh];
      }
    }
    let L = line;
    if (n > 1) { // reorder interleaved sub-images
      for (let i = 0; i < wx; i++) tmp.set(L.subarray(c * i, c * i + c), c * (n * (i % m) + Math.floor(i / m)));
      L.set(tmp);
    }
    if (dpi === 4800) {
      for (let i = 0; i < wx; i++) { const i8 = i % 8; tmp.set(L.subarray(c * i, c * i + c), c * (i + i8 - (i8 > 3 ? 7 : 0))); }
      L.set(tmp);
    }
    // crop to the requested width and store
    const o = y * w * 3;
    if (depth === 16) {
      for (let i = 0; i < w * 3; i++) { const q2 = (xs * 3 + i) * 2; out[o + i] = L[q2] | (L[q2 + 1] << 8); }
    } else {
      out.set(L.subarray(xs * 3, xs * 3 + w * 3), o);
    }
  }
  return { w, h: outH, depth, data: out };
}
