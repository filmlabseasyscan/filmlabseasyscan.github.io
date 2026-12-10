// Ready-made colour grades. Each one is built only from FilmLab's own tools (colour wheels,
// curves, saturation, fade, HSL), so after applying it you can open the Wheels tab and see —
// and change — exactly how it was made. The "learn" text explains the idea behind it.
import { defaultWheels } from './filmstocks.js';

const W = (o) => {
  const w = defaultWheels();
  for (const k of ['sh', 'mid', 'hl', 'glob']) if (o[k]) w[k] = { ...w[k], ...o[k] };
  if (o.blend != null) w.blend = o.blend;
  if (o.balance != null) w.balance = o.balance;
  return w;
};
const S_CURVE = [[0.25, 0.21], [0.75, 0.79]];

export const GRADES = [
  {
    id: 'natural', name: 'Natural Clean', cat: 'Everyday',
    patch: { wheels: W({}), curves: { rgb: [[0.25, 0.235], [0.75, 0.765]] }, vibrance: 12 },
    learn: 'A gentle S-curve (Tone curve) adds a little contrast and Vibrance lifts only the dull colours. Start here when a photo just needs to "pop" a bit without looking edited.',
  },
  {
    id: 'golden', name: 'Golden Hour', cat: 'Warm',
    patch: { wheels: W({ hl: { h: 42, s: 38, l: 4 }, mid: { h: 32, s: 16 }, sh: { h: 22, s: 14 } }), vibrance: 10, curves: { rgb: S_CURVE } },
    learn: 'Highlights wheel pushed toward yellow-orange = sunlight. Midtones a little warmer for glowing skin, shadows slightly brown so it doesn’t look blue. Warm light in the bright parts is what our eyes read as “sunset”.',
  },
  {
    id: 'tealorange', name: 'Teal & Orange', cat: 'Cinematic',
    patch: { wheels: W({ sh: { h: 192, s: 42, l: -4 }, hl: { h: 30, s: 34 }, mid: { h: 26, s: 8 }, blend: 40 }), curves: { rgb: [[0.22, 0.17], [0.78, 0.82]] }, saturation: 5 },
    learn: 'The blockbuster look. Shadows wheel toward teal, Highlights toward orange. Skin is orange-ish, so it jumps out against cool backgrounds. Opposite colours on the wheel = maximum separation.',
  },
  {
    id: 'moody', name: 'Moody Film', cat: 'Film',
    patch: { wheels: W({ sh: { h: 210, s: 26, l: 3 }, hl: { h: 45, s: 14, l: -4 } }), curves: { rgb: [[0, 0.06], [0.3, 0.26], [0.8, 0.8], [1, 0.95]] }, saturation: -14, fade: 10 },
    learn: 'Lifted blacks (the curve starts above 0) give that matte film print. Saturation pulled down, cool shadows, slightly warm highlights. Moody = less colour, softer blacks, cool shadows.',
  },
  {
    id: 'matte', name: 'Faded Matte', cat: 'Film',
    patch: { wheels: W({ sh: { h: 215, s: 12 } }), curves: { rgb: [[0, 0.1], [0.5, 0.52], [1, 0.92]] }, saturation: -10 },
    learn: 'The curve’s black point is raised and white point lowered — no true black, no pure white. That’s the soft, airy “faded” look of old prints and Instagram film filters.',
  },
  {
    id: 'cinecool', name: 'Cinematic Cool', cat: 'Cinematic',
    patch: { wheels: W({ glob: { h: 205, s: 14 }, sh: { h: 222, s: 30, l: -4 }, hl: { h: 190, s: 8 } }), curves: { rgb: [[0.2, 0.15], [0.8, 0.84]] }, saturation: -8 },
    learn: 'The Global wheel tints the whole picture blue-cyan, Shadows go deeper blue. Thrillers and night scenes use this: cool = calm, cold, mysterious.',
  },
  {
    id: 'vintage', name: 'Vintage 70s', cat: 'Warm',
    patch: { wheels: W({ hl: { h: 48, s: 30 }, sh: { h: 24, s: 26, l: 4 }, mid: { h: 40, s: 10 } }), curves: { rgb: [[0, 0.07], [0.5, 0.53], [1, 0.94]] }, saturation: -16, hsl: { hue: [0, 0, 0, 25, 0, 0, 0, 0], sat: [0, 0, 0, -30, 0, -20, 0, 0], lum: [0, 0, 0, 0, 0, 0, 0, 0] } },
    learn: 'Yellow highlights + brown shadows + faded blacks. In Color mixer (HSL) greens are shifted toward yellow and toned down, and blues are softened — exactly how 70s prints aged.',
  },
  {
    id: 'pastel', name: 'Pastel Dream', cat: 'Soft',
    patch: { wheels: W({ hl: { h: 335, s: 14, l: 6 }, sh: { h: 190, s: 16, l: 8 } }), curves: { rgb: [[0, 0.08], [0.5, 0.56], [1, 0.97]] }, saturation: -22 },
    learn: 'Everything lighter and softer: pink in the highlights, mint in the shadows, low saturation, lifted blacks. Pastels = bright + low saturation.',
  },
  {
    id: 'neon', name: 'Neon Night', cat: 'Cinematic',
    patch: { wheels: W({ sh: { h: 265, s: 42, l: -3 }, hl: { h: 185, s: 26 }, mid: { h: 300, s: 10 } }), curves: { rgb: [[0.2, 0.14], [0.8, 0.85]] }, vibrance: 28 },
    learn: 'Purple shadows and cyan highlights with strong Vibrance — the cyberpunk / city-at-night look. Works best on photos with lights, signs and dark areas.',
  },
  {
    id: 'bleach', name: 'Bleach Bypass', cat: 'Cinematic',
    patch: { wheels: W({ sh: { h: 200, s: 8 } }), curves: { rgb: [[0.2, 0.12], [0.5, 0.5], [0.8, 0.88]] }, saturation: -45 },
    learn: 'A film-lab trick: skipping the bleach leaves silver in the film. Result: half the colour, much harder contrast. Gritty war films and music videos use it.',
  },
  {
    id: 'kodachrome', name: 'Slide Film Pop', cat: 'Film',
    patch: { wheels: W({ hl: { h: 45, s: 10 } }), curves: { rgb: [[0.25, 0.2], [0.75, 0.8]] }, vibrance: 25, saturation: 8, hsl: { hue: [0, 0, 0, 0, 0, 0, 0, 0], sat: [15, 0, 0, 0, 0, 15, 0, 0], lum: [0, 0, 0, 0, 0, -10, 0, 0] } },
    learn: 'Rich reds and deep blue skies (HSL: red and blue saturation up, blue darker), punchy contrast. Like a projected slide.',
  },
  {
    id: 'nordic', name: 'Nordic Green', cat: 'Soft',
    patch: { wheels: W({ sh: { h: 168, s: 24 }, hl: { h: 60, s: 6 }, glob: { h: 190, s: 6 } }), curves: { rgb: [[0, 0.04], [0.5, 0.5], [1, 0.96]] }, saturation: -12, hsl: { hue: [0, 0, 0, 20, 0, 0, 0, 0], sat: [0, -10, 0, -35, 0, 0, 0, 0], lum: [0, 0, 0, -10, 0, 0, 0, 0] } },
    learn: 'Teal-green shadows, muted dark greens (HSL), slightly cool. The calm forest / Scandinavian look.',
  },
  {
    id: 'bwclassic', name: 'Classic B&W', cat: 'Black & white',
    patch: { wheels: W({}), saturation: -100, curves: { rgb: [[0.25, 0.2], [0.75, 0.8]] } },
    learn: 'Saturation at −100 removes colour; an S-curve gives the contrast a good darkroom print has. Tip: in HSL, the Luminance tab still changes how bright each colour turns in black & white.',
  },
  {
    id: 'noir', name: 'Noir', cat: 'Black & white',
    patch: { wheels: W({}), saturation: -100, curves: { rgb: [[0.18, 0.06], [0.5, 0.5], [0.82, 0.95]] } },
    learn: 'Hard black & white: deep blacks, bright whites, few greys. Detective films. Crushing the curve at the bottom hides detail in the shadows on purpose.',
  },
  {
    id: 'sepia', name: 'Sepia Memory', cat: 'Black & white',
    patch: { wheels: W({ glob: { h: 34, s: 42 }, sh: { h: 20, s: 20 } }), saturation: -100, curves: { rgb: [[0, 0.05], [0.5, 0.52], [1, 0.95]] } },
    learn: 'Black & white first (saturation −100), then the Global wheel adds a brown-gold tint to everything. That’s all toning is: a colour wheel on a black & white picture.',
  },
];

