import * as P from './pipeline.js';
import { STOCKS, LOOKS, STOCK_LOOK, stockById, defaultSettings, applyStock, defaultWheels } from './filmstocks.js';
import { GRADES, GRADE_FIELDS, gradeSettings } from './grades.js';
import * as Scanner from './scanner.js';
import * as USB from './canon8800f.js';
import { detectFilmFrames } from './frames.js';

const $ = (id) => document.getElementById(id);
const IMG_EXT = /\.(tiff?|jpe?g|png|bmp|webp|avif)$/i;

const state = {
  frames: [],
  cur: -1,
  tool: 'adjust',
  before: false,
  clipboard: null,
  zoom: 'fit',
  cropDraft: null,
  brush: 14,
  pointer: null,
  lastStock: localStorage.getItem('filmlab.stock') || 'generic-color',
};
let frameSeq = 0;

// ---------------------------------------------------------------- worker
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
let reqId = 0;
const pending = new Map();
worker.onmessage = (e) => {
  const d = e.data;
  const p = pending.get(d.id);
  if (!p) return;
  if (d.progress) { p.onProgress && p.onProgress(d.progress, d.frac); return; }
  pending.delete(d.id);
  d.ok ? p.resolve(d) : p.reject(new Error(d.error));
};
function work(msg, onProgress) {
  const id = ++reqId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress });
    worker.postMessage({ ...msg, id });
  });
}

// ---------------------------------------------------------------- UI helpers
function toast(msg, err = false, ms = 3500) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.toggle('err', err);
  t.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), ms);
}
function busy(text) {
  $('busy').classList.toggle('hidden', !text);
  if (text) $('busyText').textContent = text;
}
const curFrame = () => state.frames[state.cur];
const getPath = (o, path) => path.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
function setPath(o, path, v) {
  const ks = path.split('.');
  let t = o;
  for (let i = 0; i < ks.length - 1; i++) t = t[ks[i]] ||= {};
  t[ks[ks.length - 1]] = v;
}

// ---------------------------------------------------------------- stock selects
function fillStockSelect(sel) {
  sel.innerHTML = '';
  const groups = {};
  for (const s of STOCKS) {
    if (!groups[s.group]) {
      groups[s.group] = document.createElement('optgroup');
      groups[s.group].label = s.group;
      sel.appendChild(groups[s.group]);
    }
    const o = document.createElement('option');
    o.value = s.id;
    o.textContent = s.name;
    groups[s.group].appendChild(o);
  }
}
fillStockSelect($('stockSel'));
fillStockSelect($('scanStock'));
for (const [k, v] of Object.entries(P.TONES)) {
  const o = document.createElement('option');
  o.value = k; o.textContent = v.label;
  $('toneSel').appendChild(o);
}

// ---------------------------------------------------------------- sliders
const SLIDERS = {
  wheelSliders: [
    ['wheels.blend', 'Blend (soft ↔ separate)', 0, 100, 1, 50],
    ['wheels.balance', 'Balance (shadows ↔ highlights)', -100, 100, 1, 0],
  ],
  toneSliders: [
    ['exposure', 'Exposure', -3, 3, 0.05, 0],
    ['contrast', 'Contrast', -100, 100, 1, 0],
    ['highlights', 'Highlights', -100, 100, 1, 0],
    ['shadows', 'Shadows', -100, 100, 1, 0],
    ['whites', 'Whites', -100, 100, 1, 0],
    ['blacks', 'Blacks', -100, 100, 1, 0],
  ],
  colorSliders: [
    ['temp', 'Temperature (blue ↔ warm)', -100, 100, 1, 0],
    ['tint', 'Tint (green ↔ magenta)', -100, 100, 1, 0],
    ['saturation', 'Saturation', -100, 100, 1, 0],
    ['vibrance', 'Vibrance', -100, 100, 1, 0],
  ],
  headSliders: [
    ['cyan', 'Cyan ↔ Red', -100, 100, 1, 0],
    ['magenta', 'Magenta ↔ Green', -100, 100, 1, 0],
    ['yellow', 'Yellow ↔ Blue', -100, 100, 1, 0],
  ],
  dustSliders: [
    ['dust.sensitivity', 'Sensitivity', 0, 100, 1, 65],
    ['dust.size', 'Max spot size', 1, 25, 1, 6],
  ],
  lookSliders: [
    ['lookStrength', 'Look strength', 0, 100, 1, 40],
    ['neutralize', 'Extra cast removal (scene-based)', 0, 100, 1, 0],
  ],
  convSliders: [
    ['preSat', 'Pre-saturation', 1, 5, 1, 3],
  ],
  grainSliders: [
    ['nrLuma', 'Grain / noise reduction', 0, 100, 1, 0],
    ['nrColor', 'Color noise reduction', 0, 100, 1, 0],
    ['grainAmount', 'Add film grain', 0, 100, 1, 0],
    ['grainSize', 'Grain size', 0.5, 3, 0.1, 1.2],
  ],
  detailSliders: [
    ['sharpen', 'Sharpen', 0, 100, 1, 0],
    ['sharpenRadius', 'Sharpen radius', 0.5, 3, 0.1, 1],
  ],
  effectSliders: [
    ['clarity', 'Clarity (local contrast)', -100, 100, 1, 0],
    ['halation', 'Halation (red highlight glow)', 0, 100, 1, 0],
    ['fade', 'Fade (lifted blacks)', 0, 100, 1, 0],
  ],
  levelSliders: [
    ['clipShadows', 'Shadow clipping %', 0, 2, 0.01, 0.1],
    ['clipHighlights', 'Highlight clipping %', 0, 2, 0.01, 0.1],
    ['analysisInset', 'Ignore border %', 0, 20, 1, 4],
  ],
};
const sliderEls = {};
for (const [box, list] of Object.entries(SLIDERS)) {
  for (const [path, label, min, max, step, def] of list) {
    const wrap = document.createElement('div');
    wrap.className = 'slider';
    wrap.innerHTML = `<div class="sl-top"><span>${label}</span><span class="sl-val"></span></div><input type="range" min="${min}" max="${max}" step="${step}" />`;
    const input = wrap.querySelector('input');
    const val = wrap.querySelector('.sl-val');
    const fmt = (v) => (step < 1 ? Number(v).toFixed(step < 0.1 ? 2 : 1) : String(Math.round(v)));
    input.addEventListener('input', () => {
      const f = curFrame();
      if (!f) return;
      setPath(f.settings, path, Number(input.value));
      val.textContent = fmt(input.value);
      onSettingsChanged();
    });
    input.addEventListener('change', commit);
    wrap.addEventListener('dblclick', () => {
      const f = curFrame();
      if (!f) return;
      setPath(f.settings, path, def);
      input.value = def;
      val.textContent = fmt(def);
      onSettingsChanged();
      commit();
    });
    $(box).appendChild(wrap);
    sliderEls[path] = { input, val, fmt };
  }
}
// HSL mixer: 3 tabs x 8 colour bands
const BAND_NAMES = ['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta'];
const BAND_COLORS = ['#e2453c', '#ef8a35', '#e9d23b', '#4fbf4a', '#3fc6c6', '#3f6fe0', '#8a4fd8', '#d54fb0'];
state.hslTab = 'hue';
for (const kind of ['hue', 'sat', 'lum']) {
  BAND_NAMES.forEach((nm, i) => {
    const path = `hsl.${kind}.${i}`;
    const wrap = document.createElement('div');
    wrap.className = 'slider';
    wrap.dataset.hsl = kind;
    wrap.innerHTML = `<div class="sl-top"><span><span class="dot" style="background:${BAND_COLORS[i]}"></span>${nm}</span><span class="sl-val"></span></div><input type="range" min="-100" max="100" step="1" />`;
    const input = wrap.querySelector('input'), val = wrap.querySelector('.sl-val');
    const fmt = (v) => String(Math.round(v));
    input.addEventListener('input', () => {
      const f = curFrame();
      if (!f) return;
      ensureNew(f.settings);
      setPath(f.settings, path, Number(input.value));
      val.textContent = fmt(input.value);
      render();
    });
    input.addEventListener('change', commit);
    wrap.addEventListener('dblclick', () => { const f = curFrame(); if (!f) return; ensureNew(f.settings); setPath(f.settings, path, 0); input.value = 0; val.textContent = '0'; render(); commit(); });
    $('hslSliders').appendChild(wrap);
    sliderEls[path] = { input, val, fmt };
  });
}
function showHslTab() {
  document.querySelectorAll('#hslSliders .slider').forEach((el) => el.classList.toggle('hidden', el.dataset.hsl !== state.hslTab));
  document.querySelectorAll('#hslTab button').forEach((b) => b.classList.toggle('active', b.dataset.k === state.hslTab));
}
document.querySelectorAll('#hslTab button').forEach((b) => b.addEventListener('click', () => { state.hslTab = b.dataset.k; showHslTab(); }));
showHslTab();

// Settings saved before the pro tools existed get the new defaults.
function ensureNew(s) {
  const d = defaultSettings(s.stock);
  for (const k of ['neutralize', 'look', 'lookStrength', 'hsl', 'curves', 'nrLuma', 'nrColor', 'clarity', 'halation', 'grainAmount', 'grainSize', 'fade', 'labModel', 'preSat', 'wbPreset', 'ctone', 'wheels'])
    if (s[k] === undefined) s[k] = JSON.parse(JSON.stringify(d[k]));
  return s;
}

// Colour by tone (shadows / midtones / highlights)
state.ctTab = 'sh';
for (const zone of ['sh', 'mid', 'hl']) {
  [['Cyan ↔ Red', '#e2453c'], ['Magenta ↔ Green', '#4fbf4a'], ['Yellow ↔ Blue', '#3f6fe0']].forEach(([nm, col], i) => {
    const path = `ctone.${zone}.${i}`;
    const wrap = document.createElement('div');
    wrap.className = 'slider';
    wrap.dataset.ct = zone;
    wrap.innerHTML = `<div class="sl-top"><span><span class="dot" style="background:${col}"></span>${nm}</span><span class="sl-val"></span></div><input type="range" min="-100" max="100" step="1" />`;
    const input = wrap.querySelector('input'), val = wrap.querySelector('.sl-val');
    const fmt = (v) => String(Math.round(v));
    input.addEventListener('input', () => { const f = curFrame(); if (!f) return; ensureNew(f.settings); setPath(f.settings, path, Number(input.value)); val.textContent = fmt(input.value); render(); });
    input.addEventListener('change', commit);
    wrap.addEventListener('dblclick', () => { const f = curFrame(); if (!f) return; ensureNew(f.settings); setPath(f.settings, path, 0); input.value = 0; val.textContent = '0'; render(); commit(); });
    $('ctSliders').appendChild(wrap);
    sliderEls[path] = { input, val, fmt };
  });
}
function showCtTab() {
  document.querySelectorAll('#ctSliders .slider').forEach((el) => el.classList.toggle('hidden', el.dataset.ct !== state.ctTab));
  document.querySelectorAll('#ctTab button').forEach((b) => b.classList.toggle('active', b.dataset.k === state.ctTab));
}
document.querySelectorAll('#ctTab button').forEach((b) => b.addEventListener('click', () => { state.ctTab = b.dataset.k; showCtTab(); }));
showCtTab();

for (const [id, key] of [['labSel', 'labModel'], ['wbPresetSel', 'wbPreset']]) {
  $(id).addEventListener('change', () => { const f = curFrame(); if (!f) return; ensureNew(f.settings)[key] = $(id).value; commit(); render(); });
}
function toggleCompare(on) {
  state.compare = on ?? !state.compare;
  $('btnCompare').classList.toggle('active', state.compare);
  if (state.compare && state.tool !== 'adjust') setTool('adjust');
  $('overlay').style.cursor = state.compare && state.tool === 'adjust' ? 'ew-resize' : 'default';
  render();
}
$('btnCompare').addEventListener('click', () => toggleCompare());
$('btnRestore').addEventListener('click', () => {
  const f = curFrame();
  if (!f) return;
  const keep = { rot: f.settings.rot, flip: f.settings.flip, crop: f.settings.crop, strokes: f.settings.strokes };
  f.settings = { ...applyStock(ensureNew(f.settings), stockById('restore')), ...keep };
  f.settings.dust = { enabled: true, sensitivity: 65, size: 6, mode: 'both' };
  f.settings.nrLuma = 15;
  commit(); syncUI(); render();
  toast('Restore mode: colour and contrast rebuilt, dust & scratches removed. Fine-tune with the sliders.');
});

// Film look select
{
  const sel = $('lookSel');
  sel.innerHTML = `<option value="auto">Match film stock</option>` + Object.entries(LOOKS).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join('');
  sel.addEventListener('change', () => { const f = curFrame(); if (!f) return; ensureNew(f.settings).look = sel.value; commit(); render(); });
}

// ---------------------------------------------------------------- tone curve editor
state.curveCh = 'rgb';
const cvs = $('curveCanvas');
let curveDrag = -1;
function curvePts() {
  const f = curFrame();
  if (!f) return [];
  const s = ensureNew(f.settings);
  return (s.curves[state.curveCh] ||= []);
}
function drawCurve() {
  const dpr = window.devicePixelRatio || 1;
  const W = Math.round(cvs.clientWidth * dpr) || 276, H = W;
  if (cvs.width !== W) { cvs.width = W; cvs.height = H; }
  const ctx = cvs.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = '#2a2622'; ctx.lineWidth = 1;
  for (let k = 1; k < 4; k++) { ctx.beginPath(); ctx.moveTo((W * k) / 4, 0); ctx.lineTo((W * k) / 4, H); ctx.moveTo(0, (H * k) / 4); ctx.lineTo(W, (H * k) / 4); ctx.stroke(); }
  ctx.strokeStyle = '#3a342e'; ctx.beginPath(); ctx.moveTo(0, H); ctx.lineTo(W, 0); ctx.stroke();
  const col = { rgb: '#ece6de', r: '#e2453c', g: '#4fbf4a', b: '#4f7fe8' }[state.curveCh];
  const pts = curvePts();
  const lut = P.curveLUT(pts);
  ctx.strokeStyle = col; ctx.lineWidth = 2 * dpr;
  ctx.beginPath();
  for (let x = 0; x <= W; x += 2) {
    const v = x / W;
    const y = lut ? lut[Math.round(v * 1023)] : v;
    x === 0 ? ctx.moveTo(x, H - y * H) : ctx.lineTo(x, H - y * H);
  }
  ctx.stroke();
  ctx.fillStyle = col;
  for (const [px, py] of pts) { ctx.beginPath(); ctx.arc(px * W, H - py * H, 5 * dpr, 0, Math.PI * 2); ctx.fill(); }
}
function cvPos(e) {
  const r = cvs.getBoundingClientRect();
  return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height))];
}
cvs.addEventListener('pointerdown', (e) => {
  if (!curFrame()) return;
  const [x, y] = cvPos(e);
  const pts = curvePts();
  curveDrag = pts.findIndex((p) => Math.abs(p[0] - x) < 0.04 && Math.abs(p[1] - y) < 0.04);
  if (curveDrag < 0) { pts.push([x, y]); pts.sort((a, b) => a[0] - b[0]); curveDrag = pts.findIndex((p) => p[0] === x); }
  try { cvs.setPointerCapture(e.pointerId); } catch {}
  drawCurve(); render();
});
cvs.addEventListener('pointermove', (e) => {
  if (curveDrag < 0) return;
  const pts = curvePts();
  const [x, y] = cvPos(e);
  const lo = curveDrag > 0 ? pts[curveDrag - 1][0] + 0.01 : 0, hi = curveDrag < pts.length - 1 ? pts[curveDrag + 1][0] - 0.01 : 1;
  pts[curveDrag] = [Math.min(hi, Math.max(lo, x)), y];
  drawCurve(); render();
});
cvs.addEventListener('pointerup', () => { if (curveDrag >= 0) { curveDrag = -1; commit(); } });
cvs.addEventListener('dblclick', (e) => {
  const [x, y] = cvPos(e);
  const pts = curvePts();
  const i = pts.findIndex((p) => Math.abs(p[0] - x) < 0.05 && Math.abs(p[1] - y) < 0.05);
  if (i >= 0) { pts.splice(i, 1); drawCurve(); render(); commit(); }
});
document.querySelectorAll('#curveCh button').forEach((b) => b.addEventListener('click', () => {
  state.curveCh = b.dataset.ch;
  document.querySelectorAll('#curveCh button').forEach((x) => x.classList.toggle('active', x === b));
  drawCurve();
}));
$('curveReset').addEventListener('click', () => { const f = curFrame(); if (!f) return; ensureNew(f.settings).curves[state.curveCh] = []; drawCurve(); render(); commit(); });
$('curveSec').addEventListener('toggle', drawCurve);

