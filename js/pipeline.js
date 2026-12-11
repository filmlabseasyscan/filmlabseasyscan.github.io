// FilmLab processing engine.
// All image buffers are interleaved Uint16Array RGB (0..65535). Same code runs on the
// small preview (main thread) and on the full-resolution export (worker), so what you
// see is what you export.

import { LOOKS, STOCK_LOOK, LAB_MODELS } from './filmstocks.js';

export const MAXV = 65535;

// ---------- small helpers ----------
export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

let LOG_TABLE = null;
function logTable() {
  if (!LOG_TABLE) {
    LOG_TABLE = new Float32Array(MAXV + 1);
    LOG_TABLE[0] = Math.log10(0.5 / MAXV);
    for (let i = 1; i <= MAXV; i++) LOG_TABLE[i] = Math.log10(i / MAXV);
  }
  return LOG_TABLE;
}

// ---------- geometry ----------
export function orientDims(w, h, rot) {
  return rot % 180 ? [h, w] : [w, h];
}

// Oriented normalized (u,v) -> source normalized (x,y).
export function orientToSource(u, v, rot, flip) {
  let x, y;
  switch (rot) {
    case 90: x = v; y = 1 - u; break;
    case 180: x = 1 - u; y = 1 - v; break;
    case 270: x = 1 - v; y = u; break;
    default: x = u; y = v;
  }
  if (flip) x = 1 - x;
  return [x, y];
}

// Source normalized -> oriented normalized.
export function sourceToOrient(x, y, rot, flip) {
  if (flip) x = 1 - x;
  switch (rot) {
    case 90: return [1 - y, x];
    case 180: return [1 - x, 1 - y];
    case 270: return [y, 1 - x];
    default: return [x, y];
  }
}

export function cropPixels(W, H, crop) {
  const c = crop || { x: 0, y: 0, w: 1, h: 1 };
  const x0 = Math.max(0, Math.min(W - 1, Math.round(c.x * W)));
  const y0 = Math.max(0, Math.min(H - 1, Math.round(c.y * H)));
  const cw = Math.max(1, Math.min(W - x0, Math.round(c.w * W)));
  const ch = Math.max(1, Math.min(H - y0, Math.round(c.h * H)));
  return { x0, y0, cw, ch };
}

// Rotate/flip then crop. Works for any channel count / typed array type.
export function extract(src, w, h, ch, rot, flip, crop) {
  const [W, H] = orientDims(w, h, rot);
  const { x0, y0, cw, ch: chh } = cropPixels(W, H, crop);
  const out = new src.constructor(cw * chh * ch);
  let o = 0;
  for (let cy = 0; cy < chh; cy++) {
    const oy = y0 + cy;
    for (let cx = 0; cx < cw; cx++) {
      const ox = x0 + cx;
      let sx, sy;
      switch (rot) {
        case 90: sx = oy; sy = h - 1 - ox; break;
        case 180: sx = w - 1 - ox; sy = h - 1 - oy; break;
        case 270: sx = w - 1 - oy; sy = ox; break;
        default: sx = ox; sy = oy;
      }
      if (flip) sx = w - 1 - sx;
      const s = (sy * w + sx) * ch;
      for (let k = 0; k < ch; k++) out[o++] = src[s + k];
    }
  }
  return { data: out, w: cw, h: chh };
}

// ---------- resampling ----------
// Area-average downscale of interleaved RGB data (any typed array, value range `inMax`)
// into Uint16 RGB.
export function downscale(src, w, h, spp, inMax, maxSide) {
  const s = Math.max(1, Math.max(w, h) / maxSide);
  const tw = Math.max(1, Math.round(w / s));
  const th = Math.max(1, Math.round(h / s));
  const out = new Uint16Array(tw * th * 3);
  const scale = MAXV / inMax;
  const acc = new Float64Array(tw * 3);
  const cnt = new Float64Array(tw);
  const xmap = new Int32Array(w);
  for (let x = 0; x < w; x++) xmap[x] = Math.min(tw - 1, Math.floor((x * tw) / w));
  let ty = 0;
  let rowsIn = 0;
  for (let y = 0; y < h; y++) {
    const ny = Math.min(th - 1, Math.floor((y * th) / h));
    if (ny !== ty) {
      flush(ty);
      ty = ny;
    }
    rowsIn++;
    let p = y * w * spp;
    for (let x = 0; x < w; x++, p += spp) {
      const t = xmap[x];
      const a = t * 3;
      if (spp >= 3) {
        acc[a] += src[p]; acc[a + 1] += src[p + 1]; acc[a + 2] += src[p + 2];
      } else {
        const g = src[p];
        acc[a] += g; acc[a + 1] += g; acc[a + 2] += g;
      }
      cnt[t]++;
    }
  }
  flush(ty);
  function flush(row) {
    const o = row * tw * 3;
    for (let t = 0; t < tw; t++) {
      const n = cnt[t] || 1;
      out[o + t * 3] = Math.round((acc[t * 3] / n) * scale);
      out[o + t * 3 + 1] = Math.round((acc[t * 3 + 1] / n) * scale);
      out[o + t * 3 + 2] = Math.round((acc[t * 3 + 2] / n) * scale);
    }
    acc.fill(0);
    cnt.fill(0);
    rowsIn = 0;
  }
  return { data: out, w: tw, h: th };
}

// Convert any decoded image to full-size Uint16 RGB.
export function toRGB16(img) {
  const { w, h, spp, data, max } = img;
  if (spp === 3 && data instanceof Uint16Array && max === MAXV) return data;
  const n = w * h;
  const out = new Uint16Array(n * 3);
  const scale = MAXV / max;
  for (let i = 0, p = 0, o = 0; i < n; i++, p += spp, o += 3) {
    if (spp >= 3) {
      out[o] = data[p] * scale; out[o + 1] = data[p + 1] * scale; out[o + 2] = data[p + 2] * scale;
    } else {
      const g = data[p] * scale;
      out[o] = g; out[o + 1] = g; out[o + 2] = g;
    }
  }
  return out;
}

// ---------- morphology (van Herk / Gil-Werman, O(n) per pixel) ----------
function minmax1D(line, out, n, r, isMax, gbuf, hbuf) {
  if (r <= 0) { out.set(line.subarray(0, n)); return; }
  const k = 2 * r + 1;
  const N = n + 2 * r;
  const op = isMax ? (a, b) => (a > b ? a : b) : (a, b) => (a < b ? a : b);
  const P = (i) => line[i < r ? 0 : i - r >= n ? n - 1 : i - r];
  for (let i = 0; i < N; i++) {
    const v = P(i);
    gbuf[i] = i % k === 0 ? v : op(gbuf[i - 1], v);
  }
  for (let i = N - 1; i >= 0; i--) {
    const v = P(i);
    hbuf[i] = i % k === k - 1 || i === N - 1 ? v : op(hbuf[i + 1], v);
  }
  for (let i = 0; i < n; i++) out[i] = op(hbuf[i], gbuf[i + k - 1]);
}

export function morph2D(src, w, h, r, isMax) {
  const tmp = new src.constructor(w * h);
  const out = new src.constructor(w * h);
  const L = Math.max(w, h);
  const line = new src.constructor(L), res = new src.constructor(L);
  const g = new src.constructor(L + 2 * r + 2), hb = new src.constructor(L + 2 * r + 2);
  for (let y = 0; y < h; y++) {
    const row = src.subarray(y * w, y * w + w);
    minmax1D(row, res, w, r, isMax, g, hb);
    tmp.set(res.subarray(0, w), y * w);
  }
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) line[y] = tmp[y * w + x];
    minmax1D(line, res, h, r, isMax, g, hb);
    for (let y = 0; y < h; y++) out[y * w + x] = res[y];
  }
  return out;
}

// ---------- dust & scratch detection ----------
// Returns Uint8Array mask (1 = defect) in source pixel space.
// sensitivity 0..100, size = max defect radius in pixels at this resolution.
export function detectDefects(rgb, w, h, sensitivity, size, mode) {
  const n = w * h;
  const L = new Uint16Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 3) L[i] = (rgb[p] + rgb[p + 1] + rgb[p + 2]) / 3;
  const r = Math.max(1, Math.round(size));
  // Relative test: dust blocks a big *fraction* of the light, regardless of how dense
  // the negative is. rel = fraction of light that must be missing to count as a defect.
  const rel = 0.75 * Math.pow(1 - sensitivity / 100, 1.2) + 0.08;
  const minAbs = 0.004 * MAXV;
  const mask = new Uint8Array(n);
  // Local texture / grain level: mean absolute high-pass in a neighbourhood. A defect must
  // stand out far above the local grain, so film grain and fine detail are left alone.
  const Lf = new Float32Array(n);
  for (let i = 0; i < n; i++) Lf[i] = L[i];
  const hp = new Float32Array(n);
  const b1 = boxBlur(Lf, w, h, 1);
  for (let i = 0; i < n; i++) hp[i] = Math.abs(Lf[i] - b1[i]);
  // "busy area" measure over a wide window (uncapped): trees, signs and buildings are full of
  // fine detail, while isolated dust barely moves a wide average
  const RB = Math.max(10, r * 5);
  const busy = boxBlur(boxBlur(hp, w, h, RB), w, h, RB);
  const kBusy = 4 + (1 - sensitivity / 100) * 8;
  const plainMax = 2.2 + (sensitivity / 100) * 1.6; // x the image's typical grain level
  // cap outliers (the defects themselves) so they can't inflate the local grain estimate
  let medHp = 1;
  {
    const smp = [];
    for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 20000))) smp.push(hp[i]);
    smp.sort((a, b) => a - b);
    medHp = smp[smp.length >> 1] || 1;
    const cap = medHp * 6;
    for (let i = 0; i < n; i++) if (hp[i] > cap) hp[i] = cap;
  }
  const sig =boxBlur(boxBlur(hp, w, h, Math.max(4, r * 2)), w, h, Math.max(4, r * 2));
  const kSig = 2.5 + (1 - sensitivity / 100) * 6;
  // Dust on film blocks light -> dark specks in the scan. Closing removes them.
  const closing = mode === 'bright' ? null : morph2D(morph2D(L, w, h, r, true), w, h, r, false);
  if (closing) for (let i = 0; i < n; i++) {
    const c = closing[i], d = c - L[i];
    if (d > minAbs && L[i] < c * (1 - rel) && d > kSig * sig[i] * 1.6 && d > kBusy * busy[i] && busy[i] < plainMax * medHp && onFlatGround(L, w, h, i, Math.round(r * 1.8) + 2, d, 'dark')) mask[i] = 1;
  }
  if (mode === 'both' || mode === 'bright') {
    // Scratches through the emulsion / base let extra light through -> bright lines.
    const opening = morph2D(morph2D(L, w, h, r, false), w, h, r, true);
    // white specks: measured against the headroom to pure white, so they're found on bright
    // skies as well as dark ground
    const relB = 0.12 + 0.5 * Math.pow(1 - sensitivity / 100, 1.2);
    for (let i = 0; i < n; i++) {
      const o = opening[i], d = L[i] - o;
      // brighter than its surroundings by a share of the headroom to white — or, on dark
      // backgrounds (dusk skies, night), by a share of the background itself
      const thrB = Math.min(relB * (MAXV - o), Math.max(MAXV * 0.035, relB * 0.6 * o));
      if (d > MAXV * 0.035 && d > thrB && d > kSig * sig[i] * 1.7 && d > kBusy * busy[i] && busy[i] < plainMax * medHp && onFlatGround(L, w, h, i, Math.round(r * 1.8) + 2, d)) mask[i] = 1;
    }
  }
  // Seed pixels only catch the core of a speck; grow into its soft edge.
  if (closing) growMask(mask, L, closing, w, h, rel * 0.5);
  if (mode === 'bright') growBright(mask, L, w, h);
  // ignore the outer border strip of the frame (film edges, holder shadows)
  const bm = Math.max(4, r * 2, Math.round(Math.min(w, h) * 0.006));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if (x < bm || y < bm || x >= w - bm || y >= h - bm) mask[y * w + x] = 0;
  mask._L = L; // used by the shape check (two-sides test)
  return mask; // widened by the caller after the shape check
}

