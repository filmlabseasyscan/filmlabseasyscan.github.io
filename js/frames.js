// Automatic frame finder for film strips and film holders.
// Works on a preview of the scan (Uint16 RGB). Finds every strip (the light bands between the
// dark holder), then the gaps between pictures along each strip, and returns one box per frame:
// 35mm strips of 6, 120 strips of 2–4, slides and negatives, strips across or down the glass.
//
// detectFilmFrames(rgb, w, h) -> null | { frames: [{x,y,w,h}] (0..1), strips, format, vertical }

const MAX = 65535;

function boxSmooth(a, r) {
  const n = a.length, out = new Float32Array(n);
  if (r < 1) { out.set(a); return out; }
  let s = 0, c = 0;
  for (let i = 0; i < Math.min(n, r); i++) { s += a[i]; c++; }
  for (let i = 0; i < n; i++) {
    if (i + r < n) { s += a[i + r]; c++; }
    if (i - r - 1 >= 0) { s -= a[i - r - 1]; c--; }
    out[i] = s / c;
  }
  return out;
}

// light / dark runs of a profile -> [[start, end], …]
function runs(p, thr, minLen) {
  const out = [];
  let s = -1;
  for (let i = 0; i <= p.length; i++) {
    const on = i < p.length && p[i] > thr;
    if (on && s < 0) s = i;
    if (!on && s >= 0) { if (i - s >= minLen) out.push([s, i]); s = -1; }
  }
  return out;
}