// brush size is a UI setting, not a frame setting
{
  const wrap = document.createElement('div');
  wrap.className = 'slider';
  wrap.innerHTML = `<div class="sl-top"><span>Heal brush size</span><span class="sl-val">${state.brush}</span></div><input type="range" min="3" max="80" step="1" value="${state.brush}" />`;
  const input = wrap.querySelector('input');
  input.addEventListener('input', () => { state.brush = Number(input.value); wrap.querySelector('.sl-val').textContent = input.value; drawOverlay(); });
  $('brushSliders').appendChild(wrap);
}

function syncUI() {
  const f = curFrame();
  const s = f ? ensureNew(f.settings) : defaultSettings(state.lastStock);
  for (const [path, el] of Object.entries(sliderEls)) {
    const v = getPath(s, path) ?? 0;
    el.input.value = v;
    el.val.textContent = el.fmt(v);
  }
  $('stockSel').value = s.stock;
  $('toneSel').value = s.tone;
  $('lookSel').value = s.look || 'auto';
  updateFlow();
  $('labSel').value = s.labModel || 'basic';
  $('wbPresetSel').value = s.wbPreset || 'neutral';
  drawCurve();
  document.querySelectorAll('#modeSeg button').forEach((b) => b.classList.toggle('active', b.dataset.mode === s.mode));
  document.querySelectorAll('#cmSeg button').forEach((b) => b.classList.toggle('active', b.dataset.cm === s.colorModel));
  $('colorModelRow').classList.toggle('hidden', s.mode !== 'color');
  $('baseRow').classList.toggle('hidden', s.mode !== 'color');
  $('autoLevelsRow').classList.toggle('hidden', s.mode !== 'slide');
  $('autoLevels').checked = s.autoLevels;
  $('colorSec').classList.toggle('hidden', s.mode === 'bw');
  $('headSec').classList.toggle('hidden', s.mode === 'bw');
  $('bwSec').classList.toggle('hidden', s.mode !== 'bw');
  $('toningSel').value = s.toning || '';
  $('dustOn').checked = !!s.dust?.enabled;
  $('dustMode').value = s.dust?.mode || 'dark';
  $('spotsOn').checked = !!s.dust?.spots;
  const sw = $('baseSwatch');
  sw.style.background = s.base ? `rgb(${s.base.map((v) => v >> 8).join(',')})` : '';
  const off = !f || !f.preview;
  document.querySelectorAll('#panel input, #panel select, #panel button').forEach((el) => (el.disabled = off));
  for (const id of ['btnImportLook', 'btnExportLooks']) $(id).disabled = false;
  if (typeof renderLooks === 'function' && $('looksGrid')) renderLooks();
  try { syncGrading(); } catch {}
  $('btnUndo').disabled = off || !f.history.length;
  $('btnRedo').disabled = off || !f.future.length;
}

// ---------------------------------------------------------------- history
function commit() {
  const f = curFrame();
  if (!f) return;
  const cur = JSON.stringify(f.settings);
  if (cur === f.committed) return;
  f.history.push(f.committed);
  if (f.history.length > 100) f.history.shift();
  f.future = [];
  f.committed = cur;
  $('btnUndo').disabled = false;
  $('btnRedo').disabled = true;
}
function undo() {
  const f = curFrame();
  if (!f || !f.history.length) return;
  f.future.push(JSON.stringify(f.settings));
  f.committed = f.history.pop();
  f.settings = JSON.parse(f.committed);
  syncUI(); render();
}
function redo() {
  const f = curFrame();
  if (!f || !f.future.length) return;
  f.history.push(JSON.stringify(f.settings));
  f.committed = f.future.pop();
  f.settings = JSON.parse(f.committed);
  syncUI(); render();
}

function onSettingsChanged() {
  render();
}

// ---------------------------------------------------------------- import
async function importFiles(files, stockId, opts = {}) {
  const list = [...files].filter((f) => IMG_EXT.test(f.name) || /^image\//.test(f.type));
  if (!list.length) { toast('No supported images found (TIFF, JPEG, PNG, BMP, WebP).', true); return; }
  const created = list.map((file) => {
    const settings = defaultSettings(stockId || state.lastStock);
    const fr = { id: ++frameSeq, name: file.name, blob: file, settings, committed: JSON.stringify(settings), history: [], future: [], cache: {}, preview: null, thumbUrl: '' };
    state.frames.push(fr);
    return fr;
  });
  renderStrip();
  if (state.cur < 0) selectFrame(state.frames.indexOf(created[0]));
  for (const fr of created) {
    busy(`Loading ${fr.name}…`);
    try {
      const r = await work({ type: 'preview', blob: fr.blob, maxSide: 1800 });
      fr.preview = r.preview;
      fr.fullW = r.fullW; fr.fullH = r.fullH; fr.bits = r.bits;
      // a scan of whole strips / a film holder: every picture becomes its own photo automatically
      // (frames the scanner already cut out one by one are never split again)
      const strip = opts.singleFrames ? null : detectFilmFrames(r.preview.data, r.preview.w, r.preview.h);
      if (strip && strip.confident && strip.frames.length >= 2) {
        splitIntoFrames(fr, r, strip);
        continue;
      }
      // find the picture inside film borders / holder and sample the film base from the border
      const det = P.detectFrame(r.preview.data, r.preview.w, r.preview.h, fr.settings.mode);
      if (det) {
        fr.settings.crop = det.crop;
        if (det.base && fr.settings.mode === 'color') fr.settings.base = det.base;
        fr.committed = JSON.stringify(fr.settings);
        const th = r.thumb, cx = Math.round(det.crop.x * th.w), cy = Math.round(det.crop.y * th.h);
        const tc = P.extract(th.data, th.w, th.h, 3, 0, false, det.crop);
        r.thumb = { data: tc.data, w: tc.w, h: tc.h };
      }
      // 35mm lying along a vertical holder: turn each picture upright (landscape) and un-mirror it
      // (the scanner sees the film from underneath). Tested on a CanoScan 8800F film holder.
      if (opts.turn && r.preview.h > r.preview.w * 1.2) {
        turnSettings(fr.settings, 1);
        flipSettings(fr.settings);
        fr.committed = JSON.stringify(fr.settings);
        const tt = P.extract(r.thumb.data, r.thumb.w, r.thumb.h, 3, 90, true, null);
        r.thumb = { data: tt.data, w: tt.w, h: tt.h };
      }
      fr.thumbUrl = quickThumb(r.thumb, fr.settings);
      if (fr === curFrame()) { syncUI(); render(); }
      renderStrip();
    } catch (e) {
      toast(`${fr.name}: ${e.message}`, true, 6000);
      removeFrame(state.frames.indexOf(fr));
    }
  }
  busy(null);
}

// One scanned file with several pictures -> one roll entry per picture. They share the scan
// (no extra memory); each one simply has its own crop, so every edit, export and restore works.
function splitIntoFrames(fr, r, strip) {
  const original = fr.name;
  const base = original.replace(/\.[^.]+$/, '');
  const idx = state.frames.indexOf(fr);
  const made = strip.frames.map((crop, k) => {
    const settings = k === 0 ? fr.settings : JSON.parse(JSON.stringify(fr.settings));
    settings.crop = { x: crop.x, y: crop.y, w: crop.w, h: crop.h };
    const f = k === 0 ? fr : { id: ++frameSeq, blob: fr.blob, settings, history: [], future: [], cache: {}, thumbUrl: '' };
    Object.assign(f, { name: `${base} · frame ${k + 1}`, preview: r.preview, fullW: r.fullW, fullH: r.fullH, bits: r.bits, sourceName: original });
    f.committed = JSON.stringify(f.settings);
    const tc = P.extract(r.thumb.data, r.thumb.w, r.thumb.h, 3, 0, false, settings.crop);
    try { f.thumbUrl = quickThumb({ data: tc.data, w: tc.w, h: tc.h }, f.settings); } catch {}
    return f;
  });
  state.frames.splice(idx, 1, ...made);
  if (state.cur === idx || state.cur < 0) state.cur = idx;
  renderStrip();
  if (made.includes(curFrame())) { syncUI(); render(); }
  toast(`Found ${made.length} frames on ${strip.strips} strip${strip.strips > 1 ? 's' : ''} in “${original}”${strip.blanks ? ` (skipped ${strip.blanks} blank)` : ''} — each picture is now its own photo. Press Convert whole roll to develop them all.`, false, 7000);
}

// Thumbnail of a frame exactly as it is cropped / rotated (frames cut from one strip scan included).
function frameThumb(o) {
  const s = o.settings;
  const ex = P.extract(o.preview.data, o.preview.w, o.preview.h, 3, s.rot || 0, !!s.flip, s.crop);
  const th = P.downscale(ex.data, ex.w, ex.h, 3, 65535, 200);
  return quickThumb(th, s);
}

// Converts the tiny worker thumbnail so the filmstrip shows positives immediately.
function quickThumb(th, settings) {
  const st = P.analyze(th.data, th.w, th.h, settings);
  const out = P.convert(th.data, th.w, th.h, { ...settings, sharpen: 0, grainAmount: 0, nrLuma: 0, nrColor: 0, _px: 0.1 }, st);
  const c = document.createElement('canvas');
  c.width = th.w; c.height = th.h;
  c.getContext('2d').putImageData(new ImageData(P.toRGBA8(out, th.w, th.h), th.w, th.h), 0, 0);
  return c.toDataURL('image/jpeg', 0.8);
}

function renderStrip() {
  const box = $('frames');
  box.innerHTML = '';
  state.frames.forEach((f, i) => {
    const d = document.createElement('div');
    d.className = 'frame' + (i === state.cur ? ' active' : '');
    d.innerHTML = `${f.thumbUrl ? `<img src="${f.thumbUrl}" alt="">` : '<div style="height:90px"></div>'}<div class="fname"></div><button class="fx" title="Remove from roll">✕</button>`;
    d.querySelector('.fname').textContent = f.name;
    d.addEventListener('click', () => selectFrame(i));
    d.querySelector('.fx').addEventListener('click', (e) => { e.stopPropagation(); removeFrame(i); });
    box.appendChild(d);
  });
  $('frameCount').textContent = state.frames.length;
  $('empty').classList.toggle('hidden', state.frames.length > 0);
}

function removeFrame(i) {
  if (i < 0) return;
  state.frames.splice(i, 1);
  if (state.cur >= state.frames.length) state.cur = state.frames.length - 1;
  else if (i < state.cur) state.cur--;
  renderStrip(); syncUI(); render();
}

function selectFrame(i) {
  if (i < 0 || i >= state.frames.length) return;
  if (state.tool === 'crop') setTool('adjust');
  if (state.cur !== i) state.zoom = 'fit';
  state.cur = i;
  renderStrip(); syncUI(); render();
}

// ---------------------------------------------------------------- processing cache
function prepare(f) {
  const s = f.settings, pv = f.preview, c = f.cache;
  const healKey = JSON.stringify([s.dust, s.strokes]);
  if (c.healKey !== healKey) {
    const r = P.heal(pv.data, pv.w, pv.h, s, 1);
    c.healed = r.rgb; c.mask = r.mask; c.healKey = healKey;
    c.exKey = c.fullKey = c.maskKey = null;
  }
  const geo = JSON.stringify([s.rot, s.flip, s.crop]);
  if (c.exKey !== healKey + geo) {
    c.ex = P.extract(c.healed, pv.w, pv.h, 3, s.rot, s.flip, s.crop);
    c.exKey = healKey + geo;
    c.statsKey = null;
  }
  const sk = c.exKey + JSON.stringify([s.mode, s.clipShadows, s.clipHighlights, s.analysisInset, s.base]);
  if (c.statsKey !== sk) { c.stats = P.analyze(c.ex.data, c.ex.w, c.ex.h, s); c.statsKey = sk; }
  return c;
}
function fullView(f, c) {
  const s = f.settings, pv = f.preview;
  const k = c.healKey + s.rot + s.flip;
  if (c.fullKey !== k) { c.full = P.extract(c.healed, pv.w, pv.h, 3, s.rot, s.flip, null); c.fullKey = k; }
  return c.full;
}
function rawView(f, useCrop) {
  const s = f.settings, pv = f.preview, c = f.cache;
  const k = JSON.stringify([s.rot, s.flip, useCrop ? s.crop : 0]);
  if (c.rawKey !== k) { c.raw = P.extract(pv.data, pv.w, pv.h, 3, s.rot, s.flip, useCrop ? s.crop : null); c.rawKey = k; }
  return c.raw;
}

// ---------------------------------------------------------------- render
let raf = 0, rafTimer = 0;
function render() {
  if (raf) return;
  const run = () => {
    if (!raf) return;
    cancelAnimationFrame(raf); clearTimeout(rafTimer);
    raf = 0;
    try { doRender(); } catch (e) { console.error(e); toast('Display error: ' + e.message, true); }
  };
  raf = requestAnimationFrame(run);
  rafTimer = setTimeout(run, 150); // fallback when the window isn't painting (background tab)
}
let thumbTimer = 0;
function doRender() {
  const f = curFrame();
  const view = $('view');
  if (!f || !f.preview) {
    view.width = view.height = 0;
    $('overlay').width = $('overlay').height = 0;
    $('info').textContent = f ? 'Loading…' : 'No image';
    drawHist(null);
    return;
  }
  const s = f.settings;
  const c = prepare(f);
  const full = state.tool === 'crop' || state.tool === 'base';
  let buf, rgba;
  if (state.tool === 'base') { buf = rawView(f, false); rgba = P.rawToRGBA8(buf.data, buf.w, buf.h); }
  else if (state.before) { buf = rawView(f, !full); rgba = P.rawToRGBA8(buf.data, buf.w, buf.h); }
  else if (awaitingConvert(s)) { buf = rawView(f, !full); rgba = P.rawToRGBA8(buf.data, buf.w, buf.h); }
  else {
    buf = full ? fullView(f, c) : c.ex;
    const out = P.convert(buf.data, buf.w, buf.h, { ...s, _px: f.preview.w / (f.fullW || f.preview.w) }, c.stats);
    rgba = P.toRGBA8(out, buf.w, buf.h);
    if (state.compare && !full) {
      // BEFORE = the plain scan conversion: no repairs, no look, no grading
      let raw = rawView(f, true);
      if (f.origPreview) {
        const k2 = 'orig' + JSON.stringify([s.rot, s.flip, s.crop]);
        if (f.cache.origKey !== k2) { f.cache.orig = P.extract(f.origPreview.data, f.origPreview.w, f.origPreview.h, 3, s.rot, s.flip, s.crop); f.cache.origKey = k2; }
        if (f.cache.orig.w === raw.w && f.cache.orig.h === raw.h) raw = f.cache.orig;
      }
      const plain = P.convert(raw.data, raw.w, raw.h, f.origPreview ? { ...s, _px: 1, grainAmount: 0, sharpen: 0, nrLuma: 0, nrColor: 0 } : plainSettings(s), c.stats);
      const pr = P.toRGBA8(plain, raw.w, raw.h);
      const sx = Math.round(state.split * buf.w);
      for (let y = 0; y < buf.h; y++) rgba.set(pr.subarray(y * buf.w * 4, (y * buf.w + sx) * 4), y * buf.w * 4);
    }
  }
  if (view.width !== buf.w || view.height !== buf.h) { view.width = buf.w; view.height = buf.h; }
  view.getContext('2d').putImageData(new ImageData(rgba, buf.w, buf.h), 0, 0);
  state.display = { w: buf.w, h: buf.h, full };
  layoutCanvas();
  drawHist(rgba);
  drawOverlay();
  $('info').textContent = `${f.name} · ${f.fullW}×${f.fullH} · ${f.bits}-bit · ${stockById(s.stock).name}`;
  if (!state.before && !full) {
    clearTimeout(thumbTimer);
    thumbTimer = setTimeout(() => updateThumb(f), 500);
  }
}

function plainSettings(s) {
  return {
    ...s, look: 'none', labModel: 'basic', preSat: 3, wbPreset: 'neutral', saturation: 0, vibrance: 0,
    hsl: { hue: Array(8).fill(0), sat: Array(8).fill(0), lum: Array(8).fill(0) }, curves: { rgb: [], r: [], g: [], b: [] },
    ctone: { sh: [0, 0, 0], mid: [0, 0, 0], hl: [0, 0, 0] }, grainAmount: 0, nrLuma: 0, nrColor: 0, clarity: 0, halation: 0,
    fade: 0, sharpen: 0, temp: 0, tint: 0, cyan: 0, magenta: 0, yellow: 0, wb: [0, 0, 0], exposure: 0, contrast: 0,
    highlights: 0, shadows: 0, whites: 0, blacks: 0, _px: 1,
  };
}
function updateThumb(f) {
  if (f !== curFrame()) return;
  const v = $('view');
  const t = document.createElement('canvas');
  const sc = 200 / Math.max(v.width, v.height);
  t.width = Math.round(v.width * sc); t.height = Math.round(v.height * sc);
  t.getContext('2d').drawImage(v, 0, 0, t.width, t.height);
  f.thumbUrl = t.toDataURL('image/jpeg', 0.8);
  const img = $('frames').children[state.cur]?.querySelector('img');
  if (img) img.src = f.thumbUrl;
}

// ---------------------------------------------------------------- zoom
// state.zoom = 'fit' or a number: screen pixels per pixel of the ORIGINAL scan (1 = 100%, 1:1).
// The quick preview is stretched while you move; then the visible part is rendered from the
// full-resolution scan (same processing as export), so zooming shows every real detail.
const ZOOM_MAX = 8;
const fullScale = () => { const f = curFrame(); return f && f.preview ? (f.fullW || f.preview.w) / f.preview.w : 1; };
function fitZoom() {
  const d = state.display, viewer = $('viewer');
  if (!d) return 1;
  const pad = 24, dpr = window.devicePixelRatio || 1;
  const sc = Math.min((viewer.clientWidth - pad) / d.w, (viewer.clientHeight - pad) / d.h);
  return (sc * dpr) / fullScale();
}
const curZoom = () => (state.zoom === 'fit' ? fitZoom() : state.zoom);
function layoutCanvas() {
  const d = state.display;
  if (!d) return;
  const viewer = $('viewer'), box = $('canvasBox');
  const dpr = window.devicePixelRatio || 1;
  if (state.zoom !== 'fit' && state.zoom <= fitZoom() * 1.001) state.zoom = 'fit';
  let cw, ch;
  if (state.zoom === 'fit') {
    viewer.classList.add('fit');
    const pad = 24;
    const sc = Math.min((viewer.clientWidth - pad) / d.w, (viewer.clientHeight - pad) / d.h);
    cw = Math.max(1, Math.floor(d.w * sc)); ch = Math.max(1, Math.floor(d.h * sc));
  } else {
    viewer.classList.remove('fit');
    const k = (state.zoom * fullScale()) / dpr; // css px per preview px
    cw = Math.max(1, Math.round(d.w * k)); ch = Math.max(1, Math.round(d.h * k));
  }
  box.style.width = cw + 'px'; box.style.height = ch + 'px';
  const view = $('view');
  view.style.width = cw + 'px';
  view.style.height = ch + 'px';
  state.css = { w: cw, h: ch, dpr };
  positionOverlay();
  updateZoomLabel();
  updatePanCursor();
  scheduleDetail();
}
// The drawing layer only covers the visible part of the photo (a full-size layer at 800% would
// need gigabytes). Everything is drawn in photo coordinates, shifted by the visible offset.
function positionOverlay() {
  if (!state.css) return;
  const viewer = $('viewer'), box = $('canvasBox'), ov = $('overlay');
  const { w, h, dpr } = state.css;
  const x0 = Math.max(0, Math.floor(viewer.scrollLeft - box.offsetLeft)), y0 = Math.max(0, Math.floor(viewer.scrollTop - box.offsetTop));
  const x1 = Math.min(w, Math.ceil(viewer.scrollLeft - box.offsetLeft + viewer.clientWidth)), y1 = Math.min(h, Math.ceil(viewer.scrollTop - box.offsetTop + viewer.clientHeight));
  const vw = Math.max(1, x1 - x0), vh = Math.max(1, y1 - y0);
  ov.style.left = x0 + 'px'; ov.style.top = y0 + 'px';
  ov.style.width = vw + 'px'; ov.style.height = vh + 'px';
  if (ov.width !== Math.round(vw * dpr) || ov.height !== Math.round(vh * dpr)) { ov.width = Math.round(vw * dpr); ov.height = Math.round(vh * dpr); }
  state.ovOff = { x: x0, y: y0, w: vw, h: vh };
}
function updateZoomLabel() {
  const lbl = $('zoomLbl');
  if (!lbl) return;
  lbl.textContent = state.zoom === 'fit' ? 'Fit' : Math.round(state.zoom * 100) + '%';
  lbl.classList.toggle('active', state.zoom === 'fit');
  $('zoom100').classList.toggle('active', state.zoom !== 'fit' && Math.abs(state.zoom - 1) < 0.01);
}
// zoom so that the photo point under (cx, cy) on screen stays under it
function setZoom(z, cx, cy) {
  const f = curFrame();
  if (!f || !f.preview || !state.display) return;
  const viewer = $('viewer'), vr = viewer.getBoundingClientRect();
  if (cx == null) { cx = vr.left + vr.width / 2; cy = vr.top + vr.height / 2; }
  const r0 = $('view').getBoundingClientRect();
  const u = Math.min(1, Math.max(0, (cx - r0.left) / r0.width)), v = Math.min(1, Math.max(0, (cy - r0.top) / r0.height));
  state.zoom = z === 'fit' ? 'fit' : Math.min(ZOOM_MAX, Math.max(0.02, z));
  layoutCanvas();
  if (state.zoom !== 'fit') {
    const r1 = $('view').getBoundingClientRect();
    viewer.scrollLeft += r1.left + u * r1.width - cx;
    viewer.scrollTop += r1.top + v * r1.height - cy;
  }
  positionOverlay();
  drawOverlay();
  scheduleDetail();
}
const ZOOM_STEPS = [0.05, 0.0625, 0.0833, 0.1, 0.125, 0.167, 0.25, 0.333, 0.5, 0.667, 1, 1.5, 2, 3, 4, 6, 8];
function zoomStep(dir, cx, cy) {
  const cur = curZoom();
  const next = dir > 0 ? ZOOM_STEPS.find((s) => s > cur * 1.01) ?? ZOOM_MAX : [...ZOOM_STEPS].reverse().find((s) => s < cur / 1.01);
  setZoom(next == null || next <= fitZoom() * 1.001 ? 'fit' : next, cx, cy);
}
$('zoomIn').addEventListener('click', () => zoomStep(1));
$('zoomOut').addEventListener('click', () => zoomStep(-1));
$('zoomLbl').addEventListener('click', () => setZoom('fit'));
$('zoom100').addEventListener('click', () => setZoom(1));
$('viewer').addEventListener('wheel', (e) => {
  const f = curFrame();
  if (!f || !f.preview || !state.display) return;
  e.preventDefault();
  const dy = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
  const z = curZoom() * Math.exp(-Math.max(-300, Math.min(300, dy)) * 0.0018);
  setZoom(z <= fitZoom() * 1.001 ? 'fit' : z, e.clientX, e.clientY);
}, { passive: false });
$('viewer').addEventListener('scroll', () => { positionOverlay(); drawOverlay(); scheduleDetail(); });
// moving around: drag with the mouse when zoomed in (Adjust tool), or hold Space / use the middle button with any tool
let spaceDown = false, pan = null;
const canPan = (e) => state.zoom !== 'fit' && (spaceDown || e.button === 1 || (state.tool === 'adjust' && !state.compare));
$('overlay').addEventListener('pointerdown', (e) => {
  if (!canPan(e)) return;
  e.stopImmediatePropagation(); e.preventDefault();
  const viewer = $('viewer');
  pan = { x: e.clientX, y: e.clientY, sl: viewer.scrollLeft, st: viewer.scrollTop, id: e.pointerId };
  try { $('overlay').setPointerCapture(e.pointerId); } catch {}
  viewer.classList.add('panning');
}, { capture: true });
window.addEventListener('pointermove', (e) => {
  if (!pan) return;
  const viewer = $('viewer');
  viewer.scrollLeft = pan.sl - (e.clientX - pan.x);
  viewer.scrollTop = pan.st - (e.clientY - pan.y);
});
window.addEventListener('pointerup', () => { if (pan) { pan = null; $('viewer').classList.remove('panning'); } });
$('overlay').addEventListener('dblclick', (e) => {
  if (state.tool !== 'adjust') return;
  if (state.zoom === 'fit') setZoom(1, e.clientX, e.clientY); else setZoom('fit');
});
function updatePanCursor() { $('viewer').classList.toggle('pan', state.zoom !== 'fit' && (spaceDown || (state.tool === 'adjust' && !state.compare))); }
document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !/INPUT|SELECT|TEXTAREA|BUTTON/.test(e.target.tagName)) { if (!spaceDown) { spaceDown = true; updatePanCursor(); } e.preventDefault(); }
});
document.addEventListener('keyup', (e) => { if (e.code === 'Space') { spaceDown = false; updatePanCursor(); } });

