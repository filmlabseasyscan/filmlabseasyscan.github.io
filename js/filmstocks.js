// Film stock profiles. Each one is a starting point: process type, per-channel dye
// contrast (gamma R,G,B), colour bias, tone curve and saturation. Every value can be
// fine-tuned in the editor afterwards.

export const STOCKS = [
  // ---- Colour negative (C-41) ----
  { id: 'generic-color', group: 'Color negative', name: 'Generic color negative', mode: 'color', tone: 'standard', gamma: [1, 1, 1], saturation: 0 },
  { id: 'portra160', group: 'Color negative', name: 'Kodak Portra 160', mode: 'color', tone: 'soft', gamma: [1.0, 1.0, 1.02], saturation: -6, temp: 4, tint: 2 },
  { id: 'portra400', group: 'Color negative', name: 'Kodak Portra 400', mode: 'color', tone: 'soft', gamma: [1.0, 1.0, 1.03], saturation: -4, temp: 6, tint: 2 },
  { id: 'portra800', group: 'Color negative', name: 'Kodak Portra 800', mode: 'color', tone: 'standard', gamma: [1.0, 0.99, 1.04], saturation: 0, temp: 6, tint: 3 },
  { id: 'ektar100', group: 'Color negative', name: 'Kodak Ektar 100', mode: 'color', tone: 'rich', gamma: [1.02, 1.0, 0.98], saturation: 14, temp: 2 },
  { id: 'gold200', group: 'Color negative', name: 'Kodak Gold 200', mode: 'color', tone: 'standard', gamma: [0.98, 1.0, 1.05], saturation: 8, temp: 14, tint: 3 },
  { id: 'ultramax400', group: 'Color negative', name: 'Kodak Ultramax 400', mode: 'color', tone: 'rich', gamma: [0.98, 1.0, 1.04], saturation: 10, temp: 10, tint: 2 },
  { id: 'colorplus200', group: 'Color negative', name: 'Kodak ColorPlus 200', mode: 'color', tone: 'standard', gamma: [0.97, 1.0, 1.06], saturation: 6, temp: 16, tint: 4 },
  { id: 'pro400h', group: 'Color negative', name: 'Fujifilm Pro 400H', mode: 'color', tone: 'soft', gamma: [1.02, 0.98, 1.0], saturation: -6, temp: -6, tint: -6 },
  { id: 'superia400', group: 'Color negative', name: 'Fujifilm Superia X-TRA 400', mode: 'color', tone: 'rich', gamma: [1.02, 0.98, 1.0], saturation: 10, temp: -4, tint: -8 },
  { id: 'fuji200', group: 'Color negative', name: 'Fujicolor C200 / 200', mode: 'color', tone: 'standard', gamma: [1.02, 0.99, 1.0], saturation: 6, temp: -2, tint: -6 },
  { id: 'cinestill800t', group: 'Color negative', name: 'CineStill 800T (tungsten)', mode: 'color', tone: 'cine', gamma: [1.0, 1.0, 0.97], saturation: 4, temp: -14, tint: 0 },
  { id: 'cinestill50d', group: 'Color negative', name: 'CineStill 50D', mode: 'color', tone: 'cine', gamma: [1.0, 1.0, 1.0], saturation: 6, temp: 2 },
  { id: 'vision250d', group: 'Color negative', name: 'Kodak Vision3 250D (ECN-2)', mode: 'color', tone: 'cine', gamma: [1.0, 1.0, 1.02], saturation: 0, temp: 2 },
  { id: 'vision500t', group: 'Color negative', name: 'Kodak Vision3 500T (ECN-2)', mode: 'color', tone: 'cine', gamma: [1.0, 1.0, 0.98], saturation: 0, temp: -12 },
  { id: 'lomo400', group: 'Color negative', name: 'Lomography Color 400/800', mode: 'color', tone: 'punchy', gamma: [0.98, 1.0, 1.04], saturation: 16, temp: 8, tint: 4 },
  { id: 'phoenix200', group: 'Color negative', name: 'Harman Phoenix 200', mode: 'color', tone: 'punchy', gamma: [0.96, 1.0, 1.08], saturation: 12, temp: 12, tint: 6 },

  // ---- Black & white negative ----
  { id: 'generic-bw', group: 'Black & white', name: 'Generic B&W negative', mode: 'bw', tone: 'standard' },
  { id: 'hp5', group: 'Black & white', name: 'Ilford HP5 Plus 400', mode: 'bw', tone: 'standard' },
  { id: 'fp4', group: 'Black & white', name: 'Ilford FP4 Plus 125', mode: 'bw', tone: 'rich' },
  { id: 'delta100', group: 'Black & white', name: 'Ilford Delta 100', mode: 'bw', tone: 'rich' },
  { id: 'delta400', group: 'Black & white', name: 'Ilford Delta 400', mode: 'bw', tone: 'standard' },
  { id: 'delta3200', group: 'Black & white', name: 'Ilford Delta 3200', mode: 'bw', tone: 'punchy' },
  { id: 'panf', group: 'Black & white', name: 'Ilford Pan F Plus 50', mode: 'bw', tone: 'punchy' },
  { id: 'xp2', group: 'Black & white', name: 'Ilford XP2 Super (C-41)', mode: 'bw', tone: 'soft' },
  { id: 'trix', group: 'Black & white', name: 'Kodak Tri-X 400', mode: 'bw', tone: 'punchy' },
  { id: 'tmax100', group: 'Black & white', name: 'Kodak T-Max 100', mode: 'bw', tone: 'rich' },
  { id: 'tmax400', group: 'Black & white', name: 'Kodak T-Max 400', mode: 'bw', tone: 'standard' },
  { id: 'foma100', group: 'Black & white', name: 'Fomapan 100', mode: 'bw', tone: 'rich' },
  { id: 'foma400', group: 'Black & white', name: 'Fomapan 400', mode: 'bw', tone: 'standard' },
  { id: 'kentmere400', group: 'Black & white', name: 'Kentmere 400', mode: 'bw', tone: 'standard' },

  // ---- Slide / positive (E-6) ----
  { id: 'generic-slide', group: 'Slide (positive)', name: 'Generic slide / positive', mode: 'slide', tone: 'linear', gamma: [1, 1, 1] },
  { id: 'velvia50', group: 'Slide (positive)', name: 'Fujifilm Velvia 50', mode: 'slide', tone: 'linear', gamma: [1, 1, 1], saturation: 4 },
  { id: 'velvia100', group: 'Slide (positive)', name: 'Fujifilm Velvia 100', mode: 'slide', tone: 'linear', gamma: [1, 1, 1], saturation: 2 },
  { id: 'provia100', group: 'Slide (positive)', name: 'Fujifilm Provia 100F', mode: 'slide', tone: 'linear', gamma: [1, 1, 1] },
  { id: 'e100', group: 'Slide (positive)', name: 'Kodak Ektachrome E100', mode: 'slide', tone: 'linear', gamma: [1, 1, 1], temp: -2 },
  { id: 'print', group: 'Slide (positive)', name: 'Photo print / positive scan', mode: 'slide', tone: 'linear', gamma: [1, 1, 1] },
  { id: 'converted', group: 'Slide (positive)', name: 'Negative already converted by scanner software', mode: 'slide', tone: 'standard', gamma: [1, 1, 1], converted: true },
  { id: 'restore', group: 'Slide (positive)', name: 'Old / faded photo or slide — restore colour', mode: 'slide', tone: 'standard', gamma: [1, 1, 1], saturation: 18, restore: true },
];