// Region-grow defect cores into neighbouring pixels that are still noticeably darker than
// the background (2 passes).
function growMask(mask, L, bg, w, h, rel) {
  for (let pass = 0; pass < 2; pass++) {
    const add = [];
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (mask[i]) continue;
        if (!(mask[i - 1] || mask[i + 1] || mask[i - w] || mask[i + w])) continue;
        if (L[i] < bg[i] * (1 - rel)) add.push(i);
      }
    for (const i of add) mask[i] = 1;
  }
}

// Dust lies on a surface: the ring around it is fairly even. A bright/dark line along a border
// between two different areas (roof edge, lamp, rail) has uneven surroundings -> real detail.
export function onFlatGround(L, w, h, i, rad, d, kind = 'bright') {
  const x = i % w, y = (i / w) | 0;
  if (x < rad || y < rad || x >= w - rad || y >= h - rad) return true;
  // 16 directions at two distances, so thin attached structures (lamp arms, wires) are seen.
  // A scratch or hair runs straight through the mark, so it shows up in two OPPOSITE directions:
  // ignore that one line (best opposite pair + its neighbours) but nothing else — letters,
  // signs and edges sit on several sides and still count as real detail.
  const sign = kind === 'dark' ? -1 : 1;
  let mn = Infinity, mx = -Infinity;
  for (const rr of [rad, Math.max(2, Math.round(rad * 0.6))]) {
    const v = new Array(16);
    for (let a = 0; a < 16; a++) {
      const dx = Math.round(Math.cos((a * Math.PI) / 8) * rr), dy = Math.round(Math.sin((a * Math.PI) / 8) * rr);
      v[a] = L[i + dy * w + dx];
    }
    let best = -1, bestV = -Infinity;
    for (let a = 0; a < 8; a++) {
      const m = Math.min(sign * v[a], sign * v[a + 8]);
      if (m > bestV) { bestV = m; best = a; }
    }
    const skip = new Set([best, best + 8, (best + 1) % 16, (best + 9) % 16, (best + 15) % 16, (best + 7) % 16]);
    for (let a = 0; a < 16; a++) {
      if (skip.has(a)) continue;
      if (v[a] < mn) mn = v[a];
      if (v[a] > mx) mx = v[a];
    }
  }
  return mx - mn < d * 0.6;
}

// Grow white-speck cores into their bright halo (2 passes).
function growBright(mask, L, w, h) {
  // one pass, and only into pixels at least halfway between the background and the speck
  const add = [];
  for (let y = 3; y < h - 3; y++)
    for (let x = 3; x < w - 3; x++) {
      const i = y * w + x;
      if (mask[i]) continue;
      let mx = 0;
      for (const o of [-1, 1, -w, w]) if (mask[i + o] && L[i + o] > mx) mx = L[i + o];
      if (!mx) continue;
      const bg = Math.min(L[i - 3], L[i + 3], L[i - 3 * w], L[i + 3 * w]);
      if (L[i] > bg + (mx - bg) * 0.45) add.push(i);
    }
  for (const i of add) mask[i] = 1;
}

// ---------- patch-based healing (clone matching texture from nearby, then match colour) ----------
export function components(mask, w, h) {
  const n = w * h;
  const lab = new Int32Array(n);
  const comps = [];
  const stack = [];
  for (let i = 0; i < n; i++) {
    if (!mask[i] || lab[i]) continue;
    const id = comps.length + 1;
    const px = [];
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    lab[i] = id; stack.push(i);
    while (stack.length) {
      const j = stack.pop();
      px.push(j);
      const x = j % w, y = (j / w) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const k = yy * w + xx;
          if (mask[k] && !lab[k]) { lab[k] = id; stack.push(k); }
        }
    }
    comps.push({ id, px, x0, y0, x1, y1 });
  }
  return { lab, comps };
}

export function patchHeal(rgb, w, h, mask, minArea = 10) {
  const { lab, comps } = components(mask, w, h);
  const small = new Uint8Array(w * h);
  let anySmall = false;
  for (const c of comps) {
    const len = Math.max(c.x1 - c.x0, c.y1 - c.y0) + 1;
    const thin = c.px.length / len < 4; // hairline scratch / hair: fill across, don't clone
    if (c.px.length < minArea || thin) { for (const i of c.px) small[i] = 1; anySmall = true; continue; }
    healOne(rgb, w, h, mask, c);
  }
  if (anySmall) inpaint(rgb, w, h, small);
  return rgb;
}

function healOne(rgb, w, h, mask, c) {
  const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
  const ringW = Math.max(2, Math.round(Math.min(bw, bh) * 0.25) + 2);
  // ring of known pixels around the defect
  const ring = [];
  for (let y = Math.max(0, c.y0 - ringW); y <= Math.min(h - 1, c.y1 + ringW); y++)
    for (let x = Math.max(0, c.x0 - ringW); x <= Math.min(w - 1, c.x1 + ringW); x++) {
      const i = y * w + x;
      if (mask[i]) continue;
      // near the defect?
      let near = false;
      for (let dy = -ringW; dy <= ringW && !near; dy += Math.max(1, ringW >> 1))
        for (let dx = -ringW; dx <= ringW && !near; dx += Math.max(1, ringW >> 1)) {
          const xx = x + dx, yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < w && yy < h && mask[yy * w + xx]) near = true;
        }
      if (near) ring.push(i);
    }
  if (!ring.length) return;
  const rs = ring.length > 300 ? ring.filter((_, k) => k % Math.ceil(ring.length / 300) === 0) : ring;
  const R = Math.max(bw, bh) * 1.6 + 8;
  const step = Math.max(1, Math.round(R / 14));
  let best = null, bestCost = Infinity;
  for (let dy = -R; dy <= R; dy += step)
    for (let dx = -R; dx <= R; dx += step) {
      const ddx = Math.round(dx), ddy = Math.round(dy);
      if (Math.abs(ddx) < bw + ringW && Math.abs(ddy) < bh + ringW) continue; // overlaps itself
      if (c.x0 - ringW + ddx < 0 || c.y0 - ringW + ddy < 0 || c.x1 + ringW + ddx >= w || c.y1 + ringW + ddy >= h) continue;
      let cost = 0;
      const off = ddy * w + ddx;
      for (const i of rs) {
        const j = i + off;
        if (mask[j]) { cost += 1e9; break; }
        const p = i * 3, q = j * 3;
        const a = rgb[p] - rgb[q], b = rgb[p + 1] - rgb[q + 1], d = rgb[p + 2] - rgb[q + 2];
        cost += a * a + b * b + d * d;
        if (cost > bestCost) break;
      }
      // source pixels must be clean too
      if (cost < bestCost) {
        let clean = true;
        for (let k = 0; k < c.px.length; k += 3) if (mask[c.px[k] + off]) { clean = false; break; }
        if (clean) { bestCost = cost; best = off; }
      }
    }
  if (best === null) return; // fallback: leave for diffusion
  // colour match: shift by the difference of ring means
  const mA = [0, 0, 0], mB = [0, 0, 0];
  for (const i of rs) { const p = i * 3, q = (i + best) * 3; for (let k = 0; k < 3; k++) { mA[k] += rgb[p + k]; mB[k] += rgb[q + k]; } }
  const delta = mA.map((v, k) => (v - mB[k]) / rs.length);
  for (const i of c.px) {
    const p = i * 3, q = (i + best) * 3;
    for (let k = 0; k < 3; k++) rgb[p + k] = Math.max(0, Math.min(MAXV, rgb[q + k] + delta[k]));
  }
  // feather the seam: blend the first ring of healed pixels with their outside neighbours
  for (const i of c.px) {
    const x = i % w, y = (i / w) | 0;
    if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
    let edge = 0, acc = [0, 0, 0];
    for (const o of [-1, 1, -w, w]) {
      const j = i + o;
      if (!mask[j]) { edge++; const q = j * 3; acc[0] += rgb[q]; acc[1] += rgb[q + 1]; acc[2] += rgb[q + 2]; }
    }
    if (!edge) continue;
    const p = i * 3;
    for (let k = 0; k < 3; k++) rgb[p + k] = rgb[p + k] * 0.6 + (acc[k] / edge) * 0.4;
  }
}

export function dilateMask(mask, w, h, r) {
  if (r <= 0) return mask;
  return morph2D(mask, w, h, r, true);
}

// Rasterize manual heal strokes (normalized source coords) into a mask.
export function paintStrokes(mask, w, h, strokes) {
  for (const s of strokes || []) {
    const cx = s.x * w, cy = s.y * h, rr = Math.max(1, s.r * w);
    const x0 = Math.max(0, Math.floor(cx - rr)), x1 = Math.min(w - 1, Math.ceil(cx + rr));
    const y0 = Math.max(0, Math.floor(cy - rr)), y1 = Math.min(h - 1, Math.ceil(cy + rr));
    const r2 = rr * rr;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx, dy = y - cy;
        if (dx * dx + dy * dy <= r2) mask[y * w + x] = 1;
      }
  }
  return mask;
}

// Fill masked pixels from the outside in (onion-peel diffusion), then add matching grain
// so repairs don't look smeared.
export function inpaint(rgb, w, h, mask) {
  const n = w * h;
  let todo = [];
  for (let i = 0; i < n; i++) if (mask[i]) todo.push(i);
  if (!todo.length) return rgb;
  const known = new Uint8Array(n);
  for (let i = 0; i < n; i++) known[i] = mask[i] ? 0 : 1;

  // Estimate film grain as a *relative* deviation (luma vs its 3x3 mean), using the median so
  // picture edges don't inflate it.
  const devs = [];
  const step = Math.max(1, Math.floor(n / 60000));
  for (let i = w + 1; i < n - w - 1; i += step) {
    if (!known[i]) continue;
    const p = i * 3;
    const l = rgb[p] + rgb[p + 1] + rgb[p + 2];
    if (l < 30) continue;
    let m = 0;
    for (const o of [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1]) {
      const q = (i + o) * 3;
      m += rgb[q] + rgb[q + 1] + rgb[q + 2];
    }
    devs.push(Math.abs(l - m / 8) / l);
  }
  devs.sort((a, b) => a - b);
  const grainRel = devs.length ? devs[devs.length >> 1] * 1.4826 * 0.7 : 0;

  const nb = [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1];
  const wt = [1, 1, 1, 1, 0.7, 0.7, 0.7, 0.7];
  let seed = 1234567;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) - 0.5;
  let guard = 0;
  while (todo.length && guard++ < 4000) {
    const fill = [];
    const rest = [];
    for (const i of todo) {
      const x = i % w;
      let sr = 0, sg = 0, sb = 0, sw = 0;
      for (let k = 0; k < 8; k++) {
        const j = i + nb[k];
        if (j < 0 || j >= n) continue;
        const jx = j % w;
        if (Math.abs(jx - x) > 1) continue;
        if (!known[j]) continue;
        const q = j * 3;
        sr += rgb[q] * wt[k]; sg += rgb[q + 1] * wt[k]; sb += rgb[q + 2] * wt[k]; sw += wt[k];
      }
      if (sw >= 1.4) fill.push(i, sr / sw, sg / sw, sb / sw);
      else rest.push(i);
    }
    if (!fill.length) {
      // isolated pocket with too few neighbours: relax requirement
      for (const i of rest) {
        const x = i % w;
        let sr = 0, sg = 0, sb = 0, sw = 0;
        for (let k = 0; k < 8; k++) {
          const j = i + nb[k];
          if (j < 0 || j >= n || Math.abs((j % w) - x) > 1 || !known[j]) continue;
          const q = j * 3;
          sr += rgb[q]; sg += rgb[q + 1]; sb += rgb[q + 2]; sw++;
        }
        if (sw) fill.push(i, sr / sw, sg / sw, sb / sw);
      }
      if (!fill.length) break;
      const done = new Set();
      for (let f = 0; f < fill.length; f += 4) done.add(fill[f]);
      todo = rest.filter((i) => !done.has(i));
    } else todo = rest;
    for (let f = 0; f < fill.length; f += 4) {
      const i = fill[f], p = i * 3;
      const g = 1 + (rnd() + rnd() + rnd()) * grainRel * 2; // ~gaussian, relative to brightness
      rgb[p] = Math.max(0, Math.min(MAXV, fill[f + 1] * g));
      rgb[p + 1] = Math.max(0, Math.min(MAXV, fill[f + 2] * g));
      rgb[p + 2] = Math.max(0, Math.min(MAXV, fill[f + 3] * g));
      known[i] = 1;
    }
  }
  return rgb;
}