// full-resolution detail of the visible area
let detailTimer = 0, detailBusy = false, detailAgain = false, detailSeq = 0;
function detailWanted() {
  const f = curFrame();
  if (!f || !f.preview || !state.display || !state.css || state.zoom === 'fit') return null;
  if (state.before || state.compare || state.display.full || awaitingConvert(f.settings)) return null;
  const dpr = state.css.dpr;
  // only worth it when the screen shows more pixels than the quick preview has
  if ((state.css.w * dpr) / state.display.w < 1.15) return null;
  const o = state.ovOff;
  if (!o) return null;
  return { f, rect: { u0: o.x / state.css.w, v0: o.y / state.css.h, u1: (o.x + o.w) / state.css.w, v1: (o.y + o.h) / state.css.h }, outW: Math.round(o.w * dpr), outH: Math.round(o.h * dpr), css: { ...o } };
}
function scheduleDetail() {
  const det = $('detail');
  const want = detailWanted();
  if (!want) { det.classList.add('hidden'); clearTimeout(detailTimer); return; }
  // keep the last sharp tile only if it still lines up; otherwise show the quick preview meanwhile
  if (det.dataset.key !== detailKey(want)) det.classList.add('hidden');
  clearTimeout(detailTimer);
  detailTimer = setTimeout(runDetail, 220);
}
const detailKey = (w) => JSON.stringify([w.rect, w.outW, w.outH, w.f.settings, state.css.w]);
async function runDetail() {
  if (detailBusy) { detailAgain = true; return; }
  const want = detailWanted();
  if (!want) return;
  const key = detailKey(want);
  const det = $('detail');
  if (det.dataset.key === key && !det.classList.contains('hidden')) return;
  detailBusy = true;
  const seq = ++detailSeq;
  const f = want.f;
  try {
    const c = prepare(f);
    const r = await work({
      type: 'region', blob: f.blob, settings: JSON.parse(JSON.stringify(f.settings)), stats: c.stats, luts: lutsFor(f.settings),
      previewW: f.preview.w, rect: want.rect, outW: want.outW, outH: want.outH,
    });
    if (seq === detailSeq && curFrame() === f && detailKey(detailWanted() || want) === key) {
      det.width = r.w; det.height = r.h;
      det.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(r.rgba.buffer), r.w, r.h), 0, 0);
      Object.assign(det.style, { left: want.css.x + 'px', top: want.css.y + 'px', width: want.css.w + 'px', height: want.css.h + 'px' });
      det.dataset.key = key;
      det.classList.remove('hidden');
    }
  } catch (e) {
    console.warn('detail render failed', e);
  } finally {
    detailBusy = false;
    if (detailAgain) { detailAgain = false; scheduleDetail(); }
  }
}
window.addEventListener('resize', () => { layoutCanvas(); drawOverlay(); });

function drawHist(rgba) {
  const c = $('hist');
  const dpr = window.devicePixelRatio || 1;
  const W = c.clientWidth * dpr, H = c.clientHeight * dpr;
  if (c.width !== W) { c.width = W; c.height = H; }
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  if (!rgba) return;
  const bins = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  const step = Math.max(4, Math.floor(rgba.length / 4 / 200000) * 4);
  for (let i = 0; i < rgba.length; i += step) { bins[0][rgba[i]]++; bins[1][rgba[i + 1]]++; bins[2][rgba[i + 2]]++; }
  let mx = 1;
  for (const b of bins) for (let i = 2; i < 254; i++) mx = Math.max(mx, b[i]);
  ctx.globalCompositeOperation = 'lighter';
  const cols = ['rgba(230,70,60,.7)', 'rgba(80,200,90,.7)', 'rgba(70,120,240,.7)'];
  bins.forEach((b, k) => {
    ctx.fillStyle = cols[k];
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let i = 0; i < 256; i++) ctx.lineTo((i / 255) * W, H - Math.min(1, b[i] / mx) * (H - 4));
    ctx.lineTo(W, H);
    ctx.fill();
  });
  ctx.globalCompositeOperation = 'source-over';
}

// ---------------------------------------------------------------- overlay
let maskCanvas = null, maskCanvasKey = '';
function drawOverlay() {
  const ov = $('overlay');
  const ctx = ov.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ov.width, ov.height);
  const f = curFrame();
  if (!f || !f.preview || !state.css) return;
  const { w, h, dpr } = state.css;
  const off = state.ovOff || { x: 0, y: 0 };
  ctx.setTransform(dpr, 0, 0, dpr, -off.x * dpr, -off.y * dpr);
  const s = f.settings;

  if ($('showMask').checked && !state.display.full && f.cache.mask) {
    const key = f.cache.exKey;
    if (maskCanvasKey !== key) {
      const pv = f.preview;
      const m = P.extract(f.cache.mask, pv.w, pv.h, 1, s.rot, s.flip, s.crop);
      maskCanvas = document.createElement('canvas');
      maskCanvas.width = m.w; maskCanvas.height = m.h;
      const id = new ImageData(m.w, m.h);
      for (let i = 0; i < m.data.length; i++) if (m.data[i]) { id.data[i * 4] = 255; id.data[i * 4 + 1] = 40; id.data[i * 4 + 2] = 40; id.data[i * 4 + 3] = 220; }
      maskCanvas.getContext('2d').putImageData(id, 0, 0);
      maskCanvasKey = key;
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(maskCanvas, 0, 0, w, h);
  }

  if (state.tool === 'crop' && state.cropDraft) {
    const r = state.cropDraft;
    const x = r.x * w, y = r.y * h, rw = r.w * w, rh = r.h * h;
    ctx.fillStyle = 'rgba(0,0,0,.6)';
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.rect(x, y, rw, rh);
    ctx.fill('evenodd');
    ctx.strokeStyle = 'rgba(255,255,255,.35)';
    ctx.lineWidth = 1;
    for (let k = 1; k < 3; k++) {
      ctx.beginPath(); ctx.moveTo(x + (rw * k) / 3, y); ctx.lineTo(x + (rw * k) / 3, y + rh); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x, y + (rh * k) / 3); ctx.lineTo(x + rw, y + (rh * k) / 3); ctx.stroke();
    }
    ctx.strokeStyle = '#f2c47a';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, rw, rh);
    ctx.fillStyle = '#f2c47a';
    for (const [hx, hy] of handlePoints(r, w, h)) ctx.fillRect(hx - 4, hy - 4, 8, 8);
  }

  if (state.compare && !state.display.full && !state.before) {
    const sx = state.split * w;
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, h); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(sx, h / 2, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#121110'; ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center'; ctx.fillText('⇔', sx, h / 2 + 4);
    ctx.font = 'bold 12px system-ui';
    const tag = (txt, x, align) => { ctx.textAlign = align; ctx.fillStyle = 'rgba(0,0,0,.6)'; const tw = ctx.measureText(txt).width + 12; ctx.fillRect(align === 'left' ? x : x - tw, 8, tw, 20); ctx.fillStyle = '#fff'; ctx.fillText(txt, align === 'left' ? x + 6 : x - 6, 22); };
    if (sx > 70) tag('BEFORE', 8, 'left');
    if (w - sx > 70) tag('AFTER', w - 8, 'right');
    ctx.textAlign = 'left';
  }
  if (state.tool === 'line' && state.lineStart && state.lineEnd) {
    ctx.strokeStyle = 'rgba(242,196,122,.8)'; ctx.lineWidth = state.brush * 2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(state.lineStart.x, state.lineStart.y); ctx.lineTo(state.lineEnd.x, state.lineEnd.y); ctx.stroke();
    ctx.lineCap = 'butt';
  }
  if (state.tool === 'clone' && state.cloneSrc) {
    const cx = state.pointer && state.cloneOff && drag?.mode === 'clone' ? state.pointer.x + state.cloneOff.du * w : state.cloneSrc.u * w;
    const cy = state.pointer && state.cloneOff && drag?.mode === 'clone' ? state.pointer.y + state.cloneOff.dv * h : state.cloneSrc.v * h;
    ctx.strokeStyle = '#6fd3ff'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(cx, cy, state.brush, 0, Math.PI * 2); ctx.moveTo(cx - 6, cy); ctx.lineTo(cx + 6, cy); ctx.moveTo(cx, cy - 6); ctx.lineTo(cx, cy + 6); ctx.stroke();
  }
  if (REPAIR.includes(state.tool) && !state.display.full) {
    // existing spots
    ctx.strokeStyle = 'rgba(242,196,122,.55)';
    ctx.lineWidth = 1;
    const pv = f.preview;
    for (const st of s.strokes || []) {
      const [ou, ovv] = P.sourceToOrient(st.x, st.y, s.rot, s.flip);
      const u = (ou - s.crop.x) / s.crop.w, v = (ovv - s.crop.y) / s.crop.h;
      if (u < -0.05 || u > 1.05 || v < -0.05 || v > 1.05) continue;
      const rr = (st.r * pv.w * w) / state.display.w;
      ctx.beginPath(); ctx.arc(u * w, v * h, rr, 0, Math.PI * 2); ctx.stroke();
    }
    for (const st of state.liveStroke || []) {
      ctx.fillStyle = 'rgba(242,196,122,.35)';
      ctx.beginPath(); ctx.arc(st.cx, st.cy, state.brush, 0, Math.PI * 2); ctx.fill();
    }
    if (state.pointer) {
      ctx.strokeStyle = '#fff';
      ctx.beginPath(); ctx.arc(state.pointer.x, state.pointer.y, state.brush, 0, Math.PI * 2); ctx.stroke();
    }
  }
}

