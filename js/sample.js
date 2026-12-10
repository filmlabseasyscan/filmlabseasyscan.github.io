// Generates a synthetic colour negative (orange mask, dust and a scratch) so you can
// try FilmLab without a scanner.
import { encodeTiff } from './encode.js';

export function makeSampleNegative(W = 1500, H = 1000) {
  const d = new Uint16Array(W * H * 3);
  const base = [0.92, 0.6, 0.37];
  const gam = [0.6, 0.66, 0.72];
  let seed = 42;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const patches = [
    [0.08, 0.1, [0.8, 0.1, 0.1]], [0.23, 0.1, [0.1, 0.7, 0.15]], [0.38, 0.1, [0.1, 0.2, 0.8]],
    [0.53, 0.1, [0.85, 0.6, 0.45]], [0.68, 0.1, [0.95, 0.85, 0.1]], [0.83, 0.1, [0.6, 0.2, 0.7]],
  ];
  const scene = (u, v) => {
    let c = [0.35 + 0.2 * v, 0.55 + 0.15 * v, 0.9 - 0.1 * v];
    if (v > 0.6) c = [0.25, 0.45 - (v - 0.6) * 0.3, 0.15];
    for (const [px, py, pc] of patches) if (u > px && u < px + 0.12 && v > py && v < py + 0.2) c = pc;
    if (v > 0.38 && v < 0.52) { const t = 0.02 + u * 0.98; c = [t, t, t]; }
    const dx = u - 0.8, dy = (v - 0.75) * (H / W);
    if (dx * dx + dy * dy < 0.0025) c = [1.2, 1.1, 0.9];
    return c;
  };
  const bx = Math.round(W * 0.06), by = Math.round(H * 0.08), hx = Math.round(W * 0.02), hy = Math.round(H * 0.03);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const p = (y * W + x) * 3;
      // black film holder at the very edge, then clear orange film base, then the picture
      if (x < hx || y < hy || x >= W - hx || y >= H - hy) { d[p] = d[p + 1] = d[p + 2] = 900 + rnd() * 200; continue; }
      if (x < bx || y < by || x >= W - bx || y >= H - by) {
        for (let c = 0; c < 3; c++) d[p + c] = Math.min(65535, base[c] * 65535 * (1 + (rnd() - 0.5) * 0.01));
        continue;
      }
      const e = scene((x - bx) / (W - 2 * bx), (y - by) / (H - 2 * by));
      for (let c = 0; c < 3; c++) {
        const E = Math.max(1e-3, e[c] * 0.36);
        const D = gam[c] * (Math.log10(E) + 2.5);
        const T = base[c] * Math.pow(10, -Math.max(0, D)) + (rnd() - 0.5) * 0.008;
        d[p + c] = Math.max(0, Math.min(65535, T * 65535));
      }
    }
  for (let k = 0; k < 60; k++) {
    const cx = rnd() * W, cy = rnd() * H, r = 1 + rnd() * 2.5;
    for (let y = Math.floor(cy - r); y <= cy + r; y++)
      for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        if (x < 0 || y < 0 || x >= W || y >= H || (x - cx) ** 2 + (y - cy) ** 2 > r * r) continue;
        const p = (y * W + x) * 3;
        d[p] *= 0.08; d[p + 1] *= 0.08; d[p + 2] *= 0.08;
      }
  }
  for (let y = 200; y < 700; y++) {
    const x = Math.round(300 + y * 0.3), p = (y * W + x) * 3;
    d[p] *= 0.25; d[p + 1] *= 0.25; d[p + 2] *= 0.25;
  }
  return new File([encodeTiff(d, W, H, 16)], 'sample-negative.tif', { type: 'image/tiff' });
}