// Full heal stage: returns { rgb (copy), mask }.
export function heal(rgb, w, h, settings, scale = 1) {
  const d = settings.dust || {};
  const strokes = settings.strokes || [];
  if (!d.enabled && !strokes.length) return { rgb, mask: null };
  const healS = strokes.filter((s) => !s.k || s.k === 'heal');
  const lineS = strokes.filter((s) => s.k === 'line');
  const cloneS = strokes.filter((s) => s.k === 'clone');
  const out = new Uint16Array(rgb);
  // 1. clone stamp: exact copy from the spot you picked, soft edge — nothing invented
  if (cloneS.length) applyClone(out, rgb, w, h, cloneS);
  // 2. automatic dust: only dust-shaped defects (small specks, thin hairs/scratches) — anything
  //    larger and solid is a real object and is left alone. Filled smoothly with matching grain.
  const sz = Math.max(1, (d.size ?? 4) * scale);
  // careful finder: plain areas only, noise-relative, never inside vehicles/signs/buildings
  const sens = d.sensitivity ?? 50;
  let mask = d.enabled
    ? safeDetect(rgb, w, h, d.mode || 'dark', settings._detK || Math.max(1, Math.max(w, h) / 1800), sens < 45 ? 'gentle' : sens < 80 ? 'standard' : 'strong', undefined, settings._detGlob || null)
    : new Uint8Array(w * h);
  if (d.enabled) inpaint(out, w, h, mask);
  //    water spots / soft blotches: remove only their extra brightness, keep the grain under them
  if (d.enabled && d.spots) {
    const sm = fixWaterSpots(out, w, h, Math.max(6, Math.round(sz * 4)), d.mode === 'dark' ? 'dark' : 'bright');
    for (let i = 0; i < sm.length; i++) if (sm[i]) mask[i] = 1;
  }
  //    heal brush: you chose the spot, so texture-match it from nearby
  if (healS.length) {
    const hm = paintStrokes(new Uint8Array(w * h), w, h, healS);
    patchHeal(out, w, h, hm, 1);
    for (let i = 0; i < hm.length; i++) if (hm[i]) mask[i] = 1;
  }
  // 3. scratch lines: filled across from both sides (like dust-and-scratches), with grain
  if (lineS.length) {
    const lm = paintStrokes(new Uint8Array(w * h), w, h, lineS);
    inpaint(out, w, h, lm);
    for (let i = 0; i < lm.length; i++) if (lm[i]) mask[i] = 1;
  }
  if (cloneS.length) paintStrokes(mask, w, h, cloneS);
  return { rgb: out, mask };
}

// Water spots: soft, roundish blotches brighter (or darker) than the surface they sit on.
// Detected with a large opening, kept only if round-ish, on even ground and of moderate size,
// then corrected by scaling each pixel back to the background level (grain is preserved).
export function fixWaterSpots(rgb, w, h, r, kind) {
  const n = w * h;
  const L = new Uint16Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 3) L[i] = (rgb[p] + rgb[p + 1] + rgb[p + 2]) / 3;
  // smooth first so grain doesn't count
  const Lf = new Float32Array(n);
  for (let i = 0; i < n; i++) Lf[i] = L[i];
  const Ls = boxBlur(boxBlur(Lf, w, h, 2), w, h, 2);
  let S = new Uint16Array(n);
  for (let i = 0; i < n; i++) S[i] = Ls[i];
  // fill small opposite-coloured details first (birds, wires, dust) so they can't fool the
  // background estimate
  const rs = Math.max(2, Math.round(r / 3));
  S = kind === 'bright'
    ? morph2D(morph2D(S, w, h, rs, true), w, h, rs, false)
    : morph2D(morph2D(S, w, h, rs, false), w, h, rs, true);
  const bg = kind === 'bright'
    ? morph2D(morph2D(S, w, h, r, false), w, h, r, true)
    : morph2D(morph2D(S, w, h, r, true), w, h, r, false);
  const bgS = boxBlur(Float32Array.from(bg), w, h, Math.max(2, r >> 1));
  // busy-area measure: water spots sit on plain surfaces (sky, road), not among trees and signs
  const hp = new Float32Array(n);
  const lb = boxBlur(Lf, w, h, 1);
  for (let i = 0; i < n; i++) hp[i] = Math.abs(Lf[i] - lb[i]);
  const busy = boxBlur(boxBlur(hp, w, h, r * 2), w, h, r * 2);
  // plain-area level: typical grain of this image (median), spots must sit on calm ground
  const smpH = []; for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 20000))) smpH.push(hp[i]);
  smpH.sort((a, b) => a - b);
  const plain = (smpH[smpH.length >> 1] || 1) * 2.6;
  const m = new Uint8Array(n);
  const dmap = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const b = bgS[i], s = S[i];
    const d = kind === 'bright' ? s - b : b - s;
    dmap[i] = d / Math.max(1, b);
    if (d > b * 0.05 + MAXV * 0.008 && busy[i] < plain && onFlatGround(S, w, h, i, r + 3, d * 1.6, kind)) m[i] = 1;
  }
  const { comps } = components(m, w, h);
  const keep = new Uint8Array(n);
  const maxA = (2 * r + 1) * (2 * r + 1) * 1.2, minA = Math.max(9, r * 1.5);
  for (const c of comps) {
    const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1, a = c.px.length;
    const round = a / (bw * bh) > 0.45 && Math.max(bw, bh) / Math.min(bw, bh) < 2.2;
    let peak = 0;
    for (const i of c.px) if (dmap[i] > peak) peak = dmap[i];
    if (a >= minA && a <= maxA && round && peak < 1.5) for (const i of c.px) keep[i] = 1;
  }
  const grown = dilateMask(keep, w, h, Math.max(2, r >> 2));
  // feathered correction: multiply towards the background level
  const wgt = boxBlur(Float32Array.from(grown), w, h, Math.max(2, r >> 2));
  for (let i = 0, p = 0; i < n; i++, p += 3) {
    const a = Math.min(1, wgt[i] * 1.5);
    if (a <= 0.01) continue;
    const ratio = bgS[i] / Math.max(1, S[i]);
    const k = 1 + (ratio - 1) * a;
    for (let c = 0; c < 3; c++) rgb[p + c] = Math.max(0, Math.min(MAXV, rgb[p + c] * k));
  }
  return grown;
}

function sameBothSides(L, w, h, c, horizontal, off) {
  let diff = 0, lift = 0, n = 0;
  for (let k = 0; k < c.px.length; k += 2) {
    const i = c.px[k], x = i % w, y = (i / w) | 0;
    const ax = horizontal ? x : x - off, ay = horizontal ? y - off : y;
    const bx = horizontal ? x : x + off, by = horizontal ? y + off : y;
    if (ax < 0 || ay < 0 || bx >= w || by >= h) continue;
    const a = L[ay * w + ax], b = L[by * w + bx];
    diff += Math.abs(a - b);
    lift += Math.abs(L[i] - (a + b) / 2);
    n++;
  }
  if (!n) return true;
  return diff / n < (lift / n) * 0.7;
}

// Keep only components that look like dust: small specks, or thin lines (hairs/scratches).
export function keepDustShaped(mask, w, h, r) {
  const { comps } = components(mask, w, h);
  const out = new Uint8Array(w * h);
  const maxBlob = Math.max(12, (2 * r + 1) * (2 * r + 1) * 0.9);
  const hairW = Math.max(3, r); // hairs & film scratches are hairline thin; posts/rails are wider
  const L = mask._L;
  for (const c of comps) {
    const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
    const len = Math.hypot(bw, bh), area = c.px.length;
    let thin = area / len <= hairW && len > 2 * r + 2;
    const speck = area <= maxBlob;
    // a hair/scratch has the same surface on both sides; the edge of a sign, window or roof has
    // bright on one side and dark on the other -> real detail
    if (thin && !speck && L && !sameBothSides(L, w, h, c, bw >= bh, r + 2)) thin = false;
    // short, perfectly straight horizontal/vertical lines are architecture or neon tubes;
    // hairs curl and film scratches are long (or diagonal)
    if (thin && Math.min(bw, bh) <= hairW + 2 && len < Math.max(w, h) * 0.15) thin = false;
    if (speck || thin) for (const i of c.px) out[i] = 1;
  }
  // now cover each mark's soft halo
  return dilateMask(out, w, h, Math.max(1, Math.round(r / 3)));
}

// ---- careful dust / hair finder
// Rules, in order of importance:
//  1. Never touch real detail. Only plain areas (sky, road, walls, skin) are searched; anything
//     inside or next to a busy, detailed area (vehicles, signs, buildings, trees) is left alone.
//  2. A mark must stand far above THIS image's own grain at that spot (noise-relative threshold),
//     so sharp, grainy scans don't turn grain into "dust".
//  3. It must look like dust: a compact speck or a thin hair/scratch with the same surface on
//     both sides — not a pole, wire, edge or letter.
// The whole photo's grain levels, measured exactly like safeDetect does (for piece-wise rendering).
export function grainStats(rgb, w, h, k) {
  const n = w * h;
  const L = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 3) L[i] = (rgb[p] + rgb[p + 1] + rgb[p + 2]) / 3;
  const step = Math.max(1, Math.floor(n / 40000));
  const Ls = boxBlur(L, w, h, 1);
  const a = [];
  for (let i = 0; i < n; i += step) a.push(Math.abs(L[i] - Ls[i]));
  const b2 = boxBlur(L, w, h, Math.max(2, Math.round(1.5 * k)));
  const b6 = boxBlur(b2, w, h, Math.max(4, Math.round(5 * k)));
  const e = [];
  for (let i = 0; i < n; i += step) e.push(Math.abs(b2[i] - b6[i]));
  a.sort((x, y) => x - y); e.sort((x, y) => x - y);
  return { med: Math.max(1, a[a.length >> 1] || 1), medE: Math.max(1, e[e.length >> 1] || 1) };
}