function handlePoints(r, w, h) {
  const x = r.x * w, y = r.y * h, x2 = (r.x + r.w) * w, y2 = (r.y + r.h) * h, mx = (x + x2) / 2, my = (y + y2) / 2;
  return [[x, y, 'nw'], [mx, y, 'n'], [x2, y, 'ne'], [x2, my, 'e'], [x2, y2, 'se'], [mx, y2, 's'], [x, y2, 'sw'], [x, my, 'w']];
}

// ---------------------------------------------------------------- tools
const REPAIR = ['heal', 'clone', 'line'];
state.split = 0.5;
const HINTS = {
  adjust: '',
  crop: 'Drag to crop off the film border & holder · then press Convert (or Enter)',
  base: 'Click on clear, unexposed film (the orange border between frames)',
  neutral: 'Click something that should be neutral grey or white',
  heal: 'Paint over spots, dust and hairs — filled from matching texture nearby',
  clone: 'Alt+click to choose the source, then paint to copy it exactly',
  line: 'Drag along a scratch or hair, from one end to the other',
};
function setTool(t) {
  const f = curFrame();
  if (t !== 'adjust' && (!f || !f.preview)) return;
  if (t === 'neutral' && f.settings.mode !== 'color') { toast('The white balance picker is for colour film.'); return; }
  state.tool = t;
  if (t === 'crop') state.cropDraft = { ...f.settings.crop };
  document.querySelectorAll('#tools [data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
  $('cropBar').classList.toggle('hidden', t !== 'crop');
  $('toolHint').textContent = HINTS[t] || '';
  updateFlow();
  $('overlay').style.cursor = t === 'adjust' ? (state.compare ? 'ew-resize' : 'default') : REPAIR.includes(t) ? 'none' : 'crosshair';
  render();
  setTimeout(layoutCanvas, 0);
}
document.querySelectorAll('#tools [data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
$('btnPickBase').addEventListener('click', () => setTool('base'));
$('btnWB').addEventListener('click', () => setTool('neutral'));
$('btnHeal').addEventListener('click', () => setTool('heal'));

function evNorm(e) {
  // photo coordinates (the drawing layer may only cover the visible part when zoomed)
  const r = $('view').getBoundingClientRect();
  return { u: (e.clientX - r.left) / r.width, v: (e.clientY - r.top) / r.height, x: e.clientX - r.left, y: e.clientY - r.top };
}

function sampleAvg(data, w, h, px, py, rad) {
  const acc = [0, 0, 0];
  let n = 0;
  for (let y = Math.max(0, py - rad); y <= Math.min(h - 1, py + rad); y++)
    for (let x = Math.max(0, px - rad); x <= Math.min(w - 1, px + rad); x++) {
      const p = (y * w + x) * 3;
      acc[0] += data[p]; acc[1] += data[p + 1]; acc[2] += data[p + 2]; n++;
    }
  return acc.map((v) => Math.round(v / Math.max(1, n)));
}

const ov = $('overlay');
let drag = null;
ov.addEventListener('pointerdown', (e) => {
  const f = curFrame();
  if (!f || !f.preview) return;
  const s = f.settings;
  const p = evNorm(e);
  try { ov.setPointerCapture(e.pointerId); } catch {}
  if (state.tool === 'base') {
    const [sx, sy] = P.orientToSource(p.u, p.v, s.rot, s.flip);
    const pv = f.preview;
    s.base = sampleAvg(pv.data, pv.w, pv.h, Math.round(sx * (pv.w - 1)), Math.round(sy * (pv.h - 1)), 4);
    if (s.mode === 'color' && s.colorModel === 'auto') s.colorModel = 'smart';
    commit(); syncUI(); setTool('adjust');
    toast('Film base sampled — the conversion now removes exactly this orange mask.');
  } else if (state.tool === 'neutral') {
    const c = f.cache;
    const ex = c.ex;
    const raw = sampleAvg(ex.data, ex.w, ex.h, Math.round(p.u * (ex.w - 1)), Math.round(p.v * (ex.h - 1)), 3);
    const neutral = { ...s, wb: [0, 0, 0], temp: 0, tint: 0, cyan: 0, magenta: 0, yellow: 0, exposure: 0, tone: 'linear', contrast: 0, shadows: 0, highlights: 0, blacks: 0, whites: 0 };
    const luts = P.buildLUTs(neutral, c.stats);
    // use unclamped approximation: sample LUT values (tone linear => identity within 0..1)
    const vals = [luts[0][raw[0]], luts[1][raw[1]], luts[2][raw[2]]];
    const m = (vals[0] + vals[1] + vals[2]) / 3;
    s.wb = vals.map((v) => m - v);
    s.temp = 0; s.tint = 0;
    commit(); syncUI(); render(); setTool('adjust');
    toast('White balance set.');
  } else if (state.tool === 'crop') {
    const d = state.cropDraft;
    const { w, h } = state.css;
    let mode = 'new';
    for (const [hx, hy, name] of handlePoints(d, w, h)) if (Math.abs(hx - p.x) < 10 && Math.abs(hy - p.y) < 10) mode = name;
    const isFull = d.w > 0.98 && d.h > 0.98;
    if (mode === 'new' && !isFull && p.u > d.x && p.u < d.x + d.w && p.v > d.y && p.v < d.y + d.h) mode = 'move';
    drag = { mode, start: p, rect: { ...d } };
  } else if (state.tool === 'heal') {
    state.liveStroke = [];
    addHealPoint(p);
    drag = { mode: 'heal' };
  } else if (state.tool === 'clone') {
    if (e.altKey || !state.cloneSrc) {
      if (!e.altKey) { toast('Hold Alt and click the clean area to copy from first.'); return; }
      state.cloneSrc = { u: p.u, v: p.v };
      toast('Clone source set — now paint over the damage.');
      drawOverlay();
      return;
    }
    state.liveStroke = [];
    state.cloneOff = { du: state.cloneSrc.u - p.u, dv: state.cloneSrc.v - p.v };
    addHealPoint(p);
    drag = { mode: 'clone' };
  } else if (state.tool === 'line') {
    state.lineStart = p; state.lineEnd = p;
    drag = { mode: 'line' };
  } else if (state.tool === 'adjust' && state.compare) {
    state.split = Math.min(1, Math.max(0, p.u));
    drag = { mode: 'split' };
    render();
  }
});
ov.addEventListener('pointermove', (e) => {
  const p = evNorm(e);
  state.pointer = p;
  if (REPAIR.includes(state.tool)) {
    if (drag?.mode === 'heal' || drag?.mode === 'clone') addHealPoint(p);
    if (drag?.mode === 'line') state.lineEnd = p;
    drawOverlay();
    return;
  }
  if (drag?.mode === 'split') { state.split = Math.min(1, Math.max(0, p.u)); render(); return; }
  if (!drag || state.tool !== 'crop') return;
  const r = { ...drag.rect };
  const du = p.u - drag.start.u, dv = p.v - drag.start.v;
  const m = drag.mode;
  if (m === 'move') {
    r.x = Math.min(1 - r.w, Math.max(0, r.x + du));
    r.y = Math.min(1 - r.h, Math.max(0, r.y + dv));
  } else if (m === 'new') {
    r.x = Math.min(drag.start.u, p.u); r.y = Math.min(drag.start.v, p.v);
    r.w = Math.abs(du); r.h = Math.abs(dv);
  } else {
    let x1 = r.x, y1 = r.y, x2 = r.x + r.w, y2 = r.y + r.h;
    if (m.includes('w')) x1 += du;
    if (m.includes('e')) x2 += du;
    if (m.includes('n')) y1 += dv;
    if (m.includes('s')) y2 += dv;
    r.x = Math.min(x1, x2); r.w = Math.abs(x2 - x1); r.y = Math.min(y1, y2); r.h = Math.abs(y2 - y1);
  }
  const ar = Number($('aspectSel').value);
  if (ar > 0 && m !== 'move') {
    const W = state.display.w, H = state.display.h;
    const wantH = (r.w * W) / ar / H;
    if (m === 'n' || m === 's') {
      r.w = (r.h * H * ar) / W;
    } else {
      if (m.includes('n') || (m === 'new' && p.v < drag.start.v)) r.y = r.y + r.h - wantH;
      r.h = wantH;
    }
  }
  r.x = Math.max(0, r.x); r.y = Math.max(0, r.y);
  r.w = Math.min(1 - r.x, Math.max(0.02, r.w)); r.h = Math.min(1 - r.y, Math.max(0.02, r.h));
  state.cropDraft = r;
  drawOverlay();
});
ov.addEventListener('pointerup', () => {
  if (drag?.mode === 'heal') finishHeal('heal');
  if (drag?.mode === 'clone') finishHeal('clone');
  if (drag?.mode === 'line') {
    const a = state.lineStart, b = state.lineEnd;
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.ceil(dist / Math.max(1, state.brush * 0.35)));
    state.liveStroke = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      state.liveStroke.push({ cx: a.x + (b.x - a.x) * t, cy: a.y + (b.y - a.y) * t, u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t });
    }
    state.lineStart = state.lineEnd = null;
    finishHeal('line');
  }
  drag = null;
});
ov.addEventListener('pointerleave', () => { state.pointer = null; drawOverlay(); });

let strokeGroup = 0;
function addHealPoint(p) {
  const f = curFrame();
  const last = state.liveStroke[state.liveStroke.length - 1];
  if (last && Math.hypot(last.cx - p.x, last.cy - p.y) < state.brush * 0.4) return;
  state.liveStroke.push({ cx: p.x, cy: p.y, u: p.u, v: p.v });
}
function toSource(s, u, v) {
  const ou = s.crop.x + u * s.crop.w, ovv = s.crop.y + v * s.crop.h;
  return P.orientToSource(ou, ovv, s.rot, s.flip);
}
function finishHeal(kind = 'heal') {
  const f = curFrame();
  const s = f.settings;
  const pv = f.preview;
  const g = ++strokeGroup;
  const rNorm = (state.brush * (state.display.w / state.css.w)) / pv.w;
  s.strokes = s.strokes || [];
  for (const st of state.liveStroke) {
    const [x, y] = toSource(s, st.u, st.v);
    const o = { x: +x.toFixed(5), y: +y.toFixed(5), r: +rNorm.toFixed(5), g, k: kind };
    if (kind === 'clone') {
      const [sx, sy] = toSource(s, st.u + state.cloneOff.du, st.v + state.cloneOff.dv);
      o.dx = +(sx - x).toFixed(5); o.dy = +(sy - y).toFixed(5);
    }
    s.strokes.push(o);
  }
  state.liveStroke = [];
  commit();
  render();
}
$('btnUndoStroke').addEventListener('click', () => {
  const s = curFrame()?.settings;
  if (!s?.strokes?.length) return;
  const g = s.strokes[s.strokes.length - 1].g;
  s.strokes = s.strokes.filter((x) => x.g !== g);
  commit(); render();
});
$('btnClearStrokes').addEventListener('click', () => {
  const s = curFrame()?.settings;
  if (!s) return;
  s.strokes = [];
  commit(); render();
});

// crop bar
$('cropApply').addEventListener('click', applyCrop);
$('cropCancel').addEventListener('click', () => setTool('adjust'));
$('cropAuto').addEventListener('click', () => {
  const f = curFrame();
  if (!f) return;
  const full = rawView(f, false);
  const det = P.detectFrame(full.data, full.w, full.h, f.settings.mode);
  if (!det) { toast('No film border found — drag to crop by hand.'); return; }
  state.cropDraft = det.crop;
  if (det.base && f.settings.mode === 'color') f.settings.base = det.base;
  drawOverlay();
});
$('cropReset').addEventListener('click', () => { state.cropDraft = { x: 0, y: 0, w: 1, h: 1 }; drawOverlay(); });
function applyCrop() {
  const f = curFrame();
  f.settings.crop = { ...state.cropDraft };
  commit();
  setTool('adjust');
}

// geometry
function turnSettings(s, dir) {
  const c = s.crop;
  if (dir > 0) { s.rot = (s.rot + 90) % 360; s.crop = { x: 1 - (c.y + c.h), y: c.x, w: c.h, h: c.w }; }
  else { s.rot = (s.rot + 270) % 360; s.crop = { x: c.y, y: 1 - (c.x + c.w), w: c.h, h: c.w }; }
}
function flipSettings(s) {
  const c = s.crop;
  s.flip = !s.flip;
  s.crop = s.rot % 180 === 0 ? { ...c, x: 1 - (c.x + c.w) } : { ...c, y: 1 - (c.y + c.h) };
}
function rotate(dir) {
  const f = curFrame();
  if (!f) return;
  const s = f.settings;
  turnSettings(s, dir);
  if (state.cropDraft) state.cropDraft = { ...s.crop };
  commit(); render();
}
$('btnRotL').addEventListener('click', () => rotate(-1));
$('btnRotR').addEventListener('click', () => rotate(1));
$('btnFlip').addEventListener('click', () => {
  const f = curFrame();
  if (!f) return;
  flipSettings(f.settings);
  if (state.cropDraft) state.cropDraft = { ...s.crop };
  commit(); render();
});
const beforeBtn = $('btnBefore');
beforeBtn.addEventListener('pointerdown', () => { state.before = true; render(); });
['pointerup', 'pointerleave'].forEach((ev) => beforeBtn.addEventListener(ev, () => { if (state.before) { state.before = false; render(); } }));