// Film looks: the colour signature of each stock, applied after conversion.
//  mat: 3x3 colour matrix (dye cross-talk), sh/hl: shadow & highlight tint (split tone),
//  hsl: per-band adjustments {hue|sat|lum: {band: value -100..100}}, sat: overall saturation,
//  halation: red glow around highlights (0..100), fade: lifted blacks (0..100).
// Bands: red, orange, yellow, green, aqua, blue, purple, magenta.
export const LOOKS = {
  none: { name: 'None (neutral)' },
  portra: {
    name: 'Kodak Portra — soft, warm-neutral, peachy skin',
    mat: [[1.05, -0.02, -0.03], [0.0, 1.0, 0.0], [-0.02, -0.03, 0.99]],
    sh: [0.008, 0.004, -0.002], hl: [0.045, 0.024, -0.03],
    hsl: { sat: { green: -30, aqua: -25, blue: -12, yellow: -12, red: -6 }, hue: { green: -14, orange: -4, blue: 4 }, lum: { orange: 10, red: 4, green: 4 } },
    sat: -10, fade: 6,
  },
  ektar: {
    name: 'Kodak Ektar — punchy, deep blues, vivid reds',
    mat: [[1.12, -0.07, -0.05], [-0.03, 1.08, -0.05], [-0.03, -0.06, 1.1]],
    sh: [0, 0.002, 0.02], hl: [0.012, 0.006, -0.008],
    hsl: { sat: { red: 28, blue: 32, orange: 14, aqua: 20, green: 10 }, hue: { blue: -6, red: 2 }, lum: { blue: -16, red: -4 } },
    sat: 14,
  },
  gold: {
    name: 'Kodak Gold — golden, warm, nostalgic',
    mat: [[1.06, -0.02, -0.04], [0.01, 1.03, -0.04], [-0.04, -0.04, 0.98]],
    sh: [0.016, 0.008, -0.018], hl: [0.05, 0.03, -0.05],
    hsl: { sat: { yellow: 28, orange: 20, red: 12, green: -10, blue: -8 }, hue: { green: -22, yellow: -6, aqua: -6 }, lum: { yellow: 8, orange: 4 } },
    sat: 8,
  },
  fuji400h: {
    name: 'Fuji Pro 400H — airy pastels, minty greens',
    mat: [[0.99, 0.01, 0.0], [-0.02, 1.05, -0.03], [0.0, 0.03, 1.0]],
    sh: [-0.018, 0.012, 0.018], hl: [-0.004, 0.018, 0.014],
    hsl: { sat: { red: -18, green: -8, orange: -10, blue: -8 }, hue: { green: 22, blue: 8, orange: -3 }, lum: { orange: 10, green: 8, blue: 6 } },
    sat: -12, fade: 16,
  },
  superia: {
    name: 'Fuji Superia — crisp greens, cool shadows',
    mat: [[1.02, -0.01, -0.01], [-0.03, 1.08, -0.05], [0.0, 0.0, 1.02]],
    sh: [-0.02, 0.02, 0.006], hl: [0.004, 0.01, 0.004],
    hsl: { sat: { green: 22, aqua: 14, blue: 8 }, hue: { green: 12, blue: 8, red: -3 }, lum: { green: -6 } },
    sat: 4,
  },
  cinestill800t: {
    name: 'CineStill 800T — cool tungsten, red halation',
    mat: [[0.98, 0.02, 0.0], [0.0, 1.0, 0.0], [0.0, 0.02, 1.04]],
    sh: [-0.03, 0.006, 0.04], hl: [-0.012, 0.006, 0.03],
    hsl: { sat: { red: 16, orange: 8, aqua: 14, blue: 10 }, hue: { orange: -6, aqua: 6 }, lum: { red: 4 } },
    halation: 45,
  },
  vision3: {
    name: 'Kodak Vision3 — cinematic teal & orange',
    mat: [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]],
    sh: [-0.026, 0.008, 0.03], hl: [0.03, 0.012, -0.022],
    hsl: { sat: { green: -20, blue: -6, orange: 10 }, hue: { green: 16, blue: -6 }, lum: { orange: 6 } },
    sat: -12, fade: 12,
  },
  lomo: {
    name: 'Lomography — saturated, crossed',
    mat: [[1.1, -0.05, -0.05], [-0.04, 1.08, -0.04], [-0.05, -0.03, 1.08]],
    sh: [0.0, 0.012, 0.03], hl: [0.04, 0.026, -0.034],
    hsl: { sat: { red: 18, yellow: 16, blue: 18 } }, sat: 20,
  },
  velvia: {
    name: 'Fuji Velvia — intense colour, deep blues',
    mat: [[1.14, -0.08, -0.06], [-0.05, 1.14, -0.09], [-0.04, -0.09, 1.13]],
    sh: [0, 0, 0.012],
    hsl: { sat: { blue: 32, green: 26, red: 20, purple: 18, aqua: 18 }, lum: { blue: -14, green: -8 } },
    sat: 24,
  },
  provia: {
    name: 'Fuji Provia — clean, natural slide',
    mat: [[1.04, -0.02, -0.02], [-0.01, 1.04, -0.03], [-0.01, -0.02, 1.04]],
    hsl: { sat: { blue: 8, green: 6 } }, sat: 8,
  },
  ektachrome: {
    name: 'Kodak Ektachrome — crisp, cool neutral',
    mat: [[1.02, -0.01, -0.01], [-0.01, 1.04, -0.03], [-0.01, -0.02, 1.05]],
    sh: [-0.008, 0, 0.014], hl: [-0.004, 0, 0.01], hsl: { sat: { blue: 14, aqua: 12 } }, sat: 8,
  },
  kodachrome: {
    name: 'Kodachrome — warm reds, rich contrast',
    mat: [[1.1, -0.05, -0.05], [-0.01, 1.04, -0.03], [-0.03, -0.08, 1.06]],
    sh: [0.012, 0, -0.01], hl: [0.02, 0.01, -0.016],
    hsl: { sat: { red: 28, yellow: 16, blue: 8 }, hue: { blue: -10, red: 3 }, lum: { blue: -14, red: -6 } },
    sat: 8,
  },
};
// Lab-scanner colour models (how the minilab scanner renders colour), applied before the film look.
export const LAB_MODELS = {
  basic: { name: 'Basic (neutral)' },
  frontier: {
    name: 'Frontier-style (rich greens, warm skin)',
    mat: [[1.04, -0.03, -0.01], [-0.01, 1.03, -0.02], [0.0, -0.03, 1.03]],
    sh: [-0.006, 0.004, 0.004], hl: [0.008, 0.004, -0.006],
    hsl: { sat: { green: 8, aqua: 6 }, hue: { green: 6 }, lum: { orange: 3 } },
  },
  noritsu: {
    name: 'Noritsu-style (clean, bright, true reds)',
    mat: [[1.05, -0.03, -0.02], [-0.02, 1.04, -0.02], [-0.01, -0.02, 1.03]],
    hl: [0.003, 0.002, 0.0],
    hsl: { sat: { red: 8, blue: 4 }, lum: { yellow: 3 } }, sat: 4,
  },
};