export function safeDetect(rgb, w, h, kind, k, strengthName = 'standard', progress = () => {}, glob = null) {
  const n = w * h;
  const cfg = { gentle: { kSig: 6, busyMax: 1.45 }, standard: { kSig: 4.8, busyMax: 1.7 }, strong: { kSig: 3.8, busyMax: 2.0 } }[strengthName] || { kSig: 4.8, busyMax: 1.7 };
  const L = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 3) L[i] = (rgb[p] + rgb[p + 1] + rgb[p + 2]) / 3;
  const Ls = boxBlur(L, w, h, 1); // 3x3: grain averages out, real dust (several px) stays
  // grain level: mean |L - Ls|, capped so the marks themselves don't count as texture
  const hp = new Float32Array(n);
  for (let i = 0; i < n; i++) hp[i] = Math.abs(L[i] - Ls[i]);
  const smp = [];
  for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 40000))) smp.push(hp[i]);
  smp.sort((a, b) => a - b);
  // glob: grain levels of the WHOLE photo when only a piece is processed (zoomed-in view), so a
  // close-up of a truck can't make the truck look like 'plain ground'
  const med = glob ? glob.med : Math.max(1, smp[smp.length >> 1] || 1);
  for (let i = 0; i < n; i++) if (hp[i] > med * 4) hp[i] = med * 4;
  const noise = boxBlur(hp, w, h, Math.max(5, Math.round(5 * k)));
  // busy = how detailed the neighbourhood is, relative to the image's plain grain. Wide window +
  // a max filter, so the margin around a truck/sign/building also counts as busy.
  const busyRaw = boxBlur(hp, w, h, Math.max(8, Math.round(8 * k)));
  const busy0 = morph2D(busyRaw, w, h, Math.max(3, Math.round(4 * k)), true);
  // object test: real edges (band-pass, ignores grain) averaged over a WIDE area. A dark truck
  // panel is smooth up close but sits among lettering, wheels and chrome — that whole area is
  // an object and stays untouched. Same for snowy mountains, buildings, trees.
  const b2 = boxBlur(L, w, h, Math.max(2, Math.round(1.5 * k)));
  const b6 = boxBlur(b2, w, h, Math.max(4, Math.round(5 * k)));
  const E = new Float32Array(n);
  for (let i = 0; i < n; i++) E[i] = Math.abs(b2[i] - b6[i]);
  const smpE = [];
  for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 40000))) smpE.push(E[i]);
  smpE.sort((a, b) => a - b);
  const medE = glob ? glob.medE : Math.max(1, smpE[smpE.length >> 1] || 1);
  if (safeDetect.wantStats) safeDetect.lastStats = { med, medE };
  for (let i = 0; i < n; i++) if (E[i] > medE * 8) E[i] = medE * 8;
  const obj = morph2D(boxBlur(E, w, h, Math.max(24, Math.round(30 * k))), w, h, Math.max(8, Math.round(10 * k)), true);
  const objLim = medE * 1.6 * cfg.busyMax;
  const busy = new Float32Array(n);
  const plainLim = med * 1.25 * cfg.busyMax;
  for (let i = 0; i < n; i++) busy[i] = obj[i] > objLim ? Infinity : busy0[i];
  // smoothed copy for the "is the ground around it even?" tests (raw grain would fail them all)
  const Lu = new Uint16Array(n);
  { const Lss = boxBlur(Ls, w, h, 1); for (let i = 0; i < n; i++) Lu[i] = Math.max(0, Math.min(MAXV, Lss[i])); }
  const out = new Uint8Array(n);
  const scales = [1.5, 3, 5.5].map((s) => Math.max(1, Math.round(s * k)));
  const kinds = kind === 'both' ? ['bright', 'dark'] : [kind];
  let step = 0;
  for (const kd of kinds) for (const r of scales) {
    progress(`Finding dust & hairs (pass ${++step} of ${kinds.length * scales.length})…`, step / (kinds.length * scales.length));
    const bg = kd === 'bright' ? morph2D(morph2D(Ls, w, h, r, false), w, h, r, true) : morph2D(morph2D(Ls, w, h, r, true), w, h, r, false);
    const seed = new Uint8Array(n), weak = new Uint8Array(n);
    const dArr = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (busy[i] > plainLim) continue;
      const d = kd === 'bright' ? Ls[i] - bg[i] : bg[i] - Ls[i];
      if (d <= 0) continue;
      dArr[i] = d;
      // dust blocks most of the light: on a converted photo it is clearly whiter than the ground
      // (share of the headroom to white); on a raw negative / slide clearly darker (share of the
      // ground). Grain in dark shadows and vignetted corners never gets there.
      const rel = kd === 'bright' ? 0.1 * (MAXV - bg[i]) + 0.02 * bg[i] : 0.15 * bg[i];
      const thr = Math.max(MAXV * 0.012, cfg.kSig * noise[i], rel);
      if (d > thr * 0.5) weak[i] = 1;
      if (d > thr && ((obj[i] < objLim * 0.6 && busy0[i] < plainLim * 0.8) || onFlatGround(Lu, w, h, i, Math.round(r * 1.8) + 2, d, kd))) seed[i] = 1; // open sky: hairs may curl through the ring
    }
    // drop lone grain pixels: a real mark has a solid core of several strong pixels
    {
      const { comps } = components(seed, w, h);
      const minCore = Math.max(2, Math.round(k * k));
      for (const c of comps) if (c.px.length < minCore) for (const i of c.px) seed[i] = 0;
    }
    // grow each strong core along the mark itself (a whole hair, not just its brightest bits), but
    // only through connected "weak" pixels and only a limited distance, so it never runs off into grain
    const m = new Uint8Array(n);
    const dist = new Uint16Array(n);
    const Dmax = Math.max(4, Math.round(r * 3));
    const queue = [];
    for (let i = 0; i < n; i++) if (seed[i]) { m[i] = 1; queue.push(i); }
    for (let qi = 0; qi < queue.length; qi++) {
      const i = queue[qi], x = i % w, y = (i / w) | 0, dd = dist[i] + 1;
      if (dd > Dmax) continue;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx;
        if (m[j] || !weak[j]) continue;
        m[j] = 1; dist[j] = seed[j] ? 0 : dd; queue.push(j);
      }
    }
    m._L = Lu;
    const kept = keepDustShaped(m, w, h, r);
    for (let i = 0; i < n; i++) if (kept[i]) out[i] = 1;
  }
  // thin hairs: a hair can be as faint as the grain itself (it lets light through), but it is a
  // long connected line. Averaging along every direction makes a hair add up while grain cancels.
  const hairK = { gentle: 6, standard: 5, strong: 4.3 }[strengthName] || 5;
  for (const kd of kinds) {
    progress('Finding thin hairs…', 1);
    const plain = (i) => obj[i] < objLim * 0.6 && busy0[i] < plainLim * 0.8;
    const hm = findHairs(Ls, w, h, kd, k, hairK, plain);
    for (let i = 0; i < n; i++) if (hm[i]) out[i] = 1;
  }
  if (safeDetect.debug) safeDetect.dbg = { noise, busy0, obj, med, medE, Ls, plainLim, objLim };
  // cover each mark's soft glow too (so no faint ring is left), but never spill onto an object
  const grown = dilateMask(out, w, h, Math.max(1, Math.round(k * 0.8)));
  // frame border strip (film edge, holder shadow) is never touched
  const bm = Math.max(6, Math.round(Math.min(w, h) * 0.006));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (x < bm || y < bm || x >= w - bm || y >= h - bm || busy[i] === Infinity) grown[i] = 0;
  }
  return grown;
}

// Long thin marks (hairs, fibres) in plain areas. Works on a half-size copy for speed.
function findHairs(Ls, w, h, kd, k, hairK, plain) {
  const n = w * h;
  const f = k >= 1.5 ? 2 : 1;
  const w2 = Math.floor(w / f), h2 = Math.floor(h / f), n2 = w2 * h2;
  let L2 = Ls;
  if (f > 1) {
    L2 = new Float32Array(n2);
    for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
      const i = y * f * w + x * f;
      L2[y * w2 + x] = (Ls[i] + Ls[i + 1] + Ls[i + w] + Ls[i + w + 1]) / 4;
    }
  }
  const r = Math.max(2, Math.round((2 * k) / f));
  const bg = kd === 'bright' ? morph2D(morph2D(L2, w2, h2, r, false), w2, h2, r, true) : morph2D(morph2D(L2, w2, h2, r, true), w2, h2, r, false);
  const d = new Float32Array(n2);
  for (let i = 0; i < n2; i++) { const v = kd === 'bright' ? L2[i] - bg[i] : bg[i] - L2[i]; d[i] = v > 0 ? v : 0; }
  // strongest average along a short line through each pixel, over 12 directions
  const T = Math.max(4, Math.round((6 * k) / f));
  const H = new Float32Array(n2);
  for (let a = 0; a < 12; a++) {
    const th = (Math.PI * a) / 12, cx = Math.cos(th), cy = Math.sin(th);
    const offs = new Int32Array(2 * T + 1);
    for (let t = -T; t <= T; t++) offs[t + T] = Math.round(t * cy) * w2 + Math.round(t * cx);
    const inv = 1 / offs.length, no = offs.length;
    for (let y = T; y < h2 - T; y++) for (let x = T; x < w2 - T; x++) {
      const i = y * w2 + x;
      let s = 0;
      for (let q = 0; q < no; q++) s += d[i + offs[q]];
      s *= inv;
      if (s > H[i]) H[i] = s;
    }
  }
  const full = (i) => Math.min(h - 1, ((i / w2) | 0) * f + (f >> 1)) * w + Math.min(w - 1, (i % w2) * f + (f >> 1));
  const ok = new Uint8Array(n2);
  for (let y = T; y < h2 - T; y++) for (let x = T; x < w2 - T; x++) { const i = y * w2 + x; if (plain(full(i))) ok[i] = 1; }
  // the level of plain grain (median over plain areas)
  const smp = [];
  const stp = Math.max(1, Math.floor(n2 / 40000));
  for (let i = 0; i < n2; i += stp) if (ok[i]) smp.push(H[i]);
  if (smp.length < 500) return new Uint8Array(n);
  smp.sort((a, b) => a - b);
  const thr = hairK * Math.max(1, smp[smp.length >> 1]);
  const seed = new Uint8Array(n2);
  for (let i = 0; i < n2; i++) if (ok[i] && H[i] > thr) seed[i] = 1;
  // keep long thin pieces only (round grain clumps are not hairs)
  const m = new Uint8Array(n2);
  const { comps } = components(seed, w2, h2);
  const minLen = Math.max(5, Math.round((5 * k) / f));
  const queue = [];
  for (const c of comps) {
    if (c.px.length < 3) continue;
    let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
    for (const i of c.px) { const x = i % w2, y = (i / w2) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const len = Math.max(x1 - x0, y1 - y0) + 1;
    if (len < minLen || (len * len) / c.px.length < 2) continue;
    for (const i of c.px) { m[i] = 1; queue.push(i); }
  }
  // follow each hair along its fainter parts (connected, still line-like, limited distance)
  const dist = new Uint16Array(n2);
  const Dmax = 3 * T, weak = thr * 0.5;
  for (let qi = 0; qi < queue.length; qi++) {
    const i = queue[qi], x = i % w2, y = (i / w2) | 0, dd = dist[i] + 1;
    if (dd > Dmax) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w2 || yy >= h2) continue;
      const j = yy * w2 + xx;
      if (m[j] || !ok[j] || H[j] <= weak) continue;
      m[j] = 1; dist[j] = dd; queue.push(j);
    }
  }
  // trim to the hair itself (pixels next to a hair also score on lines that cross it), then
  // a one-pixel margin so its soft edge is covered too
  const core = new Uint8Array(n2);
  for (let i = 0; i < n2; i++) if (m[i] && d[i] > H[i] * 0.6) core[i] = 1;
  const keep = dilateMask(core, w2, h2, 1);
  const out = new Uint8Array(n);
  for (let i = 0; i < n2; i++) if (keep[i] && m[i]) {
    const x = i % w2, y = (i / w2) | 0;
    for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) {
      const xx = x * f + dx, yy = y * f + dy;
      if (xx < w && yy < h) out[yy * w + xx] = 1;
    }
  }
  return out;
}

// Clone stamp: each stroke dab copies from (x+dx, y+dy) with a feathered edge.
function applyClone(out, src, w, h, strokes) {
  for (const s of strokes) {
    const cx = s.x * w, cy = s.y * h, rr = Math.max(1, s.r * w);
    const ox = Math.round((s.dx || 0) * w), oy = Math.round((s.dy || 0) * h);
    const x0 = Math.max(0, Math.floor(cx - rr)), x1 = Math.min(w - 1, Math.ceil(cx + rr));
    const y0 = Math.max(0, Math.floor(cy - rr)), y1 = Math.min(h - 1, Math.ceil(cy + rr));
    for (let y = y0; y <= y1; y++) {
      const sy = Math.min(h - 1, Math.max(0, y + oy));
      for (let x = x0; x <= x1; x++) {
        const t = Math.hypot(x - cx, y - cy) / rr;
        if (t > 1) continue;
        const a = t < 0.65 ? 1 : (1 - t) / 0.35;
        const sx = Math.min(w - 1, Math.max(0, x + ox));
        const p = (y * w + x) * 3, q = (sy * w + sx) * 3;
        for (let k = 0; k < 3; k++) out[p + k] = out[p + k] * (1 - a) + src[q + k] * a;
      }
    }
  }
}

// ---------- analysis ----------
function grayOf(r, g, b) {
  return (r * 0.3 + g * 0.59 + b * 0.11) | 0;
}