// ---------------------------------------------------------------- panel controls
$('stockSel').addEventListener('change', (e) => {
  const f = curFrame();
  if (!f) return;
  f.settings = applyStock(f.settings, stockById(e.target.value));
  state.lastStock = e.target.value;
  localStorage.setItem('filmlab.stock', state.lastStock);
  commit(); syncUI(); render();
});
document.querySelectorAll('#modeSeg button').forEach((b) =>
  b.addEventListener('click', () => {
    const f = curFrame();
    if (!f || f.settings.mode === b.dataset.mode) return;
    const id = { color: 'generic-color', bw: 'generic-bw', slide: 'generic-slide' }[b.dataset.mode];
    // these buttons say what the FILE is, so reset the file type before applying
    f.settings.input = b.dataset.mode === 'slide' ? 'slide' : 'negative';
    f.settings = applyStock(f.settings, stockById(id));
    commit(); syncUI(); render();
  })
);
document.querySelectorAll('#cmSeg button').forEach((b) =>
  b.addEventListener('click', () => {
    const f = curFrame();
    if (!f) return;
    const s = f.settings;
    if (b.dataset.cm === 'base' && !s.base) {
      const full = rawView(f, false);
      s.base = P.estimateBase(full.data, full.w, full.h);
      toast('Film base estimated automatically — use “Pick” on the film border for best accuracy.');
    }
    s.colorModel = b.dataset.cm;
    commit(); syncUI(); render();
  })
);
$('toneSel').addEventListener('change', (e) => { const f = curFrame(); if (!f) return; f.settings.tone = e.target.value; commit(); render(); });
$('toningSel').addEventListener('change', (e) => { const f = curFrame(); if (!f) return; f.settings.toning = e.target.value; commit(); render(); });
$('autoLevels').addEventListener('change', (e) => { const f = curFrame(); if (!f) return; f.settings.autoLevels = e.target.checked; commit(); render(); });
$('dustOn').addEventListener('change', (e) => {
  const f = curFrame();
  if (!f) return;
  f.settings.dust.enabled = e.target.checked;
  commit();
  busy('Finding dust…');
  setTimeout(() => { render(); setTimeout(() => busy(null), 300); }, 20);
});
$('spotsOn').addEventListener('change', (e) => { const f = curFrame(); if (!f) return; f.settings.dust.spots = e.target.checked; commit(); busy('Finding water spots…'); setTimeout(() => { render(); setTimeout(() => busy(null), 300); }, 20); });
$('dustMode').addEventListener('change', (e) => { const f = curFrame(); if (!f) return; f.settings.dust.mode = e.target.value; commit(); render(); });
$('showMask').addEventListener('change', () => { if ($('showMask').checked && curFrame() && !curFrame().settings.dust.enabled && !curFrame().settings.strokes?.length) toast('Turn on “Auto remove dust & scratches” first.'); drawOverlay(); });
$('btnWBReset').addEventListener('click', () => { const f = curFrame(); if (!f) return; f.settings.wb = [0, 0, 0]; commit(); render(); });
$('btnReset').addEventListener('click', () => {
  const f = curFrame();
  if (!f) return;
  f.settings = defaultSettings(f.settings.stock);
  commit(); syncUI(); render();
});
$('btnUndo').addEventListener('click', undo);
$('btnRedo').addEventListener('click', redo);

// copy / paste / sync — colour look only, never geometry or dust spots
const LOOK_KEYS = ['labModel', 'preSat', 'wbPreset', 'ctone', 'neutralize', 'look', 'lookStrength', 'hsl', 'curves', 'nrLuma', 'nrColor', 'clarity', 'halation', 'grainAmount', 'grainSize', 'fade', 'stock', 'mode', 'tone', 'gamma', 'colorModel', 'base', 'wb', 'autoLevels', 'autoColor', 'clipShadows', 'clipHighlights', 'analysisInset', 'exposure', 'contrast', 'highlights', 'shadows', 'blacks', 'whites', 'temp', 'tint', 'cyan', 'magenta', 'yellow', 'saturation', 'vibrance', 'sharpen', 'sharpenRadius', 'dust', 'toning', 'wheels', 'lut', 'grade'];
const pickLook = (s) => JSON.parse(JSON.stringify(Object.fromEntries(LOOK_KEYS.map((k) => [k, s[k]]))));
function copySettings() { const f = curFrame(); if (!f) return; state.clipboard = pickLook(f.settings); toast('Settings copied.'); }
function pasteSettings() {
  const f = curFrame();
  if (!f || !state.clipboard) return;
  Object.assign(f.settings, JSON.parse(JSON.stringify(state.clipboard)));
  commit(); syncUI(); render();
  toast('Settings pasted.');
}
$('btnCopy').addEventListener('click', copySettings);
$('btnPaste').addEventListener('click', pasteSettings);
$('btnSyncAll').addEventListener('click', () => {
  const f = curFrame();
  if (!f) return;
  const look = pickLook(f.settings);
  for (const o of state.frames) {
    if (o === f) continue;
    Object.assign(o.settings, JSON.parse(JSON.stringify(look)));
    o.committed = JSON.stringify(o.settings);
    if (o.preview) o.thumbUrl = '';
  }
  // refresh thumbnails in background
  (async () => {
    for (const o of state.frames) {
      if (o === f || !o.preview) continue;
      o.thumbUrl = frameThumb(o);
    }
    renderStrip();
  })();
  toast(`Synced look to ${state.frames.length - 1} other frame(s).`);
});

// ---------------------------------------------------------------- My Looks (your own presets)
// A look stores only the creative part of an edit (colour, tone, curves, HSL, grain…), never the
// negative-conversion data (film base, crop, dust), so it drops cleanly onto any frame: 35mm, 120,
// large format, any film stock.
const PORTABLE_KEYS = ['look', 'lookStrength', 'labModel', 'preSat', 'wbPreset', 'ctone', 'neutralize', 'hsl', 'curves',
  'nrLuma', 'nrColor', 'clarity', 'halation', 'grainAmount', 'grainSize', 'fade', 'contrast', 'highlights', 'shadows',
  'blacks', 'whites', 'temp', 'tint', 'cyan', 'magenta', 'yellow', 'saturation', 'vibrance', 'sharpen', 'sharpenRadius', 'toning', 'wheels', 'lut', 'grade'];
