// Uncompressed baseline TIFF writer (8 or 16-bit RGB), plus JPEG/PNG via OffscreenCanvas.

export function encodeTiff(data, w, h, bits, dpi = 300) {
  const bps = bits / 8;
  const imgBytes = w * h * 3 * bps;
  const entries = 12;
  const ifdSize = 2 + entries * 12 + 4;
  const extra = 6 /* bitspersample */ + 16 /* 2 rationals */;
  const headerLen = 8;
  const ifdOff = headerLen;
  const extraOff = ifdOff + ifdSize;
  const dataOff = extraOff + extra + ((extraOff + extra) % 2);
  const buf = new ArrayBuffer(dataOff + imgBytes);
  const dv = new DataView(buf);
  dv.setUint16(0, 0x4949);
  dv.setUint16(2, 42, true);
  dv.setUint32(4, ifdOff, true);
  dv.setUint16(ifdOff, entries, true);
  let e = ifdOff + 2;
  const tag = (t, type, count, value) => {
    dv.setUint16(e, t, true); dv.setUint16(e + 2, type, true); dv.setUint32(e + 4, count, true);
    if (type === 3 && count === 1) dv.setUint16(e + 8, value, true);
    else dv.setUint32(e + 8, value, true);
    e += 12;
  };
  const bpsOff = extraOff, xresOff = extraOff + 6, yresOff = extraOff + 14;
  tag(256, 4, 1, w);
  tag(257, 4, 1, h);
  tag(258, 3, 3, bpsOff);
  tag(259, 3, 1, 1);
  tag(262, 3, 1, 2);
  tag(273, 4, 1, dataOff);
  tag(277, 3, 1, 3);
  tag(278, 4, 1, h);
  tag(279, 4, 1, imgBytes);
  tag(282, 5, 1, xresOff);
  tag(283, 5, 1, yresOff);
  tag(296, 3, 1, 2);
  dv.setUint32(e, 0, true);
  for (let i = 0; i < 3; i++) dv.setUint16(bpsOff + i * 2, bits, true);
  dv.setUint32(xresOff, dpi, true); dv.setUint32(xresOff + 4, 1, true);
  dv.setUint32(yresOff, dpi, true); dv.setUint32(yresOff + 4, 1, true);
  if (bits === 16) {
    const out = new Uint16Array(buf, dataOff, w * h * 3);
    out.set(data);
  } else {
    new Uint8Array(buf, dataOff, w * h * 3).set(data);
  }
  return new Blob([buf], { type: 'image/tiff' });
}

export async function encodeCanvas(rgba, w, h, type, quality) {
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.putImageData(new ImageData(rgba, w, h), 0, 0);
  return c.convertToBlob({ type, quality });
}