export const STOCK_LOOK = {
  portra160: 'portra', portra400: 'portra', portra800: 'portra', ektar100: 'ektar', gold200: 'gold', ultramax400: 'gold',
  colorplus200: 'gold', pro400h: 'fuji400h', superia400: 'superia', fuji200: 'superia', cinestill800t: 'cinestill800t',
  cinestill50d: 'vision3', vision250d: 'vision3', vision500t: 'vision3', lomo400: 'lomo', phoenix200: 'lomo',
  velvia50: 'velvia', velvia100: 'velvia', provia100: 'provia', e100: 'ektachrome',
};

export function stockById(id) {
  return STOCKS.find((s) => s.id === id) || STOCKS[0];
}

export function defaultWheels() {
  return { sh: { h: 210, s: 0, l: 0 }, mid: { h: 30, s: 0, l: 0 }, hl: { h: 40, s: 0, l: 0 }, glob: { h: 30, s: 0, l: 0 }, blend: 50, balance: 0 };
}

export function defaultSettings(stockId = 'generic-color') {
  const st = stockById(stockId);
  return applyStock(
    {
      rot: 0, flip: false, crop: { x: 0, y: 0, w: 1, h: 1 },
      base: null, wb: [0, 0, 0],
      colorModel: 'smart', autoLevels: true, autoColor: true,
      clipShadows: 0.1, clipHighlights: 0.1, analysisInset: 4,
      exposure: 0, contrast: 0, highlights: 0, shadows: 0, blacks: 0, whites: 0,
      temp: 0, tint: 0, cyan: 0, magenta: 0, yellow: 0,
      saturation: 0, vibrance: 0, sharpen: 0, sharpenRadius: 1,
      dust: { enabled: true, sensitivity: 65, size: 6, mode: 'both' },
      strokes: [], toning: '',
      converted: false, // negatives wait for the Convert button (crop first, then convert)
      neutralize: 0, look: 'auto', lookStrength: 70,
      labModel: 'basic', preSat: 3, wbPreset: 'neutral',
      ctone: { sh: [0, 0, 0], mid: [0, 0, 0], hl: [0, 0, 0] },
      hsl: { hue: [0, 0, 0, 0, 0, 0, 0, 0], sat: [0, 0, 0, 0, 0, 0, 0, 0], lum: [0, 0, 0, 0, 0, 0, 0, 0] },
      curves: { rgb: [], r: [], g: [], b: [] },
      nrLuma: 0, nrColor: 0, clarity: 0, halation: 0, grainAmount: 0, grainSize: 1.2, fade: 0,
      wheels: defaultWheels(), lut: null, grade: null,
    },
    st
  );
}