const LOOKS_KEY = 'filmlab.looks';
var myLooks = [];
try { myLooks = JSON.parse(localStorage.getItem(LOOKS_KEY) || '[]').filter((l) => l && l.name && l.settings); } catch { myLooks = []; }
const saveLooks = () => { try { localStorage.setItem(LOOKS_KEY, JSON.stringify(myLooks)); } catch { toast('Could not save looks (browser storage is full).', true); } };
const escHtml = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function portableLook(s) {
  const out = {};
  for (const k of PORTABLE_KEYS) if (s[k] !== undefined) out[k] = JSON.parse(JSON.stringify(s[k]));
  // 'auto' means "this frame's film stock look" — pin it so the look stays the same on other stocks
  if (!out.look || out.look === 'auto') out.look = s.mode === 'bw' ? 'none' : STOCK_LOOK[s.stock] || 'none';
  if (s.mode === 'bw') out.bw = true;
  return out;
}
function lookThumb() {
  const v = $('view');
  if (!v || !v.width) return '';
  const c = document.createElement('canvas');
  const sc = 180 / Math.max(v.width, v.height);
  c.width = Math.max(1, Math.round(v.width * sc)); c.height = Math.max(1, Math.round(v.height * sc));
  c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.75);
}
function renderLooks() {
  const g = $('looksGrid');
  g.innerHTML = '';
  const f = curFrame();
  (myLooks || []).forEach((l, i) => {
    const b = document.createElement('button');
    b.className = 'look-card' + (f && f.appliedLook === l.id ? ' applied' : '');
    b.title = `Apply “${l.name}”`;
    b.innerHTML = `${l.thumb ? `<img src="${l.thumb}" alt="">` : '<img alt="">'}<span>${escHtml(l.name)}</span><span class="look-del" title="Delete this look">✕</span>`;
    b.addEventListener('click', (e) => {
      if (e.target.classList.contains('look-del')) {
        if (!confirm(`Delete the look “${l.name}”?`)) return;
        myLooks.splice(i, 1); saveLooks(); renderLooks(); return;
      }
      applyMyLook(l);
    });
    g.appendChild(b);
  });
}
function applyLookTo(fr, l) {
  const s = fr.settings;
  const look = JSON.parse(JSON.stringify(l.settings));
  const bw = look.bw; delete look.bw;
  Object.assign(s, look);
  // a B&W look turns colour frames black & white without touching the negative conversion
  if (bw && s.mode !== 'bw') s.saturation = -100;
  fr.appliedLook = l.id;
}
function applyMyLook(l) {
  const f = curFrame();
  if (!f) { toast('Open or scan a photo first, then click a look.'); return; }
  const targets = $('lookToRoll').checked ? state.frames : [f];
  for (const o of targets) {
    applyLookTo(o, l);
    if (o !== f) { o.committed = JSON.stringify(o.settings); if (o.preview) o.thumbUrl = ''; }
  }
  commit(); syncUI(); render(); renderLooks();
  if (targets.length > 1) {
    (async () => {
      for (const o of targets) {
        if (o === f || !o.preview) continue;
        o.thumbUrl = frameThumb(o);
      }
      renderStrip();
    })();
  }
  const wait = awaitingConvert(f.settings) ? ' It will show after you press Convert.' : '';
  toast(`“${l.name}” applied to ${targets.length > 1 ? targets.length + ' frames' : 'this frame'}.${wait}`);
}
function addLooks(list) {
  let n = 0;
  for (const l of list) {
    if (!l || typeof l.name !== 'string' || !l.settings || typeof l.settings !== 'object') continue;
    const settings = {};
    for (const k of [...PORTABLE_KEYS, 'bw']) if (l.settings[k] !== undefined) settings[k] = l.settings[k];
    let name = l.name.slice(0, 40), k = 2;
    while (myLooks.some((m) => m.name === name)) name = `${l.name.slice(0, 36)} (${k++})`;
    myLooks.push({ id: 'L' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, settings, thumb: typeof l.thumb === 'string' && l.thumb.startsWith('data:image/') ? l.thumb : '' });
    n++;
  }
  saveLooks(); renderLooks();
  return n;
}
$('btnSaveLook').addEventListener('click', () => {
  const f = curFrame();
  if (!f || !f.preview) { toast('Open a photo and edit it first — then save that edit as a look.'); return; }
  if (awaitingConvert(f.settings)) { toast('Convert the negative first, edit it how you like, then save the look.'); return; }
  let name = $('lookName').value.trim();
  if (!name) name = `My look ${myLooks.length + 1}`;
  const existing = myLooks.find((m) => m.name === name);
  if (existing && !confirm(`Replace your look “${name}” with this edit?`)) return;
  const entry = { id: existing ? existing.id : 'L' + Date.now().toString(36), name, settings: portableLook(f.settings), thumb: lookThumb() };
  if (existing) Object.assign(existing, entry); else myLooks.push(entry);
  f.appliedLook = entry.id;
  saveLooks(); renderLooks();
  $('lookName').value = '';
  toast(`Saved “${name}”. Click it on any photo to use it.`);
});
$('lookName').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') $('btnSaveLook').click(); });
$('btnImportLook').addEventListener('click', () => $('lookFile').click());
async function importLookFiles(files) {
  let n = 0;
  for (const file of files) {
    try {
      const data = JSON.parse(await file.text());
      n += addLooks(Array.isArray(data) ? data : Array.isArray(data.looks) ? data.looks : [data]);
    } catch { toast(`“${file.name}” is not a FilmLab look file.`, true); }
  }
  if (n) toast(`Added ${n} look${n > 1 ? 's' : ''}.`);
}
$('lookFile').addEventListener('change', async (e) => { await importLookFiles([...e.target.files]); e.target.value = ''; });
$('btnExportLooks').addEventListener('click', () => {
  if (!myLooks.length) { toast('Save a look first.'); return; }
  const blob = new Blob([JSON.stringify({ app: 'FilmLab', version: 1, looks: myLooks.map(({ name, settings, thumb }) => ({ name, settings, thumb })) }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = myLooks.length === 1 ? `${myLooks[0].name.replace(/[^\w\- ]+/g, '')}.filmlook` : 'My FilmLab looks.filmlook';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});
renderLooks();

// ---------------------------------------------------------------- Color Grading
// Easy / Pro: Easy hides the expert sections so new users see only what they need.
function setUiMode(m) {
  localStorage.setItem('filmlab.mode', m);
  $('panel').classList.toggle('easy', m === 'easy');
  document.querySelectorAll('#modeEasyPro button').forEach((b) => b.classList.toggle('active', b.dataset.m === m));
}
document.querySelectorAll('#modeEasyPro button').forEach((b) => b.addEventListener('click', () => setUiMode(b.dataset.m)));
setUiMode(localStorage.getItem('filmlab.mode') || 'easy');

// tabs
state.gradeTab = 'ready';
function showGradeTab(t) {
  state.gradeTab = t;
  document.querySelectorAll('#gradeTab button').forEach((b) => b.classList.toggle('active', b.dataset.k === t));
  $('gradeReady').classList.toggle('hidden', t !== 'ready');
  $('gradeWheels').classList.toggle('hidden', t !== 'wheels');
  $('gradeLut').classList.toggle('hidden', t !== 'lut');
  if (t === 'ready') refreshGradeThumbs();
}
document.querySelectorAll('#gradeTab button').forEach((b) => b.addEventListener('click', () => showGradeTab(b.dataset.k)));

// --- ready-made grades
function buildGradeGrid() {
  const g = $('gradeGrid');
  g.innerHTML = '';
  for (const gr of GRADES) {
    const b = document.createElement('button');
    b.className = 'grade-card';
    b.dataset.id = gr.id;
    b.title = `${gr.name} — ${gr.cat}`;
    b.innerHTML = `<div class="ph"></div><span>${escHtml(gr.name)}</span>`;
    b.addEventListener('click', () => applyGrade(gr.id, Number($('gradeAmt').value) || 100));
    g.appendChild(b);
  }
}
function applyGrade(id, amount) {
  const f = curFrame();
  if (!f || !f.preview) { toast('Open or scan a photo first.'); return; }
  const gr = GRADES.find((x) => x.id === id);
  if (!gr) return;
  ensureNew(f.settings);
  Object.assign(f.settings, gradeSettings(gr, amount));
  f.settings.grade = { id, amount };
  commit(); syncUI(); render();
  if (awaitingConvert(f.settings)) toast(`“${gr.name}” will show after you press Convert.`);
}
$('gradeAmt').addEventListener('input', () => {
  const f = curFrame(), a = Number($('gradeAmt').value);
  $('gradeAmtVal').textContent = a;
  if (!f || !f.settings.grade) return;
  const gr = GRADES.find((x) => x.id === f.settings.grade.id);
  if (!gr) return;
  Object.assign(f.settings, gradeSettings(gr, a));
  f.settings.grade.amount = a;
  syncWheels(); render();
});
$('gradeAmt').addEventListener('change', () => { if (curFrame()?.settings.grade) commit(); });
$('btnGradeOff').addEventListener('click', () => {
  const f = curFrame();
  if (!f) return;
  const d = defaultSettings(f.settings.stock);
  for (const k of GRADE_FIELDS) f.settings[k] = JSON.parse(JSON.stringify(d[k]));
  f.settings.grade = null;
  commit(); syncUI(); render();
});
// live previews of every grade on YOUR photo
let gradeThumbKey = '', gradeThumbTimer = 0;
function refreshGradeThumbs() {
  clearTimeout(gradeThumbTimer);
  gradeThumbTimer = setTimeout(() => {
    const f = curFrame();
    if (state.gradeTab !== 'ready' || !f || !f.preview || awaitingConvert(f.settings)) return;
    const base = { ...f.settings };
    const key = f.name + JSON.stringify([base.stock, base.look, base.lookStrength, base.exposure, base.crop, base.rot, base.mode, base.input]);
    if (key === gradeThumbKey) return;
    gradeThumbKey = key;
    const th = P.downscale(f.preview.data, f.preview.w, f.preview.h, 3, 65535, 150);
    const ex = P.extract(th.data, th.w, th.h, 3, base.rot, base.flip, base.crop);
    const st = P.analyze(ex.data, ex.w, ex.h, base);
    for (const gr of GRADES) {
      const s2 = { ...base, ...gradeSettings(gr, 100), sharpen: 0, grainAmount: 0, nrLuma: 0, nrColor: 0, clarity: 0, halation: 0, _px: 0.1 };
      const out = P.convert(ex.data, ex.w, ex.h, s2, st);
      const c = document.createElement('canvas');
      c.width = ex.w; c.height = ex.h;
      c.getContext('2d').putImageData(new ImageData(P.toRGBA8(out, ex.w, ex.h), ex.w, ex.h), 0, 0);
      const card = document.querySelector(`.grade-card[data-id="${gr.id}"]`);
      if (card) card.firstElementChild.outerHTML = `<img src="${c.toDataURL('image/jpeg', 0.8)}" alt="">`;
    }
  }, 350);
}
function syncGradeUI() {
  const f = curFrame();
  const g = f?.settings.grade;
  document.querySelectorAll('.grade-card').forEach((b) => b.classList.toggle('applied', !!g && b.dataset.id === g.id));
  $('gradeAmt').value = g ? g.amount : 100;
  $('gradeAmtVal').textContent = g ? g.amount : 100;
  $('gradeAmtWrap').classList.toggle('hidden', !g);
  const gr = g && GRADES.find((x) => x.id === g.id);
  $('gradeLearn').classList.toggle('hidden', !gr);
  if (gr) $('gradeLearn').innerHTML = `<b>How “${escHtml(gr.name)}” is made:</b> ${escHtml(gr.learn)}<br><span class="muted">Open the <b>Wheels</b> tab to see and change it.</span>`;
  if (state.gradeTab === 'ready') refreshGradeThumbs();
}
buildGradeGrid();

// --- colour wheels
const WHEELS = [['sh', 'Shadows'], ['mid', 'Midtones'], ['hl', 'Highlights'], ['glob', 'Global']];
const wheelEls = {};
for (const [z, label] of WHEELS) {
  const box = document.createElement('div');
  box.className = 'wheel';
  box.innerHTML = `<div class="wheel-title">${label}</div><div class="wheel-disc" title="Drag toward a colour · double-click to reset"><div class="wheel-puck"></div></div><div class="wheel-val"></div>
    <input type="range" min="-100" max="100" step="1" value="0" title="${label} brightness" />`;
  $('wheelBox').appendChild(box);
  const disc = box.querySelector('.wheel-disc'), puck = box.querySelector('.wheel-puck'), val = box.querySelector('.wheel-val'), lum = box.querySelector('input');
  wheelEls[z] = { disc, puck, val, lum };
  const setFromEvent = (e) => {
    const f = curFrame();
    if (!f) return;
    ensureNew(f.settings);
    const r = disc.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const rad = r.width / 2;
    // fine control: hold Shift for 4x slower moves near the centre
    let s = Math.min(100, (Math.hypot(dx, dy) / rad) * 100);
    if (e.shiftKey) s = s / 4;
    const h = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
    const w = f.settings.wheels[z];
    w.h = Math.round(h); w.s = Math.round(s * 10) / 10;
    f.settings.grade = null;
    syncWheels(); render();
  };
  disc.addEventListener('pointerdown', (e) => { disc.setPointerCapture(e.pointerId); setFromEvent(e); disc.dataset.drag = '1'; });
  disc.addEventListener('pointermove', (e) => { if (disc.dataset.drag) setFromEvent(e); });
  disc.addEventListener('pointerup', () => { if (disc.dataset.drag) { delete disc.dataset.drag; commit(); syncGradeUI(); } });
  disc.addEventListener('dblclick', () => {
    const f = curFrame();
    if (!f) return;
    ensureNew(f.settings);
    f.settings.wheels[z] = { ...defaultWheels()[z] };
    f.settings.grade = null;
    syncWheels(); render(); commit(); syncGradeUI();
  });
  lum.addEventListener('input', () => {
    const f = curFrame();
    if (!f) return;
    ensureNew(f.settings);
    f.settings.wheels[z].l = Number(lum.value);
    f.settings.grade = null;
    syncWheels(); render();
  });
  lum.addEventListener('change', () => { commit(); syncGradeUI(); });
  lum.addEventListener('dblclick', () => { const f = curFrame(); if (!f) return; f.settings.wheels[z].l = 0; syncWheels(); render(); commit(); });
}
const HUE_NAMES = [[15, 'red'], [45, 'orange'], [70, 'yellow'], [150, 'green'], [200, 'teal'], [250, 'blue'], [290, 'purple'], [335, 'magenta'], [361, 'red']];
const hueName = (h) => HUE_NAMES.find(([lim]) => h < lim)[1];
function syncWheels() {
  const f = curFrame();
  const W = (f && f.settings.wheels) || defaultWheels();
  for (const [z] of WHEELS) {
    const { disc, puck, val, lum } = wheelEls[z];
    const w = W[z] || { h: 0, s: 0, l: 0 };
    const rad = (disc.clientWidth || 112) / 2;
    const a = ((w.h || 0) * Math.PI) / 180, d = ((w.s || 0) / 100) * rad;
    puck.style.left = rad + Math.sin(a) * d + 'px';
    puck.style.top = rad - Math.cos(a) * d + 'px';
    val.textContent = w.s >= 1 ? `${hueName(w.h)} ${Math.round(w.s)}%` + (w.l ? ` · ${w.l > 0 ? '+' : ''}${Math.round(w.l)}` : '') : w.l ? `brightness ${w.l > 0 ? '+' : ''}${Math.round(w.l)}` : 'neutral';
    lum.value = w.l || 0;
  }
  for (const p of ['wheels.blend', 'wheels.balance']) {
    const el = sliderEls[p];
    if (el) { const v = getPath(W, p.slice(7)) ?? (p.endsWith('blend') ? 50 : 0); el.input.value = v; el.val.textContent = el.fmt(v); }
  }
}
$('btnWheelsReset').addEventListener('click', () => {
  const f = curFrame();
  if (!f) return;
  f.settings.wheels = defaultWheels();
  f.settings.grade = null;
  syncWheels(); render(); commit(); syncGradeUI();
});

// --- LUT library (.cube), kept in this browser
const LUTS_KEY = 'filmlab.luts';
let lutLib = [];
function lutEncode(lut) {
  const q = new Uint16Array(lut.data.length);
  for (let i = 0; i < q.length; i++) q[i] = Math.max(0, Math.min(65535, Math.round(lut.data[i] * 65535)));
  let s = '';
  const b = new Uint8Array(q.buffer);
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}
function lutDecode(b64, size) {
  const bin = atob(b64), b = new Uint8Array(bin.length);
  for (let i = 0; i < b.length; i++) b[i] = bin.charCodeAt(i);
  const q = new Uint16Array(b.buffer), data = new Float32Array(q.length);
  for (let i = 0; i < q.length; i++) data[i] = q[i] / 65535;
  return { size, data };
}
const lutData = new Map();
try {
  lutLib = JSON.parse(localStorage.getItem(LUTS_KEY) || '[]');
  for (const l of lutLib) { const d = lutDecode(l.b64, l.size); lutData.set(l.id, d); P.registerLUT(l.id, d); }
} catch { lutLib = []; }
function saveLutLib() {
  try { localStorage.setItem(LUTS_KEY, JSON.stringify(lutLib)); return true; }
  catch { toast('Not enough browser storage for that many LUTs — delete one you don’t use.', true, 6000); return false; }
}
// LUT data travels with export / zoom jobs to the background worker
function lutsFor(s) { const id = s?.lut?.id; return id && lutData.has(id) ? { [id]: lutData.get(id) } : null; }
function renderLutList() {
  const box = $('lutList');
  box.innerHTML = '';
  const f = curFrame();
  const cur = f?.settings.lut?.id || '';
  const mk = (id, name) => {
    const b = document.createElement('button');
    b.className = 'lut-item' + (cur === id ? ' applied' : '');
    b.innerHTML = `<span class="nm">${escHtml(name)}</span>${id ? '<span class="x" title="Delete this LUT">✕</span>' : ''}`;
    b.addEventListener('click', (e) => {
      if (e.target.classList.contains('x')) {
        if (!confirm(`Delete the LUT “${name}” from FilmLab?`)) return;
        lutLib = lutLib.filter((l) => l.id !== id); saveLutLib(); renderLutList(); return;
      }
      const fr = curFrame();
      if (!fr || !fr.preview) { toast('Open or scan a photo first.'); return; }
      fr.settings.lut = id ? { id, name, amount: Number($('lutAmt').value) || 100 } : null;
      commit(); render(); renderLutList();
    });
    box.appendChild(b);
  };
  mk('', 'No LUT');
  for (const l of lutLib) mk(l.id, l.name);
  $('lutAmt').value = f?.settings.lut?.amount ?? 100;
  $('lutAmtVal').textContent = $('lutAmt').value;
}
$('lutAmt').addEventListener('input', () => {
  $('lutAmtVal').textContent = $('lutAmt').value;
  const f = curFrame();
  if (f?.settings.lut) { f.settings.lut.amount = Number($('lutAmt').value); render(); }
});
$('lutAmt').addEventListener('change', () => { if (curFrame()?.settings.lut) commit(); });
$('btnLutImport').addEventListener('click', () => $('lutFile').click());
async function importLutFiles(files) {
  let added = 0;
  for (const file of files) {
    try {
      const lut = P.parseCube(await file.text());
      const id = 'lut_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const name = (lut.title || file.name.replace(/\.cube$/i, '')).slice(0, 50);
      lutLib.push({ id, name, size: lut.size, b64: lutEncode(lut) });
      if (!saveLutLib()) { lutLib.pop(); break; }
      lutData.set(id, lut); P.registerLUT(id, lut);
      added++;
      const f = curFrame();
      if (f && f.preview && files.length === 1) { f.settings.lut = { id, name, amount: 100 }; commit(); render(); }
    } catch (e) { toast(`${file.name}: ${e.message}`, true, 6000); }
  }
  if (added) { toast(`Added ${added} LUT${added > 1 ? 's' : ''}.`); showGradeTab('lut'); }
  renderLutList();
}
$('lutFile').addEventListener('change', async (e) => { await importLutFiles([...e.target.files]); e.target.value = ''; });
$('btnLutExport').addEventListener('click', () => {
  const f = curFrame();
  if (!f || !f.preview) { toast('Open and grade a photo first.'); return; }
  const gname = f.settings.grade ? GRADES.find((g) => g.id === f.settings.grade.id)?.name : '';
  const name = (prompt('Name for your LUT:', gname ? `FilmLab ${gname}` : 'My FilmLab grade') || '').trim();
  if (!name) return;
  const text = P.gradeToCube(f.settings, name);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = name.replace(/[^\w\- ]+/g, '') + '.cube';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast('LUT saved — use it in Premiere, DaVinci Resolve, Final Cut, Photoshop or Lightroom.');
});
function syncGrading() { syncWheels(); syncGradeUI(); renderLutList(); }

// ---------------------------------------------------------------- open / drop / watch
$('btnOpen').addEventListener('click', () => $('fileInput').click());
$('emptyOpen').addEventListener('click', () => $('fileInput').click());
$('emptySample').addEventListener('click', async () => {
  const { makeSampleNegative } = await import('./sample.js');
  importFiles([makeSampleNegative()], 'portra400');
});
$('fileInput').addEventListener('change', (e) => { importFiles(e.target.files); e.target.value = ''; });
const viewer = $('viewer');
['dragenter', 'dragover'].forEach((ev) => document.addEventListener(ev, (e) => { e.preventDefault(); viewer.classList.add('dragover'); }));
['dragleave', 'drop'].forEach((ev) => document.addEventListener(ev, (e) => { e.preventDefault(); if (ev === 'drop' || e.target === document.documentElement) viewer.classList.remove('dragover'); }));
document.addEventListener('drop', (e) => {
  const all = [...(e.dataTransfer?.files || [])];
  if (!all.length) return;
  const looks = all.filter((x) => /\.filmlook$/i.test(x.name));
  const cubes = all.filter((x) => /\.cube$/i.test(x.name));
  if (cubes.length) importLutFiles(cubes);
  const imgs = all.filter((x) => !/\.(filmlook|cube)$/i.test(x.name));
  if (looks.length) importLookFiles(looks);
  if (imgs.length) importFiles(imgs);
});

let watch = null;
$('btnWatch').addEventListener('click', async () => {
  if (watch) {
    clearInterval(watch.timer);
    watch = null;
    $('btnWatch').classList.remove('active');
    $('btnWatch').textContent = 'Watch folder';
    toast('Stopped watching folder.');
    return;
  }
  if (!window.showDirectoryPicker) { toast('Folder watching needs Chrome or Edge.', true); return; }
  let dir;
  try { dir = await window.showDirectoryPicker({ id: 'filmlab-watch' }); } catch { return; }
  const seen = new Map();
  const existing = [];
  for await (const [name, h] of dir.entries()) {
    if (h.kind !== 'file' || !IMG_EXT.test(name)) continue;
    const file = await h.getFile();
    seen.set(name, file.size);
    existing.push(file);
  }
  if (existing.length && confirm(`Import the ${existing.length} image(s) already in “${dir.name}” too?`)) importFiles(existing);
  const sizes = new Map();
  watch = {
    dir,
    timer: setInterval(async () => {
      const fresh = [];
      for await (const [name, h] of dir.entries()) {
        if (h.kind !== 'file' || !IMG_EXT.test(name) || seen.has(name)) continue;
        const file = await h.getFile();
        if (sizes.get(name) === file.size && file.size > 0) { seen.set(name, file.size); fresh.push(file); }
        else sizes.set(name, file.size);
      }
      if (fresh.length) { toast(`New scan: ${fresh.map((f) => f.name).join(', ')}`); importFiles(fresh); }
    }, 2000),
  };
  $('btnWatch').classList.add('active');
  $('btnWatch').textContent = `Watching: ${dir.name}`;
  toast(`Watching “${dir.name}” — new scans saved there will appear automatically.`);
});

// ---------------------------------------------------------------- Negative Lab–style flow: crop → convert → edit
function awaitingConvert(s) { return s && s.mode !== 'slide' && s.converted === false; }
fillStockSelect($('flowStock'));
function updateFlow() {
  const f = curFrame();
  const s = f?.settings;
  const neg = !!(f && f.preview && s.mode !== 'slide');
  $('flowBar').classList.toggle('hidden', !neg);
  const waiting = neg && awaitingConvert(s);
  $('panel').classList.toggle('locked', waiting);
  let note = document.getElementById('lockNote');
  if (waiting && !note) {
    note = document.createElement('div'); note.id = 'lockNote'; note.className = 'lock-note';
    note.innerHTML = 'This is your <b>negative</b>. ① Crop off the film border, pick your film stock, then press <b>② Convert to positive</b>.';
    $('info').after(note);
  } else if (!waiting && note) note.remove();
  if (!neg) return;
  $('flowStock').value = s.stock;
  $('flowLab').value = s.labModel || 'basic';
  const cropped = s.crop && (s.crop.w < 0.995 || s.crop.h < 0.995);
  $('fsCrop').className = 'flow-step ' + (waiting ? (state.tool === 'crop' ? 'now' : cropped ? 'done' : 'now') : 'done');
  $('fsCrop').textContent = cropped || !waiting ? '① Cropped ✓ (change)' : '① Crop the negative';
  $('btnConvert').textContent = waiting ? '② Convert to positive' : '② Converted ✓ — Re-convert';
  $('btnConvert').classList.toggle('primary', waiting);
  $('fsEdit').className = 'flow-step ' + (waiting ? '' : 'now');
  $('btnBackNeg').classList.toggle('hidden', waiting);
  $('btnConvertAll').classList.toggle('hidden', state.frames.filter((x) => x.settings.mode !== 'slide').length < 2);
}
$('fsCrop').addEventListener('click', () => { const f = curFrame(); if (!f) return; if (!awaitingConvert(f.settings)) { f.settings.converted = false; commit(); } setTool('crop'); updateFlow(); });
$('flowStock').addEventListener('change', () => { $('stockSel').value = $('flowStock').value; $('stockSel').dispatchEvent(new Event('change')); });
$('flowLab').addEventListener('change', () => { const f = curFrame(); if (!f) return; ensureNew(f.settings).labModel = $('flowLab').value; commit(); syncUI(); render(); });
$('btnConvert').addEventListener('click', () => {
  const f = curFrame();
  if (!f || !f.preview) return;
  if (state.tool === 'crop') applyCrop();
  const s = f.settings;
  s.converted = true;
  f.cache.statsKey = null; // re-analyse exactly the cropped picture area
  commit(); setTool('adjust'); syncUI(); render();
  toast('Converted with ' + stockById(s.stock).name + ' — only your cropped picture area was analysed.');
  setTimeout(() => updateThumb(f), 600);
});
$('btnBackNeg').addEventListener('click', () => { const f = curFrame(); if (!f) return; f.settings.converted = false; commit(); syncUI(); render(); });
$('btnConvertAll').addEventListener('click', () => {
  const f = curFrame();
  if (!f) return;
  const look = pickLook(f.settings);
  let n = 0;
  for (const o of state.frames) {
    if (o.settings.mode === 'slide') continue;
    if (o !== f) Object.assign(o.settings, JSON.parse(JSON.stringify(look)));
    o.settings.converted = true; o.committed = JSON.stringify(o.settings); n++;
    if (o.preview && o !== f) o.thumbUrl = frameThumb(o);
  }
  f.settings.converted = true; commit(); syncUI(); render(); renderStrip();
  toast('Converted ' + n + ' negative(s) on the roll with these settings.');
});

// ---------------------------------------------------------------- live scanner status light
async function checkScannerLight() {
  const el = $('scanLight'), txt = $('scanLightText');
  let state2 = 'off', label = 'No scanner connected — click to connect';
  try {
    if (USB.webUsbSupported()) {
      const paired = await USB.pairedScanner();
      if (paired) { state2 = 'ok'; label = 'CanoScan 8800F connected · direct USB · ready'; }
    }
    if (state2 !== 'ok') {
      const st = await Scanner.bridgeStatus();
      if (st) {
        const { devices, winusb } = await Scanner.listDevices().catch(() => ({ devices: [] }));
        const real = devices.filter((d) => !d.usb);
        if (winusb && USB.webUsbSupported()) { state2 = 'warn'; label = 'Scanner plugged in (FilmLab USB driver) — click to connect'; }
        else if (real.length) { state2 = 'ok'; label = real[0].name.replace(/ \(.*\)$/, '') + ' connected · ready'; }
        else { label = 'Scanner not found — is it on and plugged in?'; }
      } else if (USB.webUsbSupported()) { state2 = 'warn'; label = 'Click to connect your scanner'; }
    }
  } catch {}
  el.className = 'scan-light ' + state2;
  txt.textContent = label;
}
$('scanLight').addEventListener('click', async () => {
  const el = $('scanLight');
  if (el.classList.contains('warn') && USB.webUsbSupported()) {
    // this click is a real user gesture: ask Chrome for permission right here
    try { usbScanner = null; await getUsbScanner(true); toast('Scanner connected! Opening Scan…'); } catch (e) { toast('The scanner did not connect: ' + e.message, true, 7000); }
    checkScannerLight();
    if (!el.classList.contains('ok')) return;
  }
  openScan();
});
// Plug in the scanner -> FilmLab connects by itself (desktop app always; browser once allowed).
async function autoConnectScanner(announce) {
  try {
    if (!USB.webUsbSupported()) return checkScannerLight();
    // only check that the scanner is there; it is taken (claimed) when you actually scan, so several
    // FilmLab tabs or windows never fight over it
    const paired = await USB.pairedScanner();
    if (paired && announce) toast('Scanner connected — ready to scan. Click the green light or Scan.', false, 5000);
  } catch (e) { console.warn('auto-connect', e); }
  checkScannerLight();
}
if (navigator.usb) {
  navigator.usb.addEventListener('connect', (e) => {
    const d = e.device;
    // give the scanner a moment to finish starting up
    setTimeout(() => autoConnectScanner(d && d.vendorId === 0x04a9), 1200);
  });
  navigator.usb.addEventListener('disconnect', () => { usbScanner = null; checkScannerLight(); toast('Scanner disconnected.'); });
}
window.addEventListener('filmlab-scanner-changed', () => autoConnectScanner(true));
setTimeout(() => autoConnectScanner(false), 800);
checkScannerLight();
setInterval(checkScannerLight, 20000);

// ---------------------------------------------------------------- Perfect Restore
$('btnRestoreAll').addEventListener('click', () => {
  const f = curFrame();
  if (!f || !f.preview) { toast('Open or scan a photo first.'); return; }
  const s = f.settings;
  // Perfect Restore works on the ORIGINAL scan: on a raw negative or a slide dust blocks the light
  // (dark marks); only on a scan your scanner software already turned positive is it white.
  $('rsKind').value = s.input === 'positive' || s.stock === 'converted' || s.dust?.mode === 'bright' ? 'bright' : 'dark';
  $('rsRun').classList.add('hidden');
  $('rsStart').disabled = false;
  $('restoreDlg').showModal();
});
let restoreBusy = false;
$('restoreDlg').addEventListener('cancel', (e) => { if (restoreBusy) e.preventDefault(); });
$('rsStart').addEventListener('click', async () => {
  const f = curFrame();
  if (!f || restoreBusy) return;
  restoreBusy = true;
  $('rsStart').disabled = true; $('rsCancel').disabled = true;
  $('rsRun').classList.remove('hidden');
  const t0 = Date.now();
  let lastFrac = 0;
  const tick = setInterval(() => {
    const el = (Date.now() - t0) / 1000;
    const eta = lastFrac > 0.05 ? (el / lastFrac) * (1 - lastFrac) : null;
    $('rsTime').textContent = `Elapsed ${fmtTime(el)}${eta != null ? ` · about ${fmtTime(eta)} left` : ''}`;
  }, 1000);
  try {
    const r = await work(
      { type: 'restore', blob: f.origBlob || f.blob, opts: { mode: $('rsKind').value, strength: $('rsStrength').value, spots: $('rsSpots').checked } },
      (text, frac) => { $('rsText').textContent = text; if (frac != null) { lastFrac = frac; $('rsFill').style.width = Math.round(frac * 100) + '%'; } }
    );
    $('rsText').textContent = 'Preparing the restored photo…';
    // keep the original for Compare, swap in the restored image
    if (!f.origBlob) { f.origBlob = f.blob; f.origPreview = f.preview; }
    f.blob = new File([r.file], f.name.replace(/\.[^.]+$/, '') + '_restored.tif', { type: 'image/tiff' });
    const pv = await work({ type: 'preview', blob: f.blob, maxSide: 1800 });
    f.preview = pv.preview; f.cache = {};
    const s = f.settings;
    s.dust = { ...s.dust, enabled: false, spots: false };
    s.strokes = [];
    if ($('rsFinish').checked) {
      Object.assign(s, {
        lookStrength: 30, labModel: 'basic', nrLuma: 12, nrColor: 30, sharpen: 15, sharpenRadius: 1,
        hsl: { hue: Array(8).fill(0), sat: Array(8).fill(0), lum: Array(8).fill(0) }, curves: { rgb: [], r: [], g: [], b: [] },
        ctone: { sh: [0, 0, 0], mid: [0, 0, 0], hl: [0, 0, 0] }, temp: 0, tint: 0, wb: [0, 0, 0], clarity: 0, halation: 0, fade: 0, grainAmount: 0,
      });
      if (s.mode === 'slide') Object.assign(s, { autoLevels: true, autoColor: false, clipShadows: 0.05, clipHighlights: 0.02, tone: 'soft' });
    }
    commit(); syncUI();
    toggleCompare(true);
    renderStrip();
    $('rsFill').style.width = '100%';
    $('rsText').textContent = `Done — ${r.pixelsRepaired.toLocaleString()} damaged pixels rebuilt in ${fmtTime(r.seconds)}. Drag the Compare divider to check.`;
  } catch (e) {
    $('rsText').textContent = 'Restore failed: ' + e.message;
  } finally {
    clearInterval(tick);
    restoreBusy = false;
    $('rsCancel').disabled = false;
  }
});
function fmtTime(s) { s = Math.round(s); return s >= 60 ? `${Math.floor(s / 60)} min ${s % 60}s` : `${s}s`; }

// ---------------------------------------------------------------- export
$('btnExport').addEventListener('click', () => {
  if (!state.frames.length) { toast('Open or scan some film first.'); return; }
  $('folderRow').classList.toggle('hidden', !window.showDirectoryPicker);
  $('exportDlg').showModal();
});
$('fmtSel').addEventListener('change', () => $('qualRow').classList.toggle('hidden', $('fmtSel').value !== 'jpeg'));
$('qualSel').addEventListener('input', () => ($('qualVal').textContent = $('qualSel').value));
$('btnDoExport').addEventListener('click', async () => {
  const fmt = $('fmtSel').value;
  const list = $('whichSel').value === 'all' ? state.frames.filter((f) => f.preview) : [curFrame()].filter(Boolean);
  let dir = null;
  if ($('toFolder').checked && window.showDirectoryPicker) {
    try { dir = await window.showDirectoryPicker({ id: 'filmlab-export', mode: 'readwrite' }); } catch { return; }
  }
  const ext = { jpeg: 'jpg', png: 'png', tiff16: 'tif', tiff8: 'tif' }[fmt];
  const btn = $('btnDoExport');
  btn.disabled = true;
  let done = 0;
  try {
    for (const f of list) {
      const prog = (t) => ($('exportProgress').textContent = `${done + 1}/${list.length} ${f.name}: ${t}`);
      prog('Starting…');
      const c = prepare(f);
      const r = await work(
        { type: 'export', blob: f.blob, settings: JSON.parse(JSON.stringify(f.settings)), stats: c.stats, luts: lutsFor(f.settings), format: fmt, quality: Number($('qualSel').value) / 100, previewW: f.preview.w, dpi: Number($('dpiOut').value) || 300, maxSide: Number($('sizeSel').value) || 0 },
        prog
      );
      const name = f.name.replace(/\.[^.]+$/, '') + '_positive.' + ext;
      await saveFile(r.file, name, dir);
      done++;
    }
    $('exportProgress').textContent = `Exported ${done} file(s)${dir ? ` to “${dir.name}”` : ' to your Downloads'}.`;
    toast(`Exported ${done} file(s).`);
  } catch (e) {
    $('exportProgress').textContent = 'Export failed: ' + e.message;
    toast('Export failed: ' + e.message, true, 7000);
  } finally {
    btn.disabled = false;
  }
});
async function saveFile(blob, name, dir) {
  if (dir) {
    const fh = await dir.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(blob);
    await w.close();
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---------------------------------------------------------------- scan dialog
const scanPrefs = JSON.parse(localStorage.getItem('filmlab.scan') || '{}');
const scanState = { devices: [], regions: [], preview: null, drawing: null };
$('btnScan').addEventListener('click', openScan);
$('emptyScan').addEventListener('click', openScan);
async function openScan() {
  $('scanDlg').showModal();
  $('scanStock').value = scanPrefs.stock || state.lastStock;
  if (scanPrefs.dpi) $('dpiSel').value = scanPrefs.dpi;
  if (scanPrefs.depth) $('depthSel').value = scanPrefs.depth;
  $('useDialog').checked = !!scanPrefs.dialog;
  await refreshBridge();
}
// FilmLab's own USB driver (WebUSB) — always offered where the browser supports it.
const USB_DEVICE = {
  index: 'usb:8800f', usb: true, name: 'Canon CanoScan 8800F — FilmLab direct USB (no Canon software)',
  items: [
    { index: 'film', name: 'Film / Transparency (backlight)', maxDpi: 4800, depths: [48], dpis: USB.DPIS.film },
    { index: 'flatbed', name: 'Flatbed (prints, documents)', maxDpi: 4800, depths: [48, 24], dpis: USB.DPIS.flatbed },
  ],
};
let usbScanner = null;
async function getUsbScanner(ask) {
  if (usbScanner && usbScanner.epOut != null) return usbScanner;
  let sc = await USB.pairedScanner();
  if (!sc && ask) sc = await USB.requestScanner();
  if (!sc) { usbScanner = null; return null; }
  // only a fully opened scanner is kept: a half-open one made scans fail with "endpoint out of range"
  try { await sc.open(); } catch (e) { usbScanner = null; try { await sc.close(); } catch {} throw e; }
  usbScanner = sc;
  return usbScanner;
}
const isUsb = () => $('devSel').value === 'usb:8800f';

async function refreshBridge() {
  const el = $('bridgeStatus');
  el.className = 'bridge';
  el.textContent = 'Looking for scanners…';
  const devices = [];
  if (USB.webUsbSupported()) devices.push(USB_DEVICE);
  const st = await Scanner.bridgeStatus();
  if (st) {
    try { devices.push(...(await Scanner.listDevices()).devices); } catch {}
  }
  scanState.devices = devices;
  const ds = $('devSel');
  ds.innerHTML = '';
  devices.forEach((d) => { const o = document.createElement('option'); o.value = d.index; o.textContent = d.name; ds.appendChild(o); });
  if (!devices.length) {
    el.className = 'bridge bad';
    el.innerHTML = `<b>No scanner available.</b> Use Chrome or Edge for direct USB scanning, or double-click <code>Start-FilmLab.cmd</code>, then <a href="#" id="retryBridge">try again</a>.`;
    $('retryBridge').addEventListener('click', (e) => { e.preventDefault(); refreshBridge(); });
    setScanEnabled(false);
    return;
  }
  // FilmLab's own driver is the default; otherwise remember the last choice
  if (!devices[0].usb && scanPrefs.device && devices.some((d) => String(d.index) === String(scanPrefs.device))) ds.value = scanPrefs.device;
  fillItems();
  setScanEnabled(true);
  showUsbStatus();
}
async function showUsbStatus() {
  const el = $('bridgeStatus');
  if (!isUsb()) { el.className = 'bridge ok'; el.textContent = 'Connected through the FilmLab Scanner Bridge.'; return; }
  const paired = await USB.pairedScanner();
  if (paired) {
    el.className = 'bridge ok';
    el.innerHTML = '<b>FilmLab USB driver ready.</b> The scanner is connected directly — no Canon software needed.';
  } else {
    el.className = 'bridge';
    el.innerHTML = `<b>Direct USB scanning.</b> First time? <a href="#" id="usbSetup">Set up direct USB</a> (one-time driver switch), then press Preview and choose the scanner in the box that pops up.`;
    $('usbSetup').addEventListener('click', (e) => { e.preventDefault(); $('usbHelpDlg').showModal(); });
  }
}

async function legacyBridgeList() {
  const el = $('bridgeStatus');
  try {
    const { devices } = await Scanner.listDevices();
    scanState.devices = devices;
    const ds = $('devSel');
    ds.innerHTML = '';
    devices.forEach((d) => { const o = document.createElement('option'); o.value = d.index; o.textContent = d.name; ds.appendChild(o); });
    if (!devices.length) {
      el.className = 'bridge bad';
      el.innerHTML = '<b>No scanner found.</b> Check it is switched on, plugged in and its Windows (WIA) driver is installed. <a href="#" id="retryBridge">Retry</a>';
      $('retryBridge').addEventListener('click', (e) => { e.preventDefault(); refreshBridge(); });
      setScanEnabled(false);
      return;
    }
    const hasTwain = devices.some((d) => d.twain);
    if (scanPrefs.device && devices.some((d) => String(d.index) === String(scanPrefs.device)) && (!hasTwain || String(scanPrefs.device).startsWith('twain:'))) ds.value = scanPrefs.device;
    fillItems();
    el.className = 'bridge ok';
    el.textContent = `Connected: ${devices.length} scanner(s) found.`;
    setScanEnabled(true);
  } catch (e) {
    el.className = 'bridge bad';
    el.textContent = 'Could not list scanners: ' + e.message;
    setScanEnabled(false);
  }
}
function fillItems() {
  const d = scanState.devices.find((x) => String(x.index) === $('devSel').value);
  const is = $('itemSel');
  is.innerHTML = '';
  (d?.items || [{ index: 1, name: 'Flatbed' }]).forEach((it) => { const o = document.createElement('option'); o.value = it.index; o.textContent = it.name; is.appendChild(o); });
  const film = (d?.items || []).find((it) => /film|transpar|negative|tpu|tma/i.test(it.name));
  if (scanPrefs.item && [...is.options].some((o) => o.value === String(scanPrefs.item))) is.value = scanPrefs.item;
  else if (film) is.value = film.index;
  fillCaps();
}
// Only offer resolutions / bit depths this scanner source really supports.
function fillCaps() {
  const d = scanState.devices.find((x) => String(x.index) === $('devSel').value);
  const it = (d?.items || []).find((x) => String(x.index) === $('itemSel').value);
  const maxDpi = it?.maxDpi || 4800;
  const want = Number(scanPrefs.dpi) || 2400;
  const dpis = it?.dpis ? it.dpis.slice() : [150, 300, 600, 1200, 2400, 3200, 4800, 6400, 9600].filter((v) => v <= maxDpi);
  if (!dpis.includes(maxDpi)) dpis.push(maxDpi);
  $('dpiSel').innerHTML = dpis.map((v) => `<option>${v}</option>`).join('');
  $('dpiSel').value = String(dpis.includes(want) ? want : maxDpi);
  const depths = it?.depths?.length ? it.depths : [48, 24, 16, 8];
  const labels = { 48: '48-bit colour (16-bit per channel, best)', 24: '24-bit colour', 16: '16-bit greyscale', 8: '8-bit greyscale' };
  const opts = [48, 24, 16, 8].filter((v) => depths.includes(v));
  $('depthSel').innerHTML = opts.map((v) => `<option value="${v}">${labels[v]}</option>`).join('');
  $('depthSel').value = opts.includes(Number(scanPrefs.depth)) ? String(scanPrefs.depth) : String(opts[0]);
  const note = $('capsNote');
  const viaUI = !!it?.ui;
  scanState.viaUI = viaUI;
  note.className = viaUI ? 'bridge ok small' : 'bridge bad small';
  if (d?.usb) {
    note.className = 'bridge ok small';
    note.innerHTML = it?.index === 'film'
      ? `<b>Film mode — backlight on.</b> Take the white mat out of the lid, put the film holder in, close the lid. Press <b>Preview</b>, drag a box around each frame, then <b>Scan</b>. Scans are raw 48-bit; FilmLab does the conversion.`
      : `Flatbed mode for prints and documents. Keep the white mat in the lid.`;
    $('useDialog').closest('label').classList.add('hidden');
    $('btnPreviewScan').classList.remove('hidden');
    $('btnDoScan').textContent = 'Scan';
    $('dpiSel').closest('label').classList.remove('hidden');
    $('depthSel').closest('label').classList.remove('hidden');
    showUsbStatus();
    return;
  }
  $('useDialog').closest('label').classList.remove('hidden');
  note.innerHTML = viaUI
    ? `<b>Film mode uses the scanner's backlight.</b> When you press Scan, Canon <b>ScanGear</b> opens:<br>1. Remove the white mat from the lid and put the film holder in.<br>2. In ScanGear's <b>Advanced Mode</b>, set <i>Select Source</i> to <b>Color Positive Film</b> (yes, even for negatives — FilmLab does the conversion; use <i>Negative Film</i> only if you want ScanGear to invert).<br>3. Colour mode <b>48-bit colour</b>, output resolution e.g. <b>2400–4800 dpi</b>, then <b>Preview</b>, tick the frames you want and press <b>Scan</b>.<br>Every frame comes back here automatically.`
    : maxDpi < 1200
      ? `This driver allows up to ${maxDpi} dpi${opts.includes(48) ? '' : ', 8-bit per channel'} and has no film backlight. For film choose the <b>ScanGear</b> scanner above.`
      : '';
  for (const id of ['btnPreviewScan', 'dpiSel', 'depthSel', 'useDialog']) $(id).closest('label')?.classList.toggle('hidden', viaUI && id !== 'btnPreviewScan');
  $('btnPreviewScan').classList.toggle('hidden', viaUI);
  $('btnDoScan').textContent = viaUI ? 'Open ScanGear & scan' : 'Scan';
}
$('devSel').addEventListener('change', fillItems);
$('itemSel').addEventListener('change', fillCaps);
function setScanEnabled(on) { $('btnPreviewScan').disabled = !on; $('btnDoScan').disabled = !on; }
function saveScanPrefs() {
  Object.assign(scanPrefs, { stock: $('scanStock').value, dpi: $('dpiSel').value, depth: $('depthSel').value, dialog: $('useDialog').checked, device: $('devSel').value, item: $('itemSel').value });
  localStorage.setItem('filmlab.scan', JSON.stringify(scanPrefs));
}
// ---- direct USB helpers ----
let usbPrefix = '';
function usbProgress(text, frac) {
  $('scanProgress').textContent = usbPrefix + (frac > 0 && frac < 1 ? `${text} ${Math.round(frac * 100)}%` : text);
}
// Linear 16-bit film data -> scanner-style gamma-encoded 16-bit (what FilmLab's converter expects)
let gammaLut = null;
function usbToRGB16(img, linear) {
  const out = new Uint16Array(img.w * img.h * 3);
  if (img.depth === 16) {
    if (linear) {
      if (!gammaLut) { gammaLut = new Uint16Array(65536); for (let i = 0; i < 65536; i++) gammaLut[i] = Math.round(65535 * Math.pow(i / 65535, 1 / 2.2)); }
      for (let i = 0; i < out.length; i++) out[i] = gammaLut[img.data[i]];
    } else out.set(img.data);
  } else for (let i = 0; i < out.length; i++) out[i] = img.data[i] * 257;
  return out;
}
async function usbScan(region, dpi, depth) {
  const sc = await getUsbScanner(true);
  sc.onProgress = usbProgress;
  const source = $('itemSel').value;
  const area = USB.AREA[source];
  const maxW = Math.floor((area.w * dpi) / 75), maxH = Math.floor((area.h * dpi) / 75);
  const r = region || { x: 0, y: 0, w: 1, h: 1 };
  const img = await sc.scan({
    source, dpi, depth,
    x: Math.round(r.x * maxW), y: Math.round(r.y * maxH),
    w: Math.max(16, Math.round(r.w * maxW)), h: Math.max(16, Math.round(r.h * maxH)),
  });
  return { img, rgb: usbToRGB16(img, source === 'film') };
}

$('btnPreviewScan').addEventListener('click', async () => {
  saveScanPrefs();
  setScanEnabled(false);
  $('scanProgress').textContent = 'Previewing… (the scanner may take a moment to warm up its lamp)';
  try {
    if (isUsb()) {
      const film = $('itemSel').value === 'film';
      const { img, rgb } = await usbScan(null, film ? 300 : 75, film ? 16 : 8);
      scanState.preview = P.downscale(rgb, img.w, img.h, 3, 65535, 1200);
      // the preview covers the whole scan area, so we know its real size in millimetres
      const area = USB.AREA[film ? 'film' : 'flatbed'];
      autoMarkFrames(film, scanState.preview.h / ((area.h / 75) * 25.4));
      showUsbStatus();
      return;
    }
    const [blob] = await Scanner.scan({ device: $('devSel').value, item: $('itemSel').value, dpi: 100, depth: 24 });
    const r = await work({ type: 'preview', blob, maxSide: 1200 });
    scanState.preview = r.preview;
    autoMarkFrames(/film|transpar|negative|tpu|tma|slide|positive/i.test($('itemSel').selectedOptions[0]?.textContent || ''));
  } catch (e) {
    $('scanProgress').textContent = 'Preview failed: ' + e.message;
  } finally {
    setScanEnabled(true);
  }
});
$('btnDoScan').addEventListener('click', async () => {
  saveScanPrefs();
  setScanEnabled(false);
  const stock = $('scanStock').value;
  const useDlg = $('useDialog').checked || scanState.viaUI;
  const regions = useDlg || !scanState.regions.length ? [null] : scanState.regions;
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const files = [];
  try {
    if (isUsb()) {
      const rs = scanState.regions.length ? scanState.regions : [null];
      const dpi = Number($('dpiSel').value), depth = Number($('depthSel').value) >= 48 ? 16 : 8;
      const { encodeTiff } = await import('./encode.js');
      for (let i = 0; i < rs.length; i++) {
        usbPrefix = rs.length > 1 ? `Frame ${i + 1} of ${rs.length} · ` : '';
        usbProgress('Starting…', 0);
        const { img, rgb } = await usbScan(rs[i], dpi, depth);
        files.push(new File([encodeTiff(rgb, img.w, img.h, 16, dpi)], `Scan ${stamp}-${i + 1}.tif`, { type: 'image/tiff' }));
      }
      usbPrefix = '';
      $('scanProgress').textContent = `Done — ${files.length} scan(s) added to the roll.`;
      $('scanDlg').close();
      await importFiles(files, stock, { singleFrames: scanState.regions.length > 0, turn: scanState.turn });
      return;
    }
    for (let i = 0; i < regions.length; i++) {
      $('scanProgress').textContent = useDlg ? 'ScanGear is open — finish scanning there (check your taskbar if you can’t see it). Frames appear here when it’s done.' : `Scanning frame ${i + 1} of ${regions.length} at ${$('dpiSel').value} dpi…`;
      const blobs = await Scanner.scan({ device: $('devSel').value, item: $('itemSel').value, dpi: Number($('dpiSel').value), depth: Number($('depthSel').value), region: regions[i], dialog: useDlg });
      for (const blob of blobs) {
        const ext = blob.type.includes('tiff') ? 'tif' : blob.type.includes('png') ? 'png' : blob.type.includes('jpeg') ? 'jpg' : 'bmp';
        files.push(new File([blob], `Scan ${stamp}-${files.length + 1}.${ext}`, { type: blob.type }));
      }
    }
    $('scanProgress').textContent = `Done — ${files.length} scan(s) added to the roll.`;
    $('scanDlg').close();
    await importFiles(files, stock);
  } catch (e) {
    usbPrefix = '';
    $('scanProgress').textContent = 'Scan failed: ' + e.message;
    if (files.length) importFiles(files, stock, { singleFrames: isUsb() && scanState.regions.length > 0 });
  } finally {
    setScanEnabled(true);
  }
});

// After a preview: find every strip and every picture on it and mark them, so nobody has to
// draw boxes by hand. Right-click removes a box; drawing adds one.
function autoMarkFrames(film, pxPerMm = 0) {
  scanState.regions = [];
  const pv = scanState.preview;
  let msg = 'Drag a box around each frame you want to scan.';
  if (pv && film) {
    const det = detectFilmFrames(pv.data, pv.w, pv.h, { pxPerMm });
    scanState.turn = !!(det && det.vertical && det.format === '35mm');
    if (det && det.frames.length) {
      scanState.regions = det.frames;
      msg = `Found ${det.frames.length} frame${det.frames.length > 1 ? 's' : ''} on ${det.strips} strip${det.strips > 1 ? 's' : ''}${det.format === '35mm' ? ' (35mm)' : ''}${det.blanks ? `, skipped ${det.blanks} blank frame${det.blanks > 1 ? 's' : ''}` : ''}${det.emptySlots ? ` (${det.emptySlots} empty holder slot${det.emptySlots > 1 ? 's' : ''} ignored)` : ''} — all marked. Right-click a box to skip it, drag to add one, then press Scan.`;
    } else msg = 'No film strips found automatically — drag a box around each frame you want to scan.';
  }
  drawScanPreview();
  $('scanProgress').textContent = msg;
}

const spc = $('spCanvas');
function drawScanPreview() {
  const pv = scanState.preview;
  $('spEmpty').classList.toggle('hidden', !!pv);
  if (!pv) { spc.width = spc.height = 0; return; }
  spc.width = pv.w; spc.height = pv.h;
  const ctx = spc.getContext('2d');
  ctx.putImageData(new ImageData(P.rawToRGBA8(pv.data, pv.w, pv.h), pv.w, pv.h), 0, 0);
  const all = [...scanState.regions, ...(scanState.drawing ? [scanState.drawing] : [])];
  ctx.lineWidth = Math.max(2, pv.w / 400);
  ctx.font = `${Math.max(14, pv.w / 40)}px system-ui`;
  all.forEach((r, i) => {
    ctx.strokeStyle = '#f2c47a';
    ctx.fillStyle = 'rgba(242,196,122,.15)';
    ctx.fillRect(r.x * pv.w, r.y * pv.h, r.w * pv.w, r.h * pv.h);
    ctx.strokeRect(r.x * pv.w, r.y * pv.h, r.w * pv.w, r.h * pv.h);
    ctx.fillStyle = '#f2c47a';
    ctx.fillText(String(i + 1), r.x * pv.w + 6, r.y * pv.h + Math.max(16, pv.w / 36));
  });
  $('regionCount').textContent = `${scanState.regions.length} frame(s) selected` + (scanState.regions.length ? ' · right-click a box to remove it' : '');
}
function spNorm(e) {
  const r = spc.getBoundingClientRect();
  return { u: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), v: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
}
let spStart = null;
spc.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !scanState.preview) return;
  spc.setPointerCapture(e.pointerId);
  spStart = spNorm(e);
});
spc.addEventListener('pointermove', (e) => {
  if (!spStart) return;
  const p = spNorm(e);
  scanState.drawing = { x: Math.min(spStart.u, p.u), y: Math.min(spStart.v, p.v), w: Math.abs(p.u - spStart.u), h: Math.abs(p.v - spStart.v) };
  drawScanPreview();
});
spc.addEventListener('pointerup', () => {
  if (scanState.drawing && scanState.drawing.w > 0.01 && scanState.drawing.h > 0.01) scanState.regions.push(scanState.drawing);
  scanState.drawing = null;
  spStart = null;
  drawScanPreview();
});
spc.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const p = spNorm(e);
  const i = scanState.regions.findIndex((r) => p.u >= r.x && p.u <= r.x + r.w && p.v >= r.y && p.v <= r.y + r.h);
  if (i >= 0) { scanState.regions.splice(i, 1); drawScanPreview(); }
});
$('btnClearRegions').addEventListener('click', () => { scanState.regions = []; drawScanPreview(); });