export function detectFilmFrames(rgb, w, h, opts = {}) {
  const pxmm = opts.pxPerMm || 0; // known when scanning: real millimetres -> exact 35mm / 120 sizes
  const n = w * h;
  const L = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 3) L[i] = (rgb[p] * 0.3 + rgb[p + 1] * 0.59 + rgb[p + 2] * 0.11) / MAX;
  const at = (u, v, vertical) => (vertical ? L[v * w + u] : L[u * w + v]); // u = across, v = along

  // 1. strips: try both directions, keep the one with clear light bands on a dark holder
  let best = null;
  let emptySlots = 0;
  for (const vertical of [true, false]) {
    const across = vertical ? w : h, along = vertical ? h : w;
    const prof = new Float32Array(across);
    for (let u = 0; u < across; u++) {
      let s = 0;
      for (let v = 0; v < along; v += 2) s += at(u, v, vertical);
      prof[u] = s / Math.ceil(along / 2);
    }
    const sp = boxSmooth(prof, Math.max(1, Math.round(across / 300)));
    const sorted = Float32Array.from(sp).sort();
    const lo = sorted[Math.floor(across * 0.05)], hi = sorted[Math.floor(across * 0.95)];
    if (hi - lo < 0.04) continue;
    // anything clearly lighter than the black holder is film (slides can be dark, so stay low)
    let bands = runs(sp, lo + (hi - lo) * 0.15, Math.max(4, across * 0.02));
    // How much of each line across the glass is solid holder black along its WHOLE length?
    // The gap between two strips in a holder is (close to 100 %); the darker middle of one strip
    // is not (the clear film between pictures interrupts it every frame).
    const holderLvl = lo + (hi - lo) * 0.12;
    const darkFrac = new Float32Array(across);
    for (let u = 0; u < across; u++) {
      let c = 0, t = 0;
      for (let v = 0; v < along; v += 2) { t++; if (at(u, v, vertical) < holderLvl) c++; }
      darkFrac[u] = c / t;
    }
    // a strip's dark picture area between its bright sprocket edges is not a gap between strips:
    // merge neighbouring bands only when the line between them is NOT holder
    const merged = [];
    for (const b of bands) {
      const prev = merged[merged.length - 1];
      let gapIsHolder = false;
      if (prev) { for (let u = prev[1]; u < b[0]; u++) if (darkFrac[u] > 0.8) { gapIsHolder = true; break; } }
      if (prev && !gapIsHolder && b[0] - prev[1] < Math.min(prev[1] - prev[0], b[1] - b[0]) * 0.6 + across * 0.01) prev[1] = b[1];
      else merged.push([...b]);
    }
    bands = merged.filter(([a, b]) => b - a >= Math.max(8, across * 0.06));
    if (!bands.length) continue;
    // each band must really be a strip: long along, narrow across
    const good = [];
    for (const [a0, a1] of bands) {
      const bw = a1 - a0;
      // where along the strip is there film (not holder)?
      const ap = new Float32Array(along);
      const c0 = a0 + Math.round(bw * 0.25), c1 = a1 - Math.round(bw * 0.25);
      for (let v = 0; v < along; v++) { let s = 0; for (let u = c0; u < c1; u++) s += at(u, v, vertical); ap[v] = s / Math.max(1, c1 - c0); }
      const aps = boxSmooth(ap, Math.max(1, Math.round(along / 200)));
      // slide film is black between pictures (like the holder): join pieces split by those gaps
      const pieces = runs(aps, lo + (hi - lo) * 0.15, Math.max(3, bw * 0.15));
      const joined = [];
      for (const pc of pieces) {
        const prev = joined[joined.length - 1];
        if (prev && pc[0] - prev[1] < bw * 0.35) prev[1] = pc[1]; else joined.push([...pc]);
      }
      const fr = joined.sort((x, y) => (y[1] - y[0]) - (x[1] - x[0]))[0];
      if (!fr) continue;
      const len = fr[1] - fr[0];
      if (len < bw * 1.15) continue; // not a strip (a single mounted frame or a print)
      // an EMPTY slot of the holder is pure backlight: very bright and perfectly even
      // (judged by how much of it is backlight-bright, so the holder's dark edges don't matter)
      let bright = 0, k = 0;
      for (let v = fr[0]; v < fr[1]; v++) { k++; if (ap[v] > 0.75) bright++; }
      if (k && bright / k > 0.85) { emptySlots++; continue; }
      good.push({ a0, a1, bw, s0: fr[0], s1: fr[1], ap });
    }
    if (!good.length) continue;
    const contrast = hi - lo;
    const score = contrast * good.reduce((s, g) => s + (g.s1 - g.s0) * g.bw, 0);
    if (!best || score > best.score) best = { vertical, good, score, along, across, lo, hi, darkFrac };
  }
  if (!best) return null;

  // 2. frames along each strip
  const frames = [];
  let format = '35mm';
  const evidence = [];
  let blanks = 0;
  // one frame box + how much is going on inside it (blank, unexposed frames are flat)
  const frameInfo = (st, vertical, cu0, cu1, v0, v1) => {
    let sum = 0, sum2 = 0, cnt = 0;
    const iu0 = Math.round(cu0 + (cu1 - cu0) * 0.15), iu1 = Math.round(cu1 - (cu1 - cu0) * 0.15);
    const iv0 = Math.round(v0 + (v1 - v0) * 0.15), iv1 = Math.round(v1 - (v1 - v0) * 0.15);
    for (let v = iv0; v < iv1; v += 2) for (let u = iu0; u < iu1; u += 2) { const x = at(u, v, vertical); sum += x; sum2 += x * x; cnt++; }
    const sd = cnt ? Math.sqrt(Math.max(0, sum2 / cnt - (sum / cnt) ** 2)) : 0;
    return { sd, box: vertical
      ? { x: cu0 / w, y: v0 / h, w: (cu1 - cu0) / w, h: (v1 - v0) / h }
      : { x: v0 / w, y: cu0 / h, w: (v1 - v0) / w, h: (cu1 - cu0) / h } };
  };
  // a strip in a holder has solid holder black right beside it on both sides, along its whole
  // length (or the edge of the scan). A band inside an ordinary photo does not.
  const holderOnBothSides = (a0, a1) => {
    const df = best.darkFrac, A = best.across;
    const side = (u0, u1) => { let m = 0; for (let u = Math.max(0, u0); u < Math.min(A, u1); u++) m = Math.max(m, df[u]); return m; };
    const left = a0 <= 2 ? null : side(a0 - Math.max(3, Math.round(A * 0.01)), a0);
    const right = a1 >= A - 2 ? null : side(a1, a1 + Math.max(3, Math.round(A * 0.01)));
    if (left == null && right == null) return false;
    return (left == null || left > 0.7) && (right == null || right > 0.7);
  };
  // drop blank (unexposed) frames: far flatter than the pictures on the same film
  const keepPictures = (list) => {
    const sds = list.map((f) => f.sd).sort((x, y) => x - y);
    const typical = sds.length ? sds[Math.floor(sds.length * 0.75)] : 0;
    for (const f of list) {
      if (f.sd < 0.02 && f.sd < typical * 0.35) blanks++;
      else frames.push(f.box);
    }
  };
  for (const st of best.good) {
    const { a0, a1, bw, s0, s1 } = st;
    const vertical = best.vertical;
    // centre of the strip only (35mm sprocket holes sit at the edges)
    const c0 = a0 + Math.round(bw * 0.3), c1 = a1 - Math.round(bw * 0.3);
    const len = s1 - s0;
    const p = new Float32Array(len);
    for (let v = 0; v < len; v++) { let s = 0; for (let u = c0; u < c1; u++) s += at(u, s0 + v, vertical); p[v] = s / Math.max(1, c1 - c0); }
    const ps = boxSmooth(p, Math.max(1, Math.round(bw * 0.006)));
    const base = boxSmooth(ps, Math.max(3, Math.round(bw * 0.18)));
    const g = new Float32Array(len);
    for (let i = 0; i < len; i++) g[i] = ps[i] - base[i];
    const absSorted = Float32Array.from(g, Math.abs).sort();
    const noise = Math.max(1e-4, absSorted[Math.floor(len * 0.5)]);

    // 35mm or medium format? 35mm has sprocket holes: a strong, fast, regular ripple at the edges
    const edgeRipple = (u0, u1) => {
      const e = new Float32Array(len);
      for (let v = 0; v < len; v++) { let s = 0; for (let u = u0; u < u1; u++) s += at(u, s0 + v, vertical); e[v] = s / Math.max(1, u1 - u0); }
      // only the fast ripple (sprocket holes repeat every ~4.75 mm = 0.14 of the strip width)
      const eb = boxSmooth(e, Math.max(2, Math.round(bw * 0.05)));
      let r = 0; for (let v = 0; v < len; v++) r += Math.abs(e[v] - eb[v]);
      return r / len;
    };
    // sprocket holes repeat at an exact rhythm: strong self-similarity at a lag of ~0.136 strip widths
    const sprocketRhythm = (u0, u1) => {
      const e = new Float32Array(len);
      for (let v = 0; v < len; v++) { let s = 0; for (let u = u0; u < u1; u++) s += at(u, s0 + v, vertical); e[v] = s / Math.max(1, u1 - u0); }
      const eb = boxSmooth(e, Math.max(2, Math.round(bw * 0.05)));
      const d = new Float32Array(len); let m = 0;
      for (let v = 0; v < len; v++) { d[v] = e[v] - eb[v]; m += d[v] * d[v]; }
      if (m <= 0) return 0;
      let best = 0;
      for (let lag = Math.round(bw * 0.11); lag <= Math.round(bw * 0.165); lag++) {
        let s = 0; for (let v = 0; v + lag < len; v++) s += d[v] * d[v + lag];
        best = Math.max(best, s / m);
      }
      return best;
    };
    const ripple = Math.max(edgeRipple(a0 + Math.round(bw * 0.03), a0 + Math.round(bw * 0.12)), edgeRipple(a1 - Math.round(bw * 0.12), a1 - Math.round(bw * 0.03)));
    const centreRipple = edgeRipple(c0, c1);
    const rhythm = Math.max(sprocketRhythm(a0 + Math.round(bw * 0.03), a0 + Math.round(bw * 0.12)), sprocketRhythm(a1 - Math.round(bw * 0.12), a1 - Math.round(bw * 0.03)));
    const is35 = ripple > centreRipple * 1.4 && ripple > 0.02 && rhythm > 0.45;
    if (!is35) format = 'film'; // no sprocket holes visible (holder covers them, or 120): don't guess the size

    // ---- Picture edges: every picture has a sharp start and end edge a fixed distance apart
    // (35mm: 36 mm picture every 38 mm). Lining up those edge PAIRS puts the boxes exactly on the
    // pictures, works when the gaps are faint, and blank frames simply have no edges.
    {
      const pe = boxSmooth(p, Math.max(1, Math.round(bw * 0.01)));
      const e = new Float32Array(len);
      for (let i = 2; i < len - 2; i++) e[i] = Math.abs(pe[i + 2] - pe[i - 2]);
      const emx = new Float32Array(len);
      for (let i = 0; i < len; i++) { let mm = 0; for (let k = -2; k <= 2; k++) { const j = i + k; if (j >= 0 && j < len && e[j] > mm) mm = e[j]; } emx[i] = mm; }
      const eMed = Math.max(1e-4, Float32Array.from(e).sort()[Math.floor(len * 0.5)]);
      let Pmin, Pmax, fr0, fr1;
      const bwMm = pxmm ? bw / pxmm : 0;
      if (pxmm && bwMm < 42) { Pmin = 36.5 * pxmm; Pmax = 39.5 * pxmm; fr0 = 0.93; fr1 = 0.965; } // 35mm
      else if (pxmm) { Pmin = 42 * pxmm; Pmax = 92 * pxmm; fr0 = 0.86; fr1 = 0.97; }              // 120
      else if (is35) { Pmin = bw * 0.95; Pmax = bw * 1.25; fr0 = 0.93; fr1 = 0.965; }
      else { Pmin = bw * 0.6; Pmax = bw * 1.75; fr0 = 0.86; fr1 = 0.97; }
      let ef = null;
      for (let P = Math.round(Pmin); P <= Math.min(Math.round(Pmax), len); P++) {
        for (let fq = fr0; fq <= fr1 + 1e-9; fq += 0.01) {
          const F = Math.round(P * fq);
          for (let o = 0; o < P; o++) {
            let s = 0, n = 0;
            for (let t = o - P; t < len; t += P) {
              const a = t, b = t + F;
              if (a >= 0 && a < len) { s += emx[a]; n++; }
              if (b >= 0 && b < len) { s += emx[b]; n++; }
            }
            if (n < 4) continue;
            const v = s / n;
            if (!ef || v > ef.v) ef = { v, P, F, o };
          }
        }
      }
      const strength = ef ? ef.v / eMed : 0;
      if (ef && strength > 4) {
        const across = best.across;
        const holderBeside = holderOnBothSides(a0, a1);
        evidence.push(is35 || (strength > 6 && holderBeside));
        const crossKeep = is35 ? 0.7 : 0.92;
        const cu0 = a0 + bw * (1 - crossKeep) / 2, cu1 = a1 - bw * (1 - crossKeep) / 2;
        const list = [];
        for (let t = ef.o - ef.P; t < len; t += ef.P) {
          const t0 = Math.max(0, t), t1 = Math.min(len, t + ef.F);
          if (t1 - t0 < ef.F * 0.75) continue; // mostly hidden under the holder / past the film end
          list.push(frameInfo(st, vertical, cu0, cu1, s0 + t0, s0 + t1));
        }
        keepPictures(list);
        continue;
      }
    }

    // gaps between pictures: narrow bright lines on negatives (clear film), dark lines on slides.
    // Find the frame pitch that lines up the most gaps (regular spacing along the strip).
    const minP = Math.round(bw * (is35 ? 0.9 : 0.6)), maxP = Math.round(bw * (is35 ? 1.3 : 1.7));
    let fit = null;
    for (const sgn of [1, -1]) {
      const sc = new Float32Array(len);
      for (let i = 0; i < len; i++) sc[i] = Math.max(0, sgn * g[i]) / noise;
      // allow a couple of pixels of slack
      const scm = new Float32Array(len);
      for (let i = 0; i < len; i++) { let m = 0; for (let k = -2; k <= 2; k++) { const j = i + k; if (j >= 0 && j < len && sc[j] > m) m = sc[j]; } scm[i] = m; }
      for (let P = minP; P <= Math.min(maxP, len); P++) {
        for (let o = 0; o < P; o++) {
          let s = 0, c = 0;
          for (let t = o; t < len; t += P) { s += scm[t]; c++; }
          if (c < 2) continue;
          const v = s / c;
          if (!fit || v > fit.v) fit = { v, P, o, sgn };
        }
      }
    }
    let P, o;
    // how sure are we this is film? sprocket holes, or clear regular gaps with dark holder beside the strip
    const across = best.across;
    const holderBeside = holderOnBothSides(a0, a1);
    // a real gap between pictures is a straight line right across the film: at the gap, nearly
    // every point across the strip is brighter (negative) / darker (slide) than just beside it.
    // A bright sky band, a shadow inside one photo, or the middle of a blank frame is not.
    const straightAt = (PP, oo, sgn) => {
      const d = Math.max(3, Math.round(PP * 0.08));
      let n = 0, ok = 0;
      for (let t = oo; t < len; t += PP) {
        if (t - d < 0 || t + d >= len) continue;
        let hit = 0, tot = 0;
        // middle of the film only: 35mm sprocket holes along the edges are not part of the gap
        for (let u = a0 + Math.round(bw * 0.2); u < a1 - Math.round(bw * 0.2); u++) {
          const c = at(u, s0 + t, vertical), side = (at(u, s0 + t - d, vertical) + at(u, s0 + t + d, vertical)) / 2;
          tot++; if (sgn * (c - side) > 0.01) hit++;
        }
        n++; if (tot && hit / tot > 0.7) ok++;
      }
      return n ? ok / n : 0;
    };
    let straight = 0;
    if (fit && fit.v > 3) {
      straight = straightAt(fit.P, fit.o, fit.sgn);
      // Blank (unexposed) frames are as clear as the gaps, so half the real spacing can look right:
      // if only some cuts are real gaps but doubling the spacing makes them all real, double it.
      for (let rep = 0; rep < 2 && !is35 && straight < 0.65 && fit.P * 2 <= bw * 2.7; rep++) {
        const P2 = fit.P * 2;
        const sA = straightAt(P2, fit.o, fit.sgn), sB = straightAt(P2, fit.o + fit.P, fit.sgn);
        const s2 = Math.max(sA, sB);
        if (s2 < straight + 0.2) break;
        fit = { ...fit, P: P2, o: sA >= sB ? fit.o : fit.o + fit.P };
        straight = s2;
      }
    }
    evidence.push(is35 || (fit && fit.v > 5 && holderBeside && straight >= 0.75));
    if (fit && fit.v > 3) { P = fit.P; o = fit.o; }
    else {
      // gaps invisible (e.g. frames touching): fall back to the standard spacing
      P = Math.round(bw * (is35 ? 38 / 35 : 1.0));
      const n0 = Math.max(1, Math.round(len / P));
      P = Math.round(len / n0);
      o = 0;
    }
    // frame edges = gap positions; the film ends count as edges too
    const gapHalf = P * 0.025;
    const cuts = [];
    for (let t = o; t <= len + P * 0.1; t += P) cuts.push(t);
    // a picture right at the start or end of the film (slides end where the picture ends)
    if (cuts[0] >= P * 0.8) cuts.unshift(Math.max(cuts[0] - P, -gapHalf));
    if (len - cuts[cuts.length - 1] >= P * 0.8) cuts.push(Math.min(cuts[cuts.length - 1] + P, len + gapHalf));
    const crossKeep = is35 ? 0.7 : 0.9;
    const cu0 = a0 + bw * (1 - crossKeep) / 2, cu1 = a1 - bw * (1 - crossKeep) / 2;
    const stripFrames = [];
    for (let k = 0; k + 1 < cuts.length; k++) {
      let t0 = cuts[k] + gapHalf, t1 = cuts[k + 1] - gapHalf;
      // keep only whole pictures inside the film
      if (t0 < -P * 0.05 || t1 > len + P * 0.05) continue;
      t0 = Math.max(0, t0); t1 = Math.min(len, t1);
      if (t1 - t0 < P * 0.8) continue;
      stripFrames.push(frameInfo(st, vertical, cu0, cu1, s0 + t0, s0 + t1));
    }
    keepPictures(stripFrames);
  }
  if (!frames.length) return null;
  // confident = safe to split a file automatically; otherwise the boxes are only suggestions
  const confident = frames.length >= 2 && evidence.length > 0 && evidence.every(Boolean);
  return { frames, strips: best.good.length, format, vertical: best.vertical, confident, blanks, emptySlots };
}