// Percentile-based analysis of the (cropped) frame. Ignores a border inset so film
// holder edges and sprockets don't skew the colour.
export function analyze(rgb, w, h, settings) {
  const inset = Math.max(0, Math.min(0.3, (settings.analysisInset ?? 4) / 100));
  const x0 = Math.floor(w * inset), x1 = Math.ceil(w * (1 - inset));
  const y0 = Math.floor(h * inset), y1 = Math.ceil(h * (1 - inset));
  const BINS = 4096;
  const hist = [new Uint32Array(BINS), new Uint32Array(BINS), new Uint32Array(BINS), new Uint32Array(BINS)];
  const area = (x1 - x0) * (y1 - y0);
  const step = Math.max(1, Math.floor(Math.sqrt(area / 400000)));
  let total = 0;
  for (let y = y0; y < y1; y += step) {
    for (let x = x0; x < x1; x += step) {
      const p = (y * w + x) * 3;
      const r = rgb[p], g = rgb[p + 1], b = rgb[p + 2];
      hist[0][r >> 4]++; hist[1][g >> 4]++; hist[2][b >> 4]++;
      hist[3][grayOf(r, g, b) >> 4]++;
      total++;
    }
  }
  const pct = (hst, p) => {
    const target = (total * p) / 100;
    let acc = 0;
    for (let i = 0; i < BINS; i++) {
      acc += hst[i];
      if (acc >= target) return Math.max(1, i * 16 + 8);
    }
    return MAXV;
  };
  const cs = settings.clipShadows ?? 0.1;
  const chh = settings.clipHighlights ?? 0.1;
  const stats = { mode: settings.mode };
  const neg = settings.mode !== 'slide';
  const chans = settings.mode === 'bw' ? [3] : [0, 1, 2];
  stats.lo = []; stats.hi = [];
  for (const c of chans) {
    if (neg) {
      // shadows of the print = thinnest (brightest) negative
      stats.lo.push(pct(hist[c], 100 - cs)); // raw value giving black
      stats.hi.push(pct(hist[c], chh)); // raw value giving white
    } else {
      stats.lo.push(pct(hist[c], cs));
      stats.hi.push(pct(hist[c], 100 - chh));
    }
  }
  if (settings.mode === 'bw') { stats.lo = [stats.lo[0]]; stats.hi = [stats.hi[0]]; }
  // channel medians, used to neutralize colour casts in the midtones
  stats.med = chans.map((c) => pct(hist[c], 50));
  if (neg && settings.mode === 'color') smartStats(rgb, w, h, settings, stats, x0, x1, y0, y1, step);
  return stats;
}

// "Smart" colour-negative model: density above the film base, dye layers aligned by their
// median density ratio to green (robust against one dominant colour), one shared range.
function smartStats(rgb, w, h, s, stats, x0, x1, y0, y1, step) {
  const LT = logTable();
  // film base: sampled/detected, else brightest 0.1% of each channel in the frame
  let base = s.base;
  if (!base) base = [0, 1, 2].map((c) => Math.min(MAXV, stats.lo[c] * 1.02));
  const lb = base.map((b) => Math.log10(Math.max(1, b) / MAXV));
  const dr = [], db = [], dg = [];
  for (let y = y0; y < y1; y += step)
    for (let x = x0; x < x1; x += step) {
      const p = (y * w + x) * 3;
      dr.push(lb[0] - LT[rgb[p]]); dg.push(lb[1] - LT[rgb[p + 1]]); db.push(lb[2] - LT[rgb[p + 2]]);
    }
  const sorted = Float32Array.from(dg).sort();
  const gMax = sorted[Math.floor(sorted.length * 0.995)] || 1;
  const rr = [], rb = [];
  for (let i = 0; i < dg.length; i++) {
    const g = dg[i];
    if (g < gMax * 0.12 || g > gMax * 0.95) continue;
    rr.push(dr[i] / g); rb.push(db[i] / g);
  }
  const med = (a) => (a.length ? Float32Array.from(a).sort()[a.length >> 1] : 1);
  // Initial alignment: the densest 0.5% (brightest highlights) are usually near-white,
  // blended with the overall median ratio.
  const p995 = (a) => Float32Array.from(a).sort()[Math.floor(a.length * 0.995)];
  const hg = p995(dg) || 1;
  const hr = p995(dr) / hg, hb = p995(db) / hg;
  let kr = Math.max(0.5, Math.min(2, hr * 0.7 + med(rr) * 0.3));
  let kb = Math.max(0.5, Math.min(2, hb * 0.7 + med(rb) * 0.3));
  // Refine on near-neutral pixels only: with the current alignment, keep pixels whose
  // channels nearly agree, re-estimate, and tighten the tolerance each round.
  for (let it = 0, tol = 0.035; it < 4; it++, tol *= 0.75) {
    const r2 = [], b2 = [];
    for (let i = 0; i < dg.length; i++) {
      const g = dg[i];
      if (g < gMax * 0.12 || g > gMax * 0.95) continue;
      const a = dr[i] / kr, b = db[i] / kb;
      if (Math.abs(a - g) < tol * gMax && Math.abs(b - g) < tol * gMax) { r2.push(dr[i] / g); b2.push(db[i] / g); }
    }
    if (r2.length < Math.max(50, dg.length * 0.01)) break;
    kr = Math.max(0.5, Math.min(2, med(r2)));
    kb = Math.max(0.5, Math.min(2, med(b2)));
  }
  // shared range on the aligned mean density
  const m = new Float32Array(dg.length);
  for (let i = 0; i < dg.length; i++) m[i] = (dr[i] / kr + dg[i] + db[i] / kb) / 3;
  m.sort();
  const q = (p) => m[Math.max(0, Math.min(m.length - 1, Math.floor((m.length * p) / 100)))];
  const cs = s.clipShadows ?? 0.1, ch = s.clipHighlights ?? 0.1;
  stats.smart = { base, k: [kr, 1, kb], lo: Math.max(0, q(cs)), hi: q(100 - ch) };
}

// Finds the picture area inside film borders / holder edges. Works on the oriented,
// uncropped raw scan. Returns { crop, base } (crop normalized) or null.
export function detectFrame(rgb, w, h, mode) {
  const step = Math.max(1, Math.round(Math.max(w, h) / 700));
  const gw = Math.floor(w / step), gh = Math.floor(h / step);
  const L = new Float32Array(gw * gh);
  const hist = new Uint32Array(4096);
  for (let y = 0; y < gh; y++)
    for (let x = 0; x < gw; x++) {
      const p = ((y * step) * w + x * step) * 3;
      const l = (rgb[p] + rgb[p + 1] + rgb[p + 2]) / 3;
      L[y * gw + x] = l;
      hist[l >> 4]++;
    }
  let acc = 0, bright = MAXV;
  for (let i = 4095; i >= 0; i--) { acc += hist[i]; if (acc >= gw * gh * 0.005) { bright = i * 16 + 8; break; } }
  const neg = mode !== 'slide';
  const isBorder = (l) => (neg && l > bright * 0.93) || l < bright * 0.05;
  const rowF = new Float32Array(gh), colF = new Float32Array(gw);
  for (let y = 0; y < gh; y++)
    for (let x = 0; x < gw; x++)
      if (isBorder(L[y * gw + x])) { rowF[y]++; colF[x]++; }
  for (let y = 0; y < gh; y++) rowF[y] /= gw;
  for (let x = 0; x < gw; x++) colF[x] /= gh;
  const TH = 0.6;
  let y0 = 0, y1 = gh - 1, x0 = 0, x1 = gw - 1;
  while (y0 < gh / 3 && rowF[y0] > TH) y0++;
  while (y1 > (gh * 2) / 3 && rowF[y1] > TH) y1--;
  while (x0 < gw / 3 && colF[x0] > TH) x0++;
  while (x1 > (gw * 2) / 3 && colF[x1] > TH) x1--;
  if (x0 === 0 && y0 === 0 && x1 === gw - 1 && y1 === gh - 1) return null;
  const pad = 0.006;
  const crop = {
    x: Math.min(0.9, x0 / gw + pad), y: Math.min(0.9, y0 / gh + pad),
    w: 0, h: 0,
  };
  crop.w = Math.max(0.1, (x1 + 1) / gw - pad - crop.x);
  crop.h = Math.max(0.1, (y1 + 1) / gh - pad - crop.y);
  if (crop.w * crop.h < 0.3) return null;
  // film base = median colour of clear border pixels
  let base = null;
  if (neg) {
    const rs = [], gs = [], bs = [];
    for (let y = 0; y < gh; y++)
      for (let x = 0; x < gw; x++) {
        const inside = x >= x0 && x <= x1 && y >= y0 && y <= y1;
        if (inside || L[y * gw + x] <= bright * 0.93) continue;
        const p = ((y * step) * w + x * step) * 3;
        rs.push(rgb[p]); gs.push(rgb[p + 1]); bs.push(rgb[p + 2]);
      }
    if (rs.length > 50) {
      const med = (a) => a.sort((m, n) => m - n)[a.length >> 1];
      base = [med(rs), med(gs), med(bs)];
    }
  }
  return { crop, base };
}

// Auto film-base estimate: brightest 0.2% of the uncropped negative.
export function estimateBase(rgb, w, h) {
  const n = w * h;
  const step = Math.max(1, Math.floor(n / 300000));
  const hs = [new Uint32Array(4096), new Uint32Array(4096), new Uint32Array(4096)];
  let total = 0;
  for (let i = 0; i < n; i += step) {
    const p = i * 3;
    hs[0][rgb[p] >> 4]++; hs[1][rgb[p + 1] >> 4]++; hs[2][rgb[p + 2] >> 4]++; total++;
  }
  return hs.map((h) => {
    let acc = 0;
    for (let i = 4095; i >= 0; i--) { acc += h[i]; if (acc >= total * 0.002) return i * 16 + 8; }
    return MAXV;
  });
}

// ---------- tone ----------
function sCurve(x, c) {
  if (c === 1) return x;
  return x < 0.5 ? 0.5 * Math.pow(2 * x, c) : 1 - 0.5 * Math.pow(2 * (1 - x), c);
}

export const TONES = {
  linear: { c: 1.0, g: 1.0, label: 'Linear (flat, for editing)' },
  soft: { c: 1.15, g: 0.95, label: 'Lab — Soft' },
  standard: { c: 1.35, g: 0.92, label: 'Lab — Standard' },
  rich: { c: 1.5, g: 0.9, label: 'Lab — Dense' },
  punchy: { c: 1.75, g: 0.9, label: 'High contrast' },
  cine: { c: 1.3, g: 0.85, label: 'Cinematic (lifted)' },
};

// Builds f(x) for the shared tone curve (after per-channel balance).
function toneFn(s) {
  const prof = TONES[s.tone] || TONES.standard;
  const c = Math.max(0.3, prof.c * (1 + (s.contrast || 0) / 100 * 0.9));
  const sh = (s.shadows || 0) / 100, hl = (s.highlights || 0) / 100;
  const b = -(s.blacks || 0) / 100 * 0.18;
  const wpt = 1 - (s.whites || 0) / 100 * 0.18;
  const lift = s.tone === 'cine' ? 0.035 : 0;
  return (x) => {
    x = clamp01(x);
    let y = sCurve(Math.pow(x, prof.g), c);
    y += sh * 0.45 * 9.48 * y * Math.pow(1 - y, 3);
    y += hl * 0.45 * 9.48 * Math.pow(y, 3) * (1 - y);
    y = (y - b) / (wpt - b);
    y = lift + (1 - lift) * y;
    return clamp01(y);
  };
}

// Per-channel offsets in normalized space from temp/tint/filtration/white-balance picker.
export function channelOffsets(s) {
  const WB = { neutral: [0, 0], warm: [10, 2], cool: [-10, -2], kodak: [7, 3], fuji: [-5, -5], none: [0, 0] };
  const pre = WB[s.wbPreset || 'neutral'] || [0, 0];
  const t = ((s.temp || 0) + pre[0]) / 100, ti = ((s.tint || 0) + pre[1]) / 100;
  const off = [0, 0, 0];
  off[0] += t * 0.07; off[2] -= t * 0.07;
  off[1] -= ti * 0.07; off[0] += ti * 0.03; off[2] += ti * 0.03;
  off[0] -= (s.cyan || 0) / 100 * 0.06;
  off[1] -= (s.magenta || 0) / 100 * 0.06;
  off[2] -= (s.yellow || 0) / 100 * 0.06;
  const wb = s.wb || [0, 0, 0];
  for (let i = 0; i < 3; i++) off[i] += wb[i] + (s.exposure || 0) * 0.12;
  return off;
}