// Applies a film stock: fully switches to that stock's colour character every time.
// The kind of FILE is kept separately (s.input):
//   'negative' — a raw orange negative scan (gets converted)
//   'positive' — a negative your scanner software already turned positive (no inversion)
//   'slide'    — slide film / prints
// So picking "Kodak Gold 200" on an already-positive scan applies Gold's colours to it instead of
// wrongly inverting it.
export function applyStock(s, st) {
  let input = s.input || (s.mode === 'slide' ? (s.stock === 'converted' || s.stock === 'restore' ? 'positive' : 'slide') : 'negative');
  if (st.converted || st.restore) input = 'positive';
  else if (st.mode === 'slide') input = 'slide';
  else if (input === 'slide') input = 'negative';
  const positive = input === 'positive';
  const bwOnPositive = positive && st.mode === 'bw';
  const mode = positive ? 'slide' : st.mode;
  const hasLook = !!STOCK_LOOK[st.id] || st.converted;
  return {
    ...s,
    input,
    stock: st.id,
    mode,
    tone: positive ? (st.tone && st.tone !== 'linear' ? st.tone : 'standard') : st.tone || 'standard',
    gamma: positive ? [1, 1, 1] : (st.gamma || [1, 1, 1]).slice(),
    // the stock's full colour character comes from its look (always reset to full default strength)
    look: st.converted ? 'gold' : hasLook ? 'auto' : 'none',
    lookStrength: 70,
    saturation: bwOnPositive ? -100 : hasLook ? 0 : st.saturation || 0,
    temp: hasLook ? 0 : st.temp || 0,
    tint: hasLook ? 0 : st.tint || 0,
    hsl: { hue: [0, 0, 0, 0, 0, 0, 0, 0], sat: [0, 0, 0, 0, 0, 0, 0, 0], lum: [0, 0, 0, 0, 0, 0, 0, 0] },
    ctone: { sh: [0, 0, 0], mid: [0, 0, 0], hl: [0, 0, 0] },
    autoColor: positive ? false : st.mode !== 'slide' || !!st.restore,
    autoLevels: true,
    clipShadows: st.restore ? 0.4 : positive ? 0.05 : st.mode === 'slide' ? 0.02 : 0.1,
    clipHighlights: st.restore ? 0.4 : positive ? 0.03 : st.mode === 'slide' ? 0.02 : 0.1,
    neutralize: st.restore ? 50 : 0,
    // converted negatives show dust as WHITE specks; real slides & negatives show it dark
    dust: { ...(s.dust || {}), enabled: s.dust?.enabled ?? true, mode: positive ? 'bright' : st.mode === 'slide' ? 'dark' : 'both', size: positive ? 3 : s.dust?.size ?? 6, sensitivity: s.dust?.sensitivity ?? 65 },
    converted: positive || st.mode === 'slide' ? true : s.converted ?? false,
    contrast: 0, exposure: 0, cyan: 0, magenta: 0, yellow: 0,
    wb: [0, 0, 0],
  };
}
