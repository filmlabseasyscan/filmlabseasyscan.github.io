// FilmLab "Perfect Restore": the slow, careful clean-up.
//  1. Find dust, hairs and scratches at several sizes (on a high-resolution analysis copy).
//  2. Find water spots / soft blotches and measure how much brighter/darker they are.
//  3. Rebuild every defect at FULL resolution by copying real, matching film texture patch by
//     patch from right next to it (exemplar inpainting) — grain is preserved, nothing is smoothed.
//  4. Correct water spots by removing only their extra brightness (grain kept).
import { MAXV, downscale, morph2D, boxBlur, onFlatGround, components, dilateMask, safeDetect } from './pipeline.js';
export { safeDetect };

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

// opts: { mode: 'bright'|'dark'|'both', strength: 'gentle'|'standard'|'strong', spots: bool }
export function perfectRestore(rgb, w, h, opts, progress = () => {}) {
  const t0 = now();
  const strength = { gentle: 55, standard: 70, strong: 82 }[opts.strength || 'standard'];
  // --- 1. analysis copy (long side <= 4000 keeps memory sane on 50+ MP scans)
  progress('Studying the image…', 0.02);
  const A = Math.max(w, h) > 4000 ? downscale(rgb, w, h, 3, MAXV, 4000) : { data: rgb, w, h };
  const k = Math.max(1, Math.max(A.w, A.h) / 1800); // resolution factor of the analysis copy
  const kind = opts.mode || 'bright';
  const maskA = safeDetect(A.data, A.w, A.h, kind, k, opts.strength || 'standard', (t, f) => progress(t, 0.05 + f * 0.22));
  // --- 2. water spots (gain map on the analysis copy)
  let gainA = null;
  if (opts.spots) {
    progress('Finding water spots…', 0.28);
    const sk = kind === 'dark' ? 'dark' : 'bright';
    // marks already repaired as dust/hairs are not also treated as spots (that left dark outlines)
    const excl = dilateMask(maskA, A.w, A.h, Math.max(2, Math.round(3 * k)));
    gainA = waterSpotGain(A.data, A.w, A.h, Math.max(6, Math.round(9 * k)), sk, excl);
    // second, larger pass for big out-of-focus dust orbs
    progress('Finding large soft spots…', 0.31);
    const g2 = waterSpotGain(A.data, A.w, A.h, Math.max(12, Math.round(20 * k)), sk, excl);
    for (let i = 0; i < gainA.length; i++) gainA[i] = Math.min(gainA[i], g2[i]) < 1 ? Math.min(gainA[i], g2[i]) : Math.max(gainA[i], g2[i]);
    const fill = dilateMask(gainA.toFill, A.w, A.h, Math.max(1, Math.round(k)));
    for (let i = 0; i < fill.length; i++) if (fill[i] || g2.toFill[i]) maskA[i] = 1;
  }
  // --- 3. map mask to full resolution
  progress('Mapping repairs to full resolution…', 0.33);
  const mask = upscaleMask(maskA, A.w, A.h, w, h);
  let count = 0;
  for (let i = 0; i < mask.length; i++) count += mask[i];
  // --- 4. water-spot correction at full res (bilinear gain)
  if (gainA) applyGain(rgb, w, h, gainA, A.w, A.h);
  // --- 5. exemplar repair at full res
  const res = w / A.w; // full-res pixels per analysis pixel
  const hs = Math.max(2, Math.round(2 * res * Math.min(2, k / 1.5)));
  exemplarInpaint(rgb, w, h, mask, hs, Math.max(14, hs * 7), (f) => progress('Rebuilding damaged areas with real film texture…', 0.36 + f * 0.62));
  progress('Blending repairs…', 0.99);
  matchRepairLevels(rgb, w, h, mask, Math.max(3, Math.round(res * 3)));
  progress('Done', 1);
  return { pixelsRepaired: count, seconds: (now() - t0) / 1000, mask, maskW: w };
}

// Each repaired patch gets the same average brightness/colour as the ground right around it, so
// no lighter or darker smudge is left where a hair or speck was (the copied grain is kept).
function matchRepairLevels(rgb, w, h, mask, ring) {
  const { comps } = components(mask, w, h);
  for (const c of comps) {
    const fill = [0, 0, 0], rs = [0, 0, 0];
    let rn = 0;
    for (const i of c.px) for (let ch = 0; ch < 3; ch++) fill[ch] += rgb[i * 3 + ch];
    const x0 = Math.max(0, c.x0 - ring), x1 = Math.min(w - 1, c.x1 + ring), y0 = Math.max(0, c.y0 - ring), y1 = Math.min(h - 1, c.y1 + ring);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * w + x;
      if (mask[i]) continue;
      for (let ch = 0; ch < 3; ch++) rs[ch] += rgb[i * 3 + ch];
      rn++;
    }
    if (rn < 8) continue;
    const off = [0, 1, 2].map((ch) => rs[ch] / rn - fill[ch] / c.px.length);
    for (const i of c.px) for (let ch = 0; ch < 3; ch++) rgb[i * 3 + ch] = Math.max(0, Math.min(MAXV, rgb[i * 3 + ch] + off[ch]));
  }
}