// Raw value -> balanced normalized value (before offsets / tone).
function balanceFns(s, stats) {
  const LT = logTable();
  const neg = s.mode !== 'slide';
  const gam = s.gamma || [1, 1, 1];
  const nCh = s.mode === 'bw' ? 1 : 3;
  const fns = [];
  let lo = stats.lo.slice(), hi = stats.hi.slice();
  if (neg && s.mode === 'color' && s.colorModel === 'base' && s.base) {
    // Film-base linked model: subtract the orange mask, then one shared range.
    const dLo = [], dHi = [];
    for (let c = 0; c < 3; c++) {
      const lb = Math.log10(s.base[c] / MAXV);
      dLo.push(lb - LT[lo[c] | 0]);
      dHi.push(lb - LT[hi[c] | 0]);
    }
    const a = Math.min(...dLo.map((v) => Math.max(0, v)));
    const bnd = Math.max(...dHi);
    for (let c = 0; c < 3; c++) {
      const lb = Math.log10(s.base[c] / MAXV);
      const g = gam[c] || 1;
      fns.push((v) => {
        const d = lb - LT[v];
        const x = (d - a) / Math.max(1e-4, bnd - a);
        return x <= 0 ? x : Math.pow(x, g);
      });
    }
    return fns;
  }
  if (neg && s.mode === 'color' && (s.colorModel || 'smart') === 'smart' && stats.smart) {
    const sm = stats.smart;
    const den = Math.max(1e-4, sm.hi - sm.lo);
    const lbs = sm.base.map((b) => Math.log10(Math.max(1, b) / MAXV));
    const xs = [0, 1, 2].map((c) => (v) => ((lbs[c] - LT[v]) / sm.k[c] - sm.lo) / den);
    // optional extra midtone neutralization on top (scene-based)
    const gs2 = [0, 1, 2].map((c) => gam[c] || 1);
    const kk = Math.max(0, Math.min(1, (s.neutralize ?? 0) / 100)) * 0.5;
    if (kk > 0 && stats.med) {
      const mm = [0, 1, 2].map((c) => Math.min(0.92, Math.max(0.08, Math.pow(Math.min(0.999, Math.max(0.001, xs[c](stats.med[c] | 0))), gs2[c]))));
      const t = (mm[0] + mm[1] + mm[2]) / 3;
      for (let c = 0; c < 3; c++) gs2[c] *= 1 + (Math.max(0.75, Math.min(1.35, Math.log(t) / Math.log(mm[c]))) - 1) * kk;
    }
    return [0, 1, 2].map((c) => (v) => { const x = xs[c](v); return x <= 0 ? x : Math.pow(x, gs2[c]); });
  }
  if (!s.autoLevels && !neg) { lo = [0, 0, 0]; hi = [MAXV, MAXV, MAXV]; }
  if (s.mode === 'color' && !neg && !s.autoColor) {
    const l = Math.min(...lo), h = Math.max(...hi);
    lo = [l, l, l]; hi = [h, h, h];
  }
  // Normalizers per channel (0 = black point, 1 = white point)
  const norm = [];
  for (let c = 0; c < nCh; c++) {
    if (neg) {
      const L0 = LT[lo[c] | 0], L1 = LT[hi[c] | 0];
      const den = Math.max(1e-4, L0 - L1);
      norm.push((v) => (L0 - LT[v]) / den);
    } else {
      const l0 = lo[c], den = Math.max(1, hi[c] - lo[c]);
      norm.push((v) => (v - l0) / den);
    }
  }
  // Midtone neutralization: per-channel gamma so the channel medians meet, which removes
  // the colour cast left by the orange mask / scanner / lighting (strength adjustable).
  const gs = [];
  for (let c = 0; c < nCh; c++) gs.push(s.mode === 'bw' ? 1 : gam[c] || 1);
  const k = Math.max(0, Math.min(1, (s.neutralize ?? 60) / 100));
  if (nCh === 3 && k > 0 && stats.med && (neg || s.autoColor)) {
    const m = [0, 1, 2].map((c) => Math.min(0.92, Math.max(0.08, Math.pow(Math.min(0.999, Math.max(0.001, norm[c](stats.med[c] | 0))), gs[c]))));
    const target = (m[0] + m[1] + m[2]) / 3;
    for (let c = 0; c < 3; c++) {
      const kc = Math.log(target) / Math.log(m[c]);
      gs[c] *= 1 + (Math.max(0.6, Math.min(1.6, kc)) - 1) * k;
    }
  }
  for (let c = 0; c < nCh; c++) {
    const f = norm[c], g = gs[c];
    fns.push((v) => {
      const x = f(v);
      return x <= 0 ? x : Math.pow(x, g);
    });
  }
  return fns;
}

// Per-channel 65536-entry LUTs mapping raw scan value -> final 0..1 output (pre-saturation).
export function buildLUTs(s, stats) {
  const fns = balanceFns(s, stats);
  const tone = toneFn(s);
  const off = channelOffsets(s);
  const luts = [];
  for (let c = 0; c < fns.length; c++) {
    const lut = new Float32Array(MAXV + 1);
    const f = fns[c];
    const o = s.mode === 'bw' ? (s.exposure || 0) * 0.12 : off[c];
    // compute every 16th value exactly, interpolate between (smooth functions)
    const M = Math.ceil(MAXV / 16) + 1;
    const samp = new Float32Array(M);
    for (let k = 0; k < M; k++) samp[k] = tone(f(Math.min(MAXV, k * 16)) + o);
    for (let v = 0; v <= MAXV; v++) {
      const k = v >> 4, fr = (v & 15) / 16;
      lut[v] = k + 1 < M ? samp[k] + (samp[k + 1] - samp[k]) * fr : samp[k];
    }
    luts.push(lut);
  }
  return luts;
}

// ---------- convert ----------
// Produces Float32 RGB (0..1) output.
export function convert(rgb, w, h, s, stats) {
  const luts = buildLUTs(s, stats);
  const n = w * h;
  const out = new Float32Array(n * 3);
  const PRESAT = [0.7, 0.85, 1, 1.12, 1.25];
  const sat = (1 + (s.saturation || 0) / 100) * PRESAT[Math.max(0, Math.min(4, (s.preSat ?? 3) - 1))];
  const vib = (s.vibrance || 0) / 100;
  if (s.mode === 'bw') {
    const L = luts[0];
    const mix = s.bwMix || [0.3, 0.59, 0.11];
    for (let i = 0, p = 0; i < n; i++, p += 3) {
      const g = (rgb[p] * mix[0] + rgb[p + 1] * mix[1] + rgb[p + 2] * mix[2]) | 0;
      const y = L[g > MAXV ? MAXV : g];
      out[p] = y; out[p + 1] = y; out[p + 2] = y;
    }
  } else {
    const [R, G, B] = luts;
    for (let i = 0, p = 0; i < n; i++, p += 3) {
      let r = R[rgb[p]], g = G[rgb[p + 1]], b = B[rgb[p + 2]];
      if (sat !== 1 || vib) {
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        let k = sat;
        if (vib) {
          const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
          k *= 1 + vib * (1 - (mx - mn));
        }
        r = l + (r - l) * k; g = l + (g - l) * k; b = l + (b - l) * k;
      }
      out[p] = r; out[p + 1] = g; out[p + 2] = b;
    }
  }
  grade(out, n, s);
  // spatial tools. s._px = size of one pixel here relative to full resolution (preview < 1)
  const px = s._px || 1;
  if ((s.nrLuma || 0) > 0 || (s.nrColor || 0) > 0) denoise(out, w, h, (s.nrLuma || 0) / 100, (s.nrColor || 0) / 100, px);
  if (s.clarity) clarity(out, w, h, s.clarity / 100);
  if (s.sharpen > 0) sharpen(out, w, h, s.sharpen / 100, s.sharpenRadius || 1);
  const look = resolveLook(s);
  const hal = (s.halation || 0) + (look && look.halation ? look.halation * (s.lookStrength ?? 40) / 100 : 0);
  if (hal > 0 && s.mode !== 'bw') halation(out, w, h, Math.min(1, hal / 100));
  if (s.mode === 'bw' && s.toning) applyToning(out, n, s.toning);
  if ((s.grainAmount || 0) > 0) addGrain(out, w, h, s.grainAmount / 100, s.grainSize || 1.2, px, s.mode === 'bw');
  return out;
}

// ---------- colour grading: film look, HSL mixer, tone curves ----------
export function resolveLook(s) {
  if (s.mode === 'bw') return null;
  const id = !s.look || s.look === 'auto' ? STOCK_LOOK[s.stock] || 'none' : s.look;
  return id === 'none' ? null : LOOKS[id] || null;
}

const BANDS = ['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta'];
const BAND_HUE = [0, 30, 60, 120, 180, 225, 270, 315];

// Per-hue lookup tables (360 entries) for hue shift (deg), saturation factor and lightness shift.
function hslTables(user, parts) {
  const hue = new Float32Array(360), sat = new Float32Array(360), lum = new Float32Array(360);
  let any = false;
  const val = (kind, b) => {
    let v = (user?.[kind]?.[b] || 0);
    for (const [h, k] of parts || []) if (h?.[kind]?.[BANDS[b]]) v += h[kind][BANDS[b]] * k;
    return v;
  };
  const H = [], S = [], Lm = [];
  for (let b = 0; b < 8; b++) { H.push(val('hue', b)); S.push(val('sat', b)); Lm.push(val('lum', b)); if (H[b] || S[b] || Lm[b]) any = true; }
  if (!any) return null;
  for (let d = 0; d < 360; d++) {
    // find the two neighbouring band centres and interpolate
    let b0 = 7;
    for (let b = 0; b < 8; b++) if (BAND_HUE[b] <= d) b0 = b;
    const b1 = (b0 + 1) % 8;
    const h0 = BAND_HUE[b0], h1 = b1 === 0 ? 360 : BAND_HUE[b1];
    const t = (d - h0 + 360) % 360 / ((h1 - h0 + 360) % 360 || 360);
    const sm = t * t * (3 - 2 * t);
    hue[d] = (H[b0] * (1 - sm) + H[b1] * sm) * 0.3;     // up to ±30°
    sat[d] = 1 + (S[b0] * (1 - sm) + S[b1] * sm) / 100;
    lum[d] = (Lm[b0] * (1 - sm) + Lm[b1] * sm) / 100 * 0.25;
  }
  return { hue, sat, lum };
}