// ---------------------------------------------------------------- dialogs, help, install
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));
$('btnHelp').addEventListener('click', () => $('helpDlg').showModal());
let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; $('btnInstall').classList.remove('hidden'); });
$('btnInstall').addEventListener('click', async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('btnInstall').classList.add('hidden'); });
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});

// ---------------------------------------------------------------- keyboard
document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return;
  const tag = e.target.tagName;
  const typing = (tag === 'INPUT' && e.target.type !== 'range' && e.target.type !== 'checkbox') || tag === 'SELECT' || tag === 'TEXTAREA';
  if (typing) return;
  const k = e.key;
  if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'c') { copySettings(); return; }
  if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'v') { pasteSettings(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (tag === 'INPUT' && e.target.type === 'range' && (k.startsWith('Arrow'))) return;
  if (k === '+' || k === '=') { zoomStep(1); return; }
  if (k === '-' || k === '_') { zoomStep(-1); return; }
  if (k === '0') { setZoom('fit'); return; }
  if (k === '1') { setZoom(1); return; }
  if (k === 'ArrowRight' || k === 'ArrowDown') { selectFrame(state.cur + 1); e.preventDefault(); }
  else if (k === 'ArrowLeft' || k === 'ArrowUp') { selectFrame(state.cur - 1); e.preventDefault(); }
  else if (k === 'c' || k === 'C') setTool(state.tool === 'crop' ? 'adjust' : 'crop');
  else if (k === 'h' || k === 'H') setTool(state.tool === 'heal' ? 'adjust' : 'heal');
  else if (k === 's' || k === 'S') setTool(state.tool === 'clone' ? 'adjust' : 'clone');
  else if (k === 'l' || k === 'L') setTool(state.tool === 'line' ? 'adjust' : 'line');
  else if (k === 'b' || k === 'B') toggleCompare();
  else if (k === 'v' || k === 'V') setTool('adjust');
  else if (k === 'r' || k === 'R') rotate(1);
  else if (k === 'Enter' && state.tool === 'crop') { applyCrop(); }
  else if (k === 'Enter' && curFrame() && awaitingConvert(curFrame().settings)) { $('btnConvert').click(); }
  else if (k === 'Escape' && state.tool !== 'adjust') setTool('adjust');
  else if (k === '\\' && !state.before) { state.before = true; render(); }
});
document.addEventListener('keyup', (e) => { if (e.key === '\\' && state.before) { state.before = false; render(); } });

syncUI();
renderStrip();
// debugging / automation hook
window.filmlab = { state, importFiles, render, P, scanState };
