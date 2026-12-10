// Image decoding: 8/16-bit TIFF (none, LZW, Deflate, PackBits, predictor 2) plus anything
// the browser can decode (JPEG, PNG, BMP, WebP...). Returns
// { w, h, spp, max, data: Uint8Array|Uint16Array, bits }.

export async function decodeImage(blob) {
  const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
  const isTiff =
    (head[0] === 0x49 && head[1] === 0x49 && head[2] === 42) ||
    (head[0] === 0x4d && head[1] === 0x4d && head[3] === 42);
  if (isTiff) return decodeTiff(await blob.arrayBuffer());
  return decodeBrowser(blob);
}

async function decodeBrowser(blob) {
  let bmp;
  try {
    bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  } catch (e) {
    throw new Error('This file type cannot be opened. Use TIFF, JPEG, PNG, BMP or WebP (convert camera RAW files to 16-bit TIFF first).');
  }
  const w = bmp.width, h = bmp.height;
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  bmp.close && bmp.close();
  const id = ctx.getImageData(0, 0, w, h).data;
  const data = new Uint8Array(w * h * 3);
  for (let i = 0, p = 0, o = 0; i < w * h; i++, p += 4, o += 3) {
    data[o] = id[p]; data[o + 1] = id[p + 1]; data[o + 2] = id[p + 2];
  }
  return { w, h, spp: 3, max: 255, bits: 8, data };
}

// ---------------- TIFF ----------------
export async function decodeTiff(buf) {
  const dv = new DataView(buf);
  const le = dv.getUint16(0) === 0x4949;
  const u16 = (o) => dv.getUint16(o, le);
  const u32 = (o) => dv.getUint32(o, le);
  let ifd = u32(4);
  const tags = {};
  const n = u16(ifd);
  const sizes = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8 };
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12;
    const tag = u16(e), type = u16(e + 2), count = u32(e + 4);
    const sz = (sizes[type] || 1) * count;
    const off = sz <= 4 ? e + 8 : u32(e + 8);
    const vals = [];
    const lim = Math.min(count, 1 << 20);
    for (let k = 0; k < lim; k++) {
      if (type === 3 || type === 8) vals.push(u16(off + k * 2));
      else if (type === 4 || type === 9 || type === 16) vals.push(u32(off + k * 4));
      else if (type === 5) vals.push(u32(off + k * 8) / (u32(off + k * 8 + 4) || 1));
      else vals.push(dv.getUint8(off + k));
    }
    tags[tag] = vals;
  }
  const w = tags[256][0], h = tags[257][0];
  const bits = (tags[258] || [1])[0];
  const comp = (tags[259] || [1])[0];
  const photo = (tags[262] || [2])[0];
  const spp = (tags[277] || [1])[0];
  const planar = (tags[284] || [1])[0];
  const pred = (tags[317] || [1])[0];
  const sampleFormat = (tags[339] || [1])[0];
  if (tags[322]) throw new Error('Tiled TIFF is not supported yet — please save as a normal (stripped) TIFF.');
  if (bits !== 8 && bits !== 16) throw new Error(`Unsupported TIFF bit depth: ${bits}-bit. Use 8 or 16-bit.`);
  if (sampleFormat === 3) throw new Error('Floating-point TIFF is not supported.');
  if (photo === 3) throw new Error('Palette (indexed) TIFF is not supported.');
  if (photo === 6 || comp === 7 || comp === 6) throw new Error('JPEG-compressed TIFF is not supported. Save as uncompressed or LZW TIFF.');
  const offsets = tags[273], counts = tags[279];
  const rps = (tags[278] || [h])[0];
  const bps = bits / 8;
  const planes = planar === 2 ? spp : 1;
  const sppPerPlane = planar === 2 ? 1 : spp;
  const rowBytes = w * sppPerPlane * bps;
  const planeBytes = rowBytes * h;
  const raw = new Uint8Array(planeBytes * planes);
  const stripsPerPlane = Math.ceil(h / rps);
  for (let s = 0; s < offsets.length; s++) {
    const plane = Math.floor(s / stripsPerPlane);
    const sInPlane = s % stripsPerPlane;
    const src = new Uint8Array(buf, offsets[s], counts ? counts[s] : buf.byteLength - offsets[s]);
    const rows = Math.min(rps, h - sInPlane * rps);
    const expect = rows * rowBytes;
    let dec;
    if (comp === 1) dec = src;
    else if (comp === 5) dec = lzwDecode(src, expect);
    else if (comp === 8 || comp === 32946) dec = await inflate(src);
    else if (comp === 32773) dec = packBits(src, expect);
    else throw new Error(`Unsupported TIFF compression (${comp}).`);
    raw.set(dec.subarray(0, Math.min(expect, dec.length)), plane * planeBytes + sInPlane * rps * rowBytes);
  }
  // Build typed sample arrays
  let samples;
  if (bits === 16) {
    samples = new Uint16Array(raw.length / 2);
    const rdv = new DataView(raw.buffer);
    for (let i = 0; i < samples.length; i++) samples[i] = rdv.getUint16(i * 2, le);
  } else samples = raw;
  if (pred === 2) {
    for (let p = 0; p < planes; p++) {
      for (let y = 0; y < h; y++) {
        const o = p * w * h * sppPerPlane + y * w * sppPerPlane;
        for (let x = sppPerPlane; x < w * sppPerPlane; x++) samples[o + x] = (samples[o + x] + samples[o + x - sppPerPlane]) & (bits === 16 ? 0xffff : 0xff);
      }
    }
  }
  // Interleave planar data
  if (planar === 2 && spp > 1) {
    const il = new samples.constructor(w * h * spp);
    const pl = w * h;
    for (let i = 0; i < pl; i++) for (let c = 0; c < spp; c++) il[i * spp + c] = samples[c * pl + i];
    samples = il;
  }
  const max = bits === 16 ? 65535 : 255;
  if (photo === 0) for (let i = 0; i < samples.length; i++) samples[i] = max - samples[i];
  // keep only colour channels (drop alpha / extra samples)
  const outSpp = spp >= 3 ? 3 : 1;
  if (spp !== outSpp) {
    const o = new samples.constructor(w * h * outSpp);
    for (let i = 0; i < w * h; i++) for (let c = 0; c < outSpp; c++) o[i * outSpp + c] = samples[i * spp + c];
    samples = o;
  }
  return { w, h, spp: outSpp, max, bits, data: samples };
}

