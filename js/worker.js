// Background worker: decoding and full-resolution export so the UI never freezes.
import { decodeImage } from './decode.js';
import { downscale, toRGB16, processFull, toRGBA8, toRGB16Out, heal, extract, convert, orientDims, orientToSource, sourceToOrient, grainStats, registerLUT } from './pipeline.js';
let full = null; // decoded full-resolution scan, kept for zoomed-in rendering
import { encodeTiff, encodeCanvas } from './encode.js';

self.onmessage = async (ev) => {
  const { id, type } = ev.data;
  try {
    for (const [lid, lut] of Object.entries(ev.data.luts || {})) registerLUT(lid, lut);
    if (type === 'preview') {
      const img = await decodeImage(ev.data.blob);
      const pv = downscale(img.data, img.w, img.h, img.spp, img.max, ev.data.maxSide || 1800);
      const th = downscale(pv.data, pv.w, pv.h, 3, 65535, 200);
      self.postMessage(
        { id, ok: true, preview: pv, thumb: th, fullW: img.w, fullH: img.h, bits: img.bits },
        [pv.data.buffer, th.data.buffer]
      );
    } else if (type === 'restore') {
      const { perfectRestore } = await import('./restore.js');
      progress(id, 'Opening the full-resolution scan…', 0);
      const img = await decodeImage(ev.data.blob);
      const rgb = toRGB16(img);
      img.data = null;
      const r = perfectRestore(rgb, img.w, img.h, ev.data.opts || {}, (text, frac) => progress(id, text, frac));
      progress(id, 'Saving the restored image…', 1);
      const file = encodeTiff(rgb, img.w, img.h, 16, 300);
      self.postMessage({ id, ok: true, file, w: img.w, h: img.h, pixelsRepaired: r.pixelsRepaired, seconds: r.seconds });
    } else if (type === 'region') {
      // zoomed-in view: render just the visible part from the full-resolution scan, with the
      // same processing as export (dust repair, colour, grain, sharpening)
      const { blob, settings: s, stats, previewW, rect, outW, outH } = ev.data;
      const key = [blob.name, blob.size, blob.lastModified, blob.type].join('|');
      if (!full || full.key !== key) {
        full = null;
        const img = await decodeImage(blob);
        full = { key, rgb: toRGB16(img), w: img.w, h: img.h, glob: null };
        img.data = null;
      }
      const { rgb, w: W, h: H } = full;
      const kDet = Math.max(1, Math.max(W, H) / 1800);
      if (s.dust?.enabled && !full.glob) full.glob = grainStats(rgb, W, H, kDet);
      const rot = s.rot || 0, flip = !!s.flip, crop = s.crop || { x: 0, y: 0, w: 1, h: 1 };
      const ou0 = crop.x + rect.u0 * crop.w, ou1 = crop.x + rect.u1 * crop.w;
      const ov0 = crop.y + rect.v0 * crop.h, ov1 = crop.y + rect.v1 * crop.h;
      const a = orientToSource(ou0, ov0, rot, flip), b = orientToSource(ou1, ov1, rot, flip);
      const pad = Math.ceil(64 * kDet);
      const sx0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) * W) - pad), sx1 = Math.min(W, Math.ceil(Math.max(a[0], b[0]) * W) + pad);
      const sy0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) * H) - pad), sy1 = Math.min(H, Math.ceil(Math.max(a[1], b[1]) * H) + pad);
      const sw = Math.max(1, sx1 - sx0), sh = Math.max(1, sy1 - sy0);
      const sub = new Uint16Array(sw * sh * 3);
      for (let y = 0; y < sh; y++) sub.set(rgb.subarray(((sy0 + y) * W + sx0) * 3, ((sy0 + y) * W + sx0 + sw) * 3), y * sw * 3);
      // brush / clone / line repairs are stored relative to the whole photo: move them into the piece
      const strokes = (s.strokes || []).map((st) => ({
        ...st, x: (st.x * W - sx0) / sw, y: (st.y * H - sy0) / sh, r: (st.r * W) / sw,
        ...(st.dx != null ? { dx: (st.dx * W) / sw } : {}), ...(st.dy != null ? { dy: (st.dy * H) / sh } : {}),
      }));
      const scale = W / previewW;
      const healed = heal(sub, sw, sh, { ...s, strokes, _detK: kDet, _detGlob: full.glob }, scale).rgb;
      // the visible rectangle inside the oriented piece
      const [OW, OH] = orientDims(W, H, rot);
      const pc0 = sourceToOrient(sx0 / W, sy0 / H, rot, flip), pc1 = sourceToOrient(sx1 / W, sy1 / H, rot, flip);
      const px0 = Math.min(pc0[0], pc1[0]) * OW, py0 = Math.min(pc0[1], pc1[1]) * OH;
      const [PW, PH] = orientDims(sw, sh, rot);
      const vc = { x: (ou0 * OW - px0) / PW, y: (ov0 * OH - py0) / PH, w: ((ou1 - ou0) * OW) / PW, h: ((ov1 - ov0) * OH) / PH };
      let ex = extract(healed, sw, sh, 3, rot, flip, vc);
      let pxScale = 1;
      if (ex.w > outW * 1.05) { const ds = downscale(ex.data, ex.w, ex.h, 3, 65535, Math.max(outW, outH * (ex.w / ex.h))); pxScale = ds.w / ex.w; ex = { data: ds.data, w: ds.w, h: ds.h }; }
      const out = convert(ex.data, ex.w, ex.h, { ...s, sharpenRadius: (s.sharpenRadius || 1) * Math.max(1, scale * pxScale), _px: pxScale }, stats);
      const rgba = toRGBA8(out, ex.w, ex.h);
      self.postMessage({ id, ok: true, rgba, w: ex.w, h: ex.h }, [rgba.buffer]);
    } else if (type === 'export') {
      const { blob, settings, stats, format, quality, previewW, dpi } = ev.data;
      progress(id, 'Decoding…');
      const img = await decodeImage(blob);
      let rgb = toRGB16(img);
      img.data = null;
      // optional smaller export (e.g. 50% or web size) — also keeps huge scans within memory
      const maxSide = ev.data.maxSide || 0;
      if (maxSide && Math.max(img.w, img.h) > maxSide) {
        progress(id, 'Resizing…');
        const ds = downscale(rgb, img.w, img.h, 3, 65535, maxSide);
        rgb = ds.data; img.w = ds.w; img.h = ds.h;
      }
      const scale = img.w / previewW;
      progress(id, settings.dust?.enabled || settings.strokes?.length ? 'Removing dust…' : 'Converting…');
      const out = processFull(rgb, img.w, img.h, settings, stats, scale);
      progress(id, 'Encoding…');
      let file;
      if (format === 'tiff16') file = encodeTiff(toRGB16Out(out.data, out.w, out.h), out.w, out.h, 16, dpi || 300);
      else if (format === 'tiff8') {
        const a = new Uint8Array(out.w * out.h * 3);
        for (let i = 0; i < a.length; i++) a[i] = Math.max(0, Math.min(255, out.data[i] * 255 + 0.5));
        file = encodeTiff(a, out.w, out.h, 8, dpi || 300);
      } else {
        const rgba = toRGBA8(out.data, out.w, out.h);
        file = await encodeCanvas(rgba, out.w, out.h, format === 'png' ? 'image/png' : 'image/jpeg', quality ?? 0.95);
      }
      self.postMessage({ id, ok: true, file, w: out.w, h: out.h });
    }
  } catch (e) {
    self.postMessage({ id, ok: false, error: e.message || String(e) });
  }
};

function progress(id, text, frac) {
  self.postMessage({ id, progress: text, frac });
}