// Monotone cubic curve through points -> 1024 LUT
export function curveLUT(points) {
  const pts = [[0, 0], ...(points || []).filter((p) => p[0] > 0 && p[0] < 1), [1, 1]].sort((a, b) => a[0] - b[0]);
  // allow endpoints to be overridden by user points at 0 / 1
  for (const p of points || []) { if (p[0] <= 0) pts[0] = [0, p[1]]; if (p[0] >= 1) pts[pts.length - 1] = [1, p[1]]; }
  if (pts.length === 2 && pts[0][1] === 0 && pts[1][1] === 1) return null;
  const n = pts.length;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const d = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / Math.max(1e-6, xs[i + 1] - xs[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s2 = a * a + b * b;
    if (s2 > 9) { const t = 3 / Math.sqrt(s2); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  const lut = new Float32Array(1024);
  let seg = 0;
  for (let k = 0; k < 1024; k++) {
    const x = k / 1023;
    while (seg < n - 2 && x > xs[seg + 1]) seg++;
    const hh = xs[seg + 1] - xs[seg] || 1e-6, t = (x - xs[seg]) / hh;
    const t2 = t * t, t3 = t2 * t;
    const y = (2 * t3 - 3 * t2 + 1) * ys[seg] + (t3 - 2 * t2 + t) * hh * m[seg] + (-2 * t3 + 3 * t2) * ys[seg + 1] + (t3 - t2) * hh * m[seg + 1];
    lut[k] = clamp01(y);
  }
  return lut;
}

function grade(out, n, s) {
  // Lab-scanner colour model (always full strength) + film-stock look (adjustable)
  const film = resolveLook(s);
  const kf = film ? (s.lookStrength ?? 70) / 100 : 0;
  const lab = s.mode === 'bw' ? null : LAB_MODELS[s.labModel || 'basic'];
  const parts = [];
  if (lab && (lab.mat || lab.sh || lab.hl || lab.hsl || lab.sat)) parts.push([lab, 1]);
  if (film) parts.push([film, kf]);
  const I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  let M = null;
  const sh = [0, 0, 0], hl = [0, 0, 0];
  let lookSat = 1, fadeL = 0;
  const hslParts = [];
  for (const [L, k] of parts) {
    if (L.mat) {
      const Mk = L.mat.map((row, i) => row.map((v, j) => I[i][j] * (1 - k) + v * k));
      M = M ? Mk.map((row) => [0, 1, 2].map((j) => row[0] * M[0][j] + row[1] * M[1][j] + row[2] * M[2][j])) : Mk;
    }
    for (let c = 0; c < 3; c++) { if (L.sh) sh[c] += L.sh[c] * k * 2; if (L.hl) hl[c] += L.hl[c] * k * 2; }
    if (L.sat) lookSat *= 1 + (L.sat / 100) * k;
    if (L.fade) fadeL += L.fade * k;
    if (L.hsl) hslParts.push([L.hsl, k]);
  }
  const hasTint = sh.some((v) => v) || hl.some((v) => v);
  const WH = wheelParams(s.wheels); // also works on B&W: split-toning
  const LUT = s.lut && s.lut.id && (s.lut.amount ?? 100) > 0 ? USER_LUTS.get(s.lut.id) : null;
  const lutK = LUT ? Math.min(1, (s.lut.amount ?? 100) / 100) : 0;
  const ct = s.ctone;
  const ctOn = ct && [...ct.sh, ...ct.mid, ...ct.hl].some((v) => v);
  const fade = ((s.fade || 0) + fadeL) / 100 * 0.12;
  const tabs = s.mode === 'bw' ? null : hslTables(s.hsl, hslParts);
  const cv = s.curves || {};
  const cRGB = curveLUT(cv.rgb), cR = curveLUT(cv.r), cG = curveLUT(cv.g), cB = curveLUT(cv.b);
  if (!M && !hasTint && lookSat === 1 && !ctOn && !tabs && !fade && !cRGB && !cR && !cG && !cB && !WH && !LUT) return;
  const lutOut = LUT ? [0, 0, 0] : null;
  const k = 1;
  const cl = (lut, v) => (lut ? lut[(v <= 0 ? 0 : v >= 1 ? 1023 : (v * 1023 + 0.5) | 0)] : v);
  const CT = ctOn ? { sh: ct.sh.map((v) => v * 0.0009), mid: ct.mid.map((v) => v * 0.0009), hl: ct.hl.map((v) => v * 0.0009) } : null;
  for (let i = 0, p = 0; i < n; i++, p += 3) {
    let r = out[p], g = out[p + 1], b = out[p + 2];
    if (M) {
      const r2 = M[0][0] * r + M[0][1] * g + M[0][2] * b;
      const g2 = M[1][0] * r + M[1][1] * g + M[1][2] * b;
      const b2 = M[2][0] * r + M[2][1] * g + M[2][2] * b;
      r = r2; g = g2; b = b2;
    }
    if (hasTint || CT) {
      const l = Math.min(1, Math.max(0, 0.2126 * r + 0.7152 * g + 0.0722 * b));
      const ws = (1 - l) * (1 - l), wh = l * l;
      if (hasTint) { r += sh[0] * ws + hl[0] * wh; g += sh[1] * ws + hl[1] * wh; b += sh[2] * ws + hl[2] * wh; }
      if (CT) {
        const wm = 4 * l * (1 - l);
        r += CT.sh[0] * ws + CT.mid[0] * wm + CT.hl[0] * wh;
        g += CT.sh[1] * ws + CT.mid[1] * wm + CT.hl[1] * wh;
        b += CT.sh[2] * ws + CT.mid[2] * wm + CT.hl[2] * wh;
      }
    }
    if (lookSat !== 1) {
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = l + (r - l) * lookSat; g = l + (g - l) * lookSat; b = l + (b - l) * lookSat;
    }
    if (tabs) {
      // RGB -> HSL
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const d = mx - mn;
      if (d > 1e-4) {
        let hdeg;
        if (mx === r) hdeg = 60 * (((g - b) / d) % 6);
        else if (mx === g) hdeg = 60 * ((b - r) / d + 2);
        else hdeg = 60 * ((r - g) / d + 4);
        if (hdeg < 0) hdeg += 360;
        const hi = (hdeg | 0) % 360;
        let L = (mx + mn) / 2;
        let S = Math.min(1, d / Math.max(0.02, 1 - Math.abs(2 * L - 1)));
        // protect near-greys and near-whites/blacks: weight by real colourfulness (chroma), so grain
        // noise in a bright sky never gets turned into coloured speckles
        const satW = Math.min(1, Math.max(0, (d - 0.03) * 8));
        const nh = (hdeg + tabs.hue[hi] * satW + 360) % 360;
        S = Math.max(0, Math.min(1, S * (1 + (tabs.sat[hi] - 1) * satW)));
        L = L + tabs.lum[hi] * satW * S;
        // HSL -> RGB
        const C = (1 - Math.abs(2 * L - 1)) * S;
        const X = C * (1 - Math.abs(((nh / 60) % 2) - 1));
        const m0 = L - C / 2;
        let rr, gg, bb;
        const seg = (nh / 60) | 0;
        if (seg === 0) { rr = C; gg = X; bb = 0; } else if (seg === 1) { rr = X; gg = C; bb = 0; }
        else if (seg === 2) { rr = 0; gg = C; bb = X; } else if (seg === 3) { rr = 0; gg = X; bb = C; }
        else if (seg === 4) { rr = X; gg = 0; bb = C; } else { rr = C; gg = 0; bb = X; }
        r = rr + m0; g = gg + m0; b = bb + m0;
      }
    }
    if (fade) { r = fade + r * (1 - fade); g = fade + g * (1 - fade); b = fade + b * (1 - fade); }
    if (cRGB) { r = cl(cRGB, r); g = cl(cRGB, g); b = cl(cRGB, b); }
    r = cl(cR, r); g = cl(cG, g); b = cl(cB, b);
    if (WH) {
      // colour wheels: each tonal range gets its own tint (hue/strength) and brightness
      const l0 = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const l = Math.min(1, Math.max(0, l0 + WH.bal));
      const ws = Math.pow(1 - l, WH.p), wh = Math.pow(l, WH.p);
      const wm = Math.max(0, 1 - ws - wh) * WH.mk;
      const t = WH.t;
      const dl = WH.l[0] * ws + WH.l[1] * wm + WH.l[2] * wh + WH.l[3];
      r += t[0][0] * ws + t[1][0] * wm + t[2][0] * wh + t[3][0] + dl;
      g += t[0][1] * ws + t[1][1] * wm + t[2][1] * wh + t[3][1] + dl;
      b += t[0][2] * ws + t[1][2] * wm + t[2][2] * wh + t[3][2] + dl;
    }
    if (LUT) {
      applyCube(LUT, r, g, b, lutOut);
      r += (lutOut[0] - r) * lutK; g += (lutOut[1] - g) * lutK; b += (lutOut[2] - b) * lutK;
    }
    out[p] = r; out[p + 1] = g; out[p + 2] = b;
  }
}

// ---------- colour wheels ----------
// wheels: { sh, mid, hl, glob: {h: hue°, s: 0..100, l: -100..100}, blend: 0..100, balance: -100..100 }
export function hueRGB(h) {
  const k = (n) => { const t = (n + h / 30) % 12; return 0.5 - 0.5 * Math.max(-1, Math.min(t - 3, 9 - t, 1)); };
  return [k(0), k(8), k(4)];
}
function wheelParams(W) {
  if (!W) return null;
  const zones = ['sh', 'mid', 'hl', 'glob'];
  let any = false;
  const t = [], l = [];
  zones.forEach((z, i) => {
    const w = W[z] || {};
    const s = (w.s || 0) / 100, lum = (w.l || 0) / 100;
    if (s || lum) any = true;
    const c = hueRGB(w.h || 0);
    const y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    // a zero-brightness tint vector: colour shifts without making the picture lighter or darker
    const amp = (i === 3 ? 0.12 : 0.2) * s;
    t.push([(c[0] - y) * amp, (c[1] - y) * amp, (c[2] - y) * amp]);
    l.push(lum * (i === 3 ? 0.12 : 0.18));
  });
  if (!any) return null;
  const blend = (W.blend ?? 50) / 100;
  return { t, l, p: 2.6 - 1.6 * blend, mk: 0.7 + 0.6 * blend, bal: (W.balance || 0) / 100 * 0.3 };
}

// ---------- 3D LUTs (.cube) ----------
const USER_LUTS = new Map();
export function registerLUT(id, lut) { if (id && lut) USER_LUTS.set(id, lut); }
export function hasLUT(id) { return USER_LUTS.has(id); }
// trilinear lookup; data is r-fastest (the .cube order), values 0..1
function applyCube(L, r, g, b, o) {
  const N = L.size, d = L.data, m = N - 1;
  const fr = Math.min(m, Math.max(0, r * m)), fg = Math.min(m, Math.max(0, g * m)), fb = Math.min(m, Math.max(0, b * m));
  const r0 = Math.min(m - 1, fr | 0), g0 = Math.min(m - 1, fg | 0), b0 = Math.min(m - 1, fb | 0);
  const tr = fr - r0, tg = fg - g0, tb = fb - b0;
  const N2 = N * N;
  for (let c = 0; c < 3; c++) {
    const at = (ri, gi, bi) => d[(bi * N2 + gi * N + ri) * 3 + c];
    const c00 = at(r0, g0, b0) * (1 - tr) + at(r0 + 1, g0, b0) * tr;
    const c10 = at(r0, g0 + 1, b0) * (1 - tr) + at(r0 + 1, g0 + 1, b0) * tr;
    const c01 = at(r0, g0, b0 + 1) * (1 - tr) + at(r0 + 1, g0, b0 + 1) * tr;
    const c11 = at(r0, g0 + 1, b0 + 1) * (1 - tr) + at(r0 + 1, g0 + 1, b0 + 1) * tr;
    o[c] = (c00 * (1 - tg) + c10 * tg) * (1 - tb) + (c01 * (1 - tg) + c11 * tg) * tb;
  }
}
// Reads an Adobe/Resolve .cube file. Big LUTs are resampled to 33 points (plenty for photos).
export function parseCube(text) {
  let size = 0, title = '';
  let dmin = [0, 0, 0], dmax = [1, 1, 1];
  const vals = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line[0] === '#') continue;
    const up = line.toUpperCase();
    if (up.startsWith('TITLE')) { title = line.replace(/^TITLE\s*/i, '').replace(/^"|"$/g, ''); continue; }
    if (up.startsWith('LUT_3D_SIZE')) { size = parseInt(line.split(/\s+/)[1], 10); continue; }
    if (up.startsWith('LUT_1D_SIZE')) throw new Error('This is a 1D LUT — FilmLab needs a 3D .cube LUT.');
    if (up.startsWith('DOMAIN_MIN')) { dmin = line.split(/\s+/).slice(1, 4).map(Number); continue; }
    if (up.startsWith('DOMAIN_MAX')) { dmax = line.split(/\s+/).slice(1, 4).map(Number); continue; }
    if (/^[A-Z_]/.test(up)) continue;
    const p = line.split(/\s+/);
    if (p.length >= 3) vals.push(+p[0], +p[1], +p[2]);
  }
  if (!size || size < 2 || size > 256 || vals.length < size * size * size * 3) throw new Error('Not a valid 3D .cube LUT.');
  let data = new Float32Array(size * size * size * 3);
  for (let i = 0; i < data.length; i++) { const c = i % 3; data[i] = (vals[i] - dmin[c]) / ((dmax[c] - dmin[c]) || 1); }
  let lut = { size, data, title };
  if (size > 33) {
    const N = 33, out = new Float32Array(N * N * N * 3), o = [0, 0, 0];
    for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) {
      applyCube(lut, r / (N - 1), g / (N - 1), b / (N - 1), o);
      out.set(o, ((b * N + g) * N + r) * 3);
    }
    lut = { size: N, data: out, title };
  }
  return lut;
}
// Your whole colour grade (film look, colour model, wheels, HSL, curves, saturation, LUT) as a
// .cube file for Premiere, DaVinci Resolve, Final Cut, Photoshop, Lightroom…
export function gradeToCube(s, title = 'FilmLab grade', N = 33) {
  const n = N * N * N, a = new Float32Array(n * 3);
  for (let b = 0, i = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++, i += 3) { a[i] = r / (N - 1); a[i + 1] = g / (N - 1); a[i + 2] = b / (N - 1); }
  const PRESAT = [0.7, 0.85, 1, 1.12, 1.25];
  const sat = (1 + (s.saturation || 0) / 100) * PRESAT[Math.max(0, Math.min(4, (s.preSat ?? 3) - 1))];
  const vib = (s.vibrance || 0) / 100;
  for (let i = 0; i < a.length; i += 3) {
    let r = a[i], g = a[i + 1], b = a[i + 2];
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    let k = sat;
    if (vib) { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); k *= 1 + vib * (1 - (mx - mn)); }
    a[i] = l + (r - l) * k; a[i + 1] = l + (g - l) * k; a[i + 2] = l + (b - l) * k;
  }
  grade(a, n, { ...s, mode: s.mode === 'bw' ? 'slide' : s.mode });
  const lines = [`TITLE "${String(title).replace(/"/g, "'")}"`, '# Made with FilmLab', `LUT_3D_SIZE ${N}`, 'DOMAIN_MIN 0.0 0.0 0.0', 'DOMAIN_MAX 1.0 1.0 1.0'];
  for (let i = 0; i < a.length; i += 3) lines.push(`${clamp01(a[i]).toFixed(6)} ${clamp01(a[i + 1]).toFixed(6)} ${clamp01(a[i + 2]).toFixed(6)}`);
  return lines.join('\n') + '\n';
}