function lzwDecode(src, expect) {
  let out = new Uint8Array(Math.max(expect, 1024));
  let op = 0;
  const dictStart = new Int32Array(4096), dictLen = new Int32Array(4096);
  let pool = new Uint8Array(Math.max(1 << 16, expect * 2 + 4096));
  let poolLen = 0, next = 258, width = 9;
  let bitBuf = 0, bitCnt = 0, sp = 0;
  const read = () => {
    while (bitCnt < width) {
      if (sp >= src.length) return 257;
      bitBuf = ((bitBuf << 8) | src[sp++]) >>> 0;
      bitCnt += 8;
    }
    const v = (bitBuf >>> (bitCnt - width)) & ((1 << width) - 1);
    bitCnt -= width;
    bitBuf &= (1 << bitCnt) - 1;
    return v;
  };
  const emit = (code) => {
    const s = dictStart[code], l = dictLen[code];
    if (op + l > out.length) { const b = new Uint8Array((out.length + l) * 2); b.set(out); out = b; }
    out.set(pool.subarray(s, s + l), op);
    op += l;
  };
  const add = (prefix, first) => {
    if (next >= 4096) return;
    const l = dictLen[prefix] + 1;
    if (poolLen + l > pool.length) { const b = new Uint8Array(pool.length * 2 + l); b.set(pool); pool = b; }
    pool.copyWithin(poolLen, dictStart[prefix], dictStart[prefix] + l - 1);
    pool[poolLen + l - 1] = first;
    dictStart[next] = poolLen; dictLen[next] = l;
    poolLen += l;
    next++;
  };
  const reset = () => {
    for (let i = 0; i < 256; i++) { pool[i] = i; dictStart[i] = i; dictLen[i] = 1; }
    poolLen = 256; next = 258; width = 9;
  };
  reset();
  let old = -1;
  for (;;) {
    let code = read();
    if (code === 257) break;
    if (code === 256) {
      reset();
      code = read();
      if (code === 257) break;
      if (code > 255) break;
      emit(code);
      old = code;
      continue;
    }
    if (old === -1) { if (code > 255) break; emit(code); old = code; continue; }
    if (code < next) {
      emit(code);
      add(old, pool[dictStart[code]]);
    } else {
      add(old, pool[dictStart[old]]);
      emit(next - 1);
    }
    old = code;
    if (next + 1 >= (1 << width) && width < 12) width++;
    if (op >= expect) break;
  }
  return out.subarray(0, op);
}
function packBits(src, expect) {
  const out = new Uint8Array(expect);
  let i = 0, o = 0;
  while (i < src.length && o < expect) {
    const n = (src[i++] << 24) >> 24;
    if (n >= 0) { for (let k = 0; k <= n && o < expect; k++) out[o++] = src[i++]; }
    else if (n !== -128) { const v = src[i++]; for (let k = 0; k < 1 - n && o < expect; k++) out[o++] = v; }
  }
  return out;
}

async function inflate(src) {
  const ds = new DecompressionStream('deflate');
  const stream = new Blob([src]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