function upscaleMask(m, aw, ah, w, h) {
  const out = new Uint8Array(w * h);
  if (aw === w && ah === h) out.set(m);
  else {
    const sx = aw / w, sy = ah / h;
    for (let y = 0; y < h; y++) {
      const row = Math.min(ah - 1, Math.floor(y * sy)) * aw;
      for (let x = 0; x < w; x++) out[y * w + x] = m[row + Math.min(aw - 1, Math.floor(x * sx))];
    }
  }
  // cover the soft halo around each mark at full res
  return dilateMask(out, w, h, Math.max(1, Math.round(w / aw)));
}

// ---- water spots: returns per-pixel gain (1 = untouched)
function waterSpotGain(rgb, w, h, r, kind, exclude = null) {
  const n = w * h;
  const Lf = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 3) Lf[i] = (rgb[p] + rgb[p + 1] + rgb[p + 2]) / 3;
  const Ls = boxBlur(boxBlur(Lf, w, h, 2), w, h, 2);
  let S = new Uint16Array(n);
  for (let i = 0; i < n; i++) S[i] = Ls[i];
  const rs = Math.max(2, Math.round(r / 3));
  S = kind === 'bright' ? morph2D(morph2D(S, w, h, rs, true), w, h, rs, false) : morph2D(morph2D(S, w, h, rs, false), w, h, rs, true);
  const bg = kind === 'bright' ? morph2D(morph2D(S, w, h, r, false), w, h, r, true) : morph2D(morph2D(S, w, h, r, true), w, h, r, false);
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
  const toFill = new Uint8Array(n);
  const maxA = (2 * r + 1) * (2 * r + 1) * 1.2, minA = Math.max(9, r * 1.5);
  for (const c of comps) {
    // touches a dust mark: rebuild the whole spot with real texture instead of half-dimming it
    if (exclude && c.px.some((i) => exclude[i])) { if (c.px.length <= maxA) for (const i of c.px) toFill[i] = 1; continue; }
    const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1, a = c.px.length;
    let peak = 0;
    for (const i of c.px) if (dmap[i] > peak) peak = dmap[i];
    if (a >= minA && a <= maxA && a / (bw * bh) > 0.45 && Math.max(bw, bh) / Math.min(bw, bh) < 2.2 && peak < 1.5) for (const i of c.px) keep[i] = 1;
  }
  const wgt = boxBlur(Float32Array.from(dilateMask(keep, w, h, Math.max(2, r >> 2))), w, h, Math.max(2, r >> 2));
  const gain = new Float32Array(n).fill(1);
  for (let i = 0; i < n; i++) {
    const a = Math.min(1, wgt[i] * 1.5);
    if (a > 0.01) gain[i] = 1 + (bgS[i] / Math.max(1, S[i]) - 1) * a;
  }
  gain.toFill = toFill;
  return gain;
}

function applyGain(rgb, w, h, g, gw, gh) {
  const sx = (gw - 1) / Math.max(1, w - 1), sy = (gh - 1) / Math.max(1, h - 1);
  for (let y = 0; y < h; y++) {
    const fy = y * sy, y0 = fy | 0, y1 = Math.min(gh - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = x * sx, x0 = fx | 0, x1 = Math.min(gw - 1, x0 + 1), tx = fx - x0;
      const v = (g[y0 * gw + x0] * (1 - tx) + g[y0 * gw + x1] * tx) * (1 - ty) + (g[y1 * gw + x0] * (1 - tx) + g[y1 * gw + x1] * tx) * ty;
      if (v === 1) continue;
      const p = (y * w + x) * 3;
      for (let c = 0; c < 3; c++) rgb[p + c] = Math.max(0, Math.min(MAXV, rgb[p + c] * v));
    }
  }
}