// fields a grade controls (applying one resets these, nothing else)
export const GRADE_FIELDS = ['wheels', 'curves', 'saturation', 'vibrance', 'fade', 'hsl'];

// Build the settings for a grade at a given intensity (0..150 %).
export function gradeSettings(g, amount = 100) {
  const a = amount / 100;
  const p = JSON.parse(JSON.stringify(g.patch));
  const w = p.wheels || defaultWheels();
  for (const z of ['sh', 'mid', 'hl', 'glob']) { w[z].s = Math.min(100, (w[z].s || 0) * a); w[z].l = (w[z].l || 0) * a; }
  const curve = (pts) => (pts || []).map(([x, y]) => [x, Math.max(0, Math.min(1, x + (y - x) * a))]);
  const hsl = p.hsl || { hue: Array(8).fill(0), sat: Array(8).fill(0), lum: Array(8).fill(0) };
  for (const k of ['hue', 'sat', 'lum']) hsl[k] = hsl[k].map((v) => v * a);
  return {
    wheels: w,
    curves: { rgb: curve(p.curves?.rgb), r: curve(p.curves?.r), g: curve(p.curves?.g), b: curve(p.curves?.b) },
    // black & white grades stay fully black & white at any intensity
    saturation: (p.saturation ?? 0) <= -100 ? -100 : (p.saturation || 0) * a,
    vibrance: (p.vibrance || 0) * a,
    fade: (p.fade || 0) * a,
    hsl,
  };
}