// ---------- spatial tools ----------
// Edge-preserving grain/noise reduction: guided filter on luminance + chroma smoothing.
function guided(I, w, h, r, eps) {
  const mI = boxBlur(I, w, h, r);
  const n = w * h;
  const I2 = new Float32Array(n);
  for (let i = 0; i < n; i++) I2[i] = I[i] * I[i];
  const mII = boxBlur(I2, w, h, r);
  const a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = mII[i] - mI[i] * mI[i];
    a[i] = v / (v + eps);
    b[i] = mI[i] - a[i] * mI[i];
  }
  const ma = boxBlur(a, w, h, r), mb = boxBlur(b, w, h, r);
  const q = new Float32Array(n);
  for (let i = 0; i < n; i++) q[i] = ma[i] * I[i] + mb[i];
  return q;
}

function denoise(out, w, h, kl, kc, px) {
  const n = w * h;
  const Y = new Float32Array(n), Cb = new Float32Array(n), Cr = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 3) {
    const r = out[p], g = out[p + 1], b = out[p + 2];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    Y[i] = y; Cb[i] = b - y; Cr[i] = r - y;
  }
  let Yn = Y;
  if (kl > 0) {
    const r = Math.max(1, Math.round(2 * px + 0.5));
    const eps = Math.pow(0.004 + 0.05 * kl, 2) * Math.max(0.15, px);
    Yn = guided(Y, w, h, r, eps);
    for (let i = 0; i < n; i++) Yn[i] = Y[i] + (Yn[i] - Y[i]) * Math.min(1, 0.4 + kl);
  }
  let Cbn = Cb, Crn = Cr;
  if (kc > 0) {
    // colour noise is coarse: work at half resolution, then upsample
    const hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1);
    const half = (src) => {
      const o = new Float32Array(hw * hh);
      for (let y = 0; y < hh; y++)
        for (let x = 0; x < hw; x++) {
          const i = (y * 2) * w + x * 2;
          const x1 = Math.min(w - 1, x * 2 + 1) - x * 2, y1 = Math.min(h - 1, y * 2 + 1) - y * 2;
          o[y * hw + x] = (src[i] + src[i + x1] + src[i + y1 * w] + src[i + y1 * w + x1]) / 4;
        }
      return o;
    };
    const r = Math.max(1, Math.round(2 * px * (0.5 + kc)));
    const proc = (src) => {
      let q = guided(half(src), hw, hh, r, 0.0004 + 0.004 * kc);
      const b = boxBlur(boxBlur(q, hw, hh, r), hw, hh, r);
      for (let i = 0; i < q.length; i++) q[i] += (b[i] - q[i]) * kc * 0.6;
      // bilinear upsample, keep the original's fine detail difference only where chroma is strong
      const o = new Float32Array(n);
      for (let y = 0; y < h; y++) {
        const fy = Math.min(hh - 1, Math.max(0, (y - 0.5) / 2)), y0 = fy | 0, y1 = Math.min(hh - 1, y0 + 1), ty = fy - y0;
        for (let x = 0; x < w; x++) {
          const fx = Math.min(hw - 1, Math.max(0, (x - 0.5) / 2)), x0 = fx | 0, x1 = Math.min(hw - 1, x0 + 1), tx = fx - x0;
          const a = q[y0 * hw + x0] * (1 - tx) + q[y0 * hw + x1] * tx;
          const bb = q[y1 * hw + x0] * (1 - tx) + q[y1 * hw + x1] * tx;
          o[y * w + x] = a * (1 - ty) + bb * ty;
        }
      }
      return o;
    };
    Cbn = proc(Cb); Crn = proc(Cr);
  }
  for (let i = 0, p = 0; i < n; i++, p += 3) {
    const y = Yn[i], cb = Cbn[i], cr = Crn[i];
    const r = cr + y, b = cb + y;
    const g = (y - 0.299 * r - 0.114 * b) / 0.587;
    out[p] = r; out[p + 1] = g; out[p + 2] = b;
  }
}

// Local contrast ("clarity"): large-radius unsharp mask on luminance, strongest in midtones.
function clarity(out, w, h, amount) {
  const n = w * h;
  const L = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 3) L[i] = 0.2126 * out[p] + 0.7152 * out[p + 1] + 0.0722 * out[p + 2];
  const r = Math.max(2, Math.round(Math.max(w, h) / 120));
  const b = boxBlur(boxBlur(boxBlur(L, w, h, r), w, h, r), w, h, r);
  for (let i = 0, p = 0; i < n; i++, p += 3) {
    const l = L[i];
    const mid = 4 * l * (1 - l);
    const d = (l - b[i]) * amount * 1.2 * mid;
    out[p] += d; out[p + 1] += d; out[p + 2] += d;
  }
}

// Halation: red-orange glow bleeding around bright highlights (CineStill style).
function halation(out, w, h, amount) {
  const n = w * h;
  const H = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 3) {
    const l = 0.2126 * out[p] + 0.7152 * out[p + 1] + 0.0722 * out[p + 2];
    H[i] = Math.max(0, l - 0.72) / 0.28;
  }
  const r = Math.max(2, Math.round(Math.max(w, h) / 90));
  const b = boxBlur(boxBlur(boxBlur(H, w, h, r), w, h, r), w, h, r);
  for (let i = 0, p = 0; i < n; i++, p += 3) {
    const g = b[i] * amount;
    out[p] += g * 0.55; out[p + 1] += g * 0.12; out[p + 2] += g * 0.02;
  }
}

// Film grain: blurred noise, strongest in the midtones, mostly monochrome.
function addGrain(out, w, h, amount, size, px, mono) {
  const n = w * h;
  let seed = 987654321;
  const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return ((seed >>> 0) / 4294967296) - 0.5; };
  const N = new Float32Array(n);
  for (let i = 0; i < n; i++) N[i] = rnd() + rnd() + rnd();
  const rPix = size * px; // grain radius in pixels at this resolution
  let G = N;
  if (rPix >= 0.75) { const r = Math.max(1, Math.round(rPix)); G = boxBlur(boxBlur(N, w, h, r), w, h, r); }
  // normalize std to 1
  let ss = 0;
  for (let i = 0; i < n; i += 7) ss += G[i] * G[i];
  const std = Math.sqrt(ss / Math.ceil(n / 7)) || 1;
  // when the preview is smaller than the grain, the eye would average it out
  const visible = Math.min(1, Math.sqrt(Math.max(0.15, rPix)));
  const a = amount * 0.09 * visible / std;
  const C = mono ? null : new Float32Array(n);
  if (C) for (let i = 0; i < n; i++) C[i] = rnd();
  for (let i = 0, p = 0; i < n; i++, p += 3) {
    const l = 0.2126 * out[p] + 0.7152 * out[p + 1] + 0.0722 * out[p + 2];
    const wgt = 0.25 + 3 * l * (1 - l);
    const g = G[i] * a * wgt;
    if (C) { const c = C[i] * a * 0.25 * wgt; out[p] += g + c; out[p + 1] += g; out[p + 2] += g - c; }
    else { out[p] += g; out[p + 1] += g; out[p + 2] += g; }
  }
}

function applyToning(out, n, tone) {
  const tints = { sepia: [1.07, 0.98, 0.84], selenium: [1.02, 0.97, 1.03], cool: [0.94, 0.99, 1.08] };
  const t = tints[tone];
  if (!t) return;
  for (let i = 0, p = 0; i < n; i++, p += 3) {
    const y = out[p];
    const m = 4 * y * (1 - y); // tone midtones most
    out[p] = y + (y * t[0] - y) * m;
    out[p + 1] = y + (y * t[1] - y) * m;
    out[p + 2] = y + (y * t[2] - y) * m;
  }
}

// Box-blur (3 passes ~ gaussian) unsharp mask on luminance.
function sharpen(out, w, h, amount, radius) {
  const n = w * h;
  const L = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 3) L[i] = 0.2126 * out[p] + 0.7152 * out[p + 1] + 0.0722 * out[p + 2];
  let b = L;
  const r = Math.max(1, Math.round(radius));
  for (let pass = 0; pass < 3; pass++) b = boxBlur(b, w, h, r);
  const k = amount * 1.5;
  for (let i = 0, p = 0; i < n; i++, p += 3) {
    const d = (L[i] - b[i]) * k;
    out[p] += d; out[p + 1] += d; out[p + 2] += d;
  }
}

export function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  const k = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[o + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[o + x] = acc / k;
      acc += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / k;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

// Float RGB -> RGBA8 (for canvas / JPEG / PNG).
export function toRGBA8(f, w, h, target) {
  const n = w * h;
  const out = target || new Uint8ClampedArray(n * 4);
  for (let i = 0, p = 0, o = 0; i < n; i++, p += 3, o += 4) {
    out[o] = f[p] * 255 + 0.5; out[o + 1] = f[p + 1] * 255 + 0.5; out[o + 2] = f[p + 2] * 255 + 0.5; out[o + 3] = 255;
  }
  return out;
}

export function toRGB16Out(f, w, h) {
  const n = w * h * 3;
  const out = new Uint16Array(n);
  for (let i = 0; i < n; i++) {
    const v = f[i];
    out[i] = v <= 0 ? 0 : v >= 1 ? MAXV : v * MAXV + 0.5;
  }
  return out;
}

// Raw (un-converted) view of a 16-bit buffer for "original" display.
export function rawToRGBA8(rgb, w, h, target) {
  const n = w * h;
  const out = target || new Uint8ClampedArray(n * 4);
  for (let i = 0, p = 0, o = 0; i < n; i++, p += 3, o += 4) {
    out[o] = rgb[p] >> 8; out[o + 1] = rgb[p + 1] >> 8; out[o + 2] = rgb[p + 2] >> 8; out[o + 3] = 255;
  }
  return out;
}

// Full pipeline used for export.
export function processFull(src, w, h, settings, stats, scale) {
  const healed = heal(src, w, h, settings, scale).rgb;
  const ex = extract(healed, w, h, 3, settings.rot || 0, !!settings.flip, settings.crop);
  const sSharp = { ...settings, sharpenRadius: (settings.sharpenRadius || 1) * Math.max(1, scale), _px: 1 };
  const out = convert(ex.data, ex.w, ex.h, sSharp, stats);
  return { data: out, w: ex.w, h: ex.h };
}