// ---- exemplar inpainting (patch copy from the best-matching nearby texture)
export function exemplarInpaint(rgb, w, h, mask, hs, R, onFrac = () => {}) {
  const n = w * h;
  const unknown = Uint8Array.from(mask);
  let remaining = 0;
  for (let i = 0; i < n; i++) remaining += unknown[i];
  if (!remaining) return;
  const total = remaining;
  // summed-area table of the ORIGINAL mask: a source patch may not touch any defect
  const W1 = w + 1;
  const sat = new Int32Array(W1 * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) { row += mask[y * w + x]; sat[(y + 1) * W1 + x + 1] = sat[y * W1 + x + 1] + row; }
  }
  const clean = (cx, cy) => {
    const x0 = cx - hs, y0 = cy - hs, x1 = cx + hs + 1, y1 = cy + hs + 1;
    if (x0 < 0 || y0 < 0 || x1 > w || y1 > h) return false;
    return sat[y1 * W1 + x1] - sat[y0 * W1 + x1] - sat[y1 * W1 + x0] + sat[y0 * W1 + x0] === 0;
  };
  // list of unknown pixels (we only ever iterate these)
  let list = [];
  for (let i = 0; i < n; i++) if (unknown[i]) list.push(i);
  const P = 2 * hs + 1;
  const offX = [], offY = [];
  for (let dy = -hs; dy <= hs; dy++) for (let dx = -hs; dx <= hs; dx++) { offX.push(dx); offY.push(dy); }
  const step = hs >= 4 ? 2 : 1;
  let lastReport = 0, guard = 0;
  while (remaining > 0 && guard++ < 100000) {
    // boundary = unknown pixels touching known ones, most-surrounded first
    const boundary = [];
    for (const i of list) {
      if (!unknown[i]) continue;
      const x = i % w, y = (i / w) | 0;
      if ((x > 0 && !unknown[i - 1]) || (x < w - 1 && !unknown[i + 1]) || (y > 0 && !unknown[i - w]) || (y < h - 1 && !unknown[i + w])) {
        let known = 0;
        for (let k = 0; k < offX.length; k += 2) {
          const xx = x + offX[k], yy = y + offY[k];
          if (xx >= 0 && yy >= 0 && xx < w && yy < h && !unknown[yy * w + xx]) known++;
        }
        boundary.push([i, known]);
      }
    }
    if (!boundary.length) break;
    boundary.sort((a, b) => b[1] - a[1]);
    for (const [p] of boundary) {
      if (!unknown[p]) continue;
      const px = p % w, py = (p / w) | 0;
      // known offsets of the target patch
      const kOff = [];
      for (let k = 0; k < offX.length; k++) {
        const xx = px + offX[k], yy = py + offY[k];
        if (xx >= 0 && yy >= 0 && xx < w && yy < h && !unknown[yy * w + xx]) kOff.push(k);
      }
      let best = -1, bestCost = Infinity;
      if (kOff.length) {
        for (let qy = Math.max(hs, py - R); qy <= Math.min(h - 1 - hs, py + R); qy += step) {
          for (let qx = Math.max(hs, px - R); qx <= Math.min(w - 1 - hs, px + R); qx += step) {
            if (Math.abs(qx - px) <= hs && Math.abs(qy - py) <= hs) continue;
            if (!clean(qx, qy)) continue;
            let cost = 0;
            for (let j = 0; j < kOff.length; j++) {
              const k = kOff[j];
              const a = ((py + offY[k]) * w + px + offX[k]) * 3, b = ((qy + offY[k]) * w + qx + offX[k]) * 3;
              const d0 = rgb[a] - rgb[b], d1 = rgb[a + 1] - rgb[b + 1], d2 = rgb[a + 2] - rgb[b + 2];
              cost += d0 * d0 + d1 * d1 + d2 * d2;
              if (cost >= bestCost) break;
            }
            // slight preference for nearby sources (keeps lighting gradients right)
            cost *= 1 + 0.002 * (Math.abs(qx - px) + Math.abs(qy - py));
            if (cost < bestCost) { bestCost = cost; best = qy * w + qx; }
          }
        }
      }
      if (best < 0) {
        // nothing usable nearby: average of known neighbours
        let s0 = 0, s1 = 0, s2 = 0, c = 0;
        for (const o of [-1, 1, -w, w]) { const j = p + o; if (j >= 0 && j < n && !unknown[j]) { s0 += rgb[j * 3]; s1 += rgb[j * 3 + 1]; s2 += rgb[j * 3 + 2]; c++; } }
        if (c) { rgb[p * 3] = s0 / c; rgb[p * 3 + 1] = s1 / c; rgb[p * 3 + 2] = s2 / c; unknown[p] = 0; remaining--; }
        continue;
      }
      const bx = best % w, by = (best / w) | 0;
      // match the overall level of the copied patch to its new surroundings (lighting gradients)
      let mt = [0, 0, 0], ms = [0, 0, 0];
      for (const k of kOff) {
        const a = ((py + offY[k]) * w + px + offX[k]) * 3, b = ((by + offY[k]) * w + bx + offX[k]) * 3;
        for (let c = 0; c < 3; c++) { mt[c] += rgb[a + c]; ms[c] += rgb[b + c]; }
      }
      const adj = kOff.length ? [0, 1, 2].map((c) => (mt[c] - ms[c]) / kOff.length) : [0, 0, 0];
      for (let k = 0; k < offX.length; k++) {
        const xx = px + offX[k], yy = py + offY[k];
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const t = yy * w + xx;
        if (!unknown[t]) continue;
        const s = ((by + offY[k]) * w + bx + offX[k]) * 3;
        for (let c = 0; c < 3; c++) rgb[t * 3 + c] = Math.max(0, Math.min(MAXV, rgb[s + c] + adj[c]));
        unknown[t] = 0;
        remaining--;
      }
      const f = 1 - remaining / total;
      if (f - lastReport > 0.02) { lastReport = f; onFrac(f); }
    }
    list = list.filter((i) => unknown[i]);
  }
}
