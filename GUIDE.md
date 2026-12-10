# FilmLab — How every tool works

Tested on your two Kodak Gold 200 frames (IMG_0007 and IMG_0021). Results are in **Pictures\FilmLab**.

---

## ✨ Perfect Restore (the easy way)
1. Open your scan.
2. Press **✨ Perfect Restore** (top bar).
3. Answer two questions: what kind of scan it is, and how much clean-up. Press **Start restore**.
4. Wait. It takes **seconds for small scans, a few minutes for 50+ megapixel scans**. It:
   - searches the whole photo at three sizes for dust, hairs and scratches;
   - finds water spots and glowing out-of-focus dust;
   - **rebuilds each defect by copying real film texture from right next to it**, so grain is kept and nothing is smoothed;
   - finishes gently: a light film look, clean grain, crisp detail. Your colours stay yours.
5. **Compare** opens automatically: drag the divider to see before and after. Every slider still works afterwards.

What it deliberately leaves alone:
- **Birds:** they're dark; dust on a converted scan is light.
- **Text, signs, lamps and neon tubes:** short, perfectly straight lines and marks with different areas on each side.
- **Busy areas** like trees and building fronts, where dust hardly shows.
- The frame border.

Use **Heal** for anything left there.

## The 30-second workflow
1. **Get the photo in:** **Scan**, **Open files**, drag-and-drop, or **Watch folder**.
2. **Pick your film stock** (e.g. *Kodak Gold 200*). If your scanner software already turned the negative into a positive, pick **"Negative already converted by scanner software"**.
3. **Fix the frame:** **⟳ Rotate** or **⇋ Flip** if the text reads backwards. Then **Crop**, and press **Auto crop** to remove film borders.
4. **Dust is removed automatically.** Touch up anything left with **Heal**, **Clone** or **Scratch line**.
5. Press **Compare** (or **B**) to check before and after. Tweak the colour, then **Export**.

---

## Getting photos in
| Tool | What it does | Tip |
|---|---|---|
| **Scan** | Scans straight from your scanner. **FilmLab direct USB** (CanoScan 8800F) turns the film backlight on itself and scans up to 4800 dpi in 48-bit, with no Canon software. Other scanners work through `Start-FilmLab.cmd`. | Direct USB needs a one-time driver switch (WinUSB). The Scan dialog has the steps. |
| **Preview + boxes** | Quick low-res scan; drag a box around each frame you want. | No boxes = scans everything. |
| **Open files / drag & drop** | TIFF (8/16-bit), JPEG, PNG, BMP, WebP. | 16-bit TIFF gives the best colour. |
| **Watch folder** | New files saved into a folder appear automatically. | Point it at your scanner software's save folder. |

## Film (the conversion)
| Tool | What it does |
|---|---|
| **Film stock** | Sets the conversion type (colour negative / B&W / slide) and that stock's colour signature. |
| **Film look + strength** | The stock's character (Gold = golden yellows, warm highlights). 40–70% looks natural; 100% is a strong look. |
| **Color model** | How a photo lab's scanner renders colour: *Basic* (neutral), *Frontier-style* (rich greens, warm skin), *Noritsu-style* (clean, bright reds). |
| **White balance preset** | Auto-neutral / warm / cool / Kodak-ish / Fuji-ish starting point. |
| **Pre-saturation** | Overall colour intensity, 1 (muted) to 5 (vivid); 3 is normal. |
| **Color balance: Smart** | For negatives: removes the orange film base, lines up the three colour layers using the highlights and the grey areas, so the greys come out truly grey. |
| **Film base → Pick** | Click the clear orange border between frames for an exact mask reading. |
| **Restore faded / old photo** | One click for faded prints and slides: rebuilds lost colour and contrast, removes dust. |

## Tone & colour
| Tool | What it does |
|---|---|
| **Profile** | Lab — Soft / Standard / Dense, High contrast, Cinematic, Linear. |
| **Exposure, Contrast, Highlights, Shadows, Whites, Blacks** | Like any photo editor. For underexposed film, raise **Shadows** before **Exposure** (keeps the sky). |
| **Temperature / Tint** | Whole-picture colour. **Use gently:** on IMG_0021, Tint pulled the magenta out of the sky but turned the shadows muddy green. |
| **WB picker** | Click something that should be grey or white; the whole picture balances to it. |
| **Color mixer (HSL)** | Hue, Saturation and Luminance for 8 colour ranges. **The best tool for colour casts:** on IMG_0021 I shifted *Purple* and *Magenta* toward blue instead of tinting everything, which kept the sunset pink and the shadows clean. |
| **Color by tone** | Separate colour for Shadows / Midtones / Highlights. Example: Highlights toward blue = bluer sky (IMG_0007); Shadows away from green = cleaner dark ground (IMG_0021). |
| **Tone curve** | Click to add points, drag, double-click to delete. RGB or one channel. |
| **Color head (C/M/Y)** | Darkroom-style filtration. |

## Repair (dust, scratches, water spots)
| Tool | What it does | Lessons from testing |
|---|---|---|
| **Auto remove dust & scratches** | Finds marks that are **dust-shaped**: small specks and hairline hairs/scratches sitting *on* a surface. Fills them from both sides with matching grain. Leaves alone anything bigger or solid (posts, lamps, signs, letters) and anything along an edge. | IMG_0007: 0.4% of pixels touched, nothing else. Birds are never removed in "white specks" mode, because they're dark. |
| **Detect** | *Dust (dark specks):* raw negatives and real slides. *Dust + bright scratches:* both kinds. *White specks only:* scans already converted to a positive. | The converted-negative stock picks this for you. |
| **Sensitivity / Max spot size** | Raise sensitivity if specks remain; raise size for bigger dust. | Keep size small (3–6). Big defects belong to the brushes. |
| **Also fix water spots** | Finds soft round blotches and removes only their *extra brightness*, keeping the grain, so nothing becomes a smooth patch. | First version smudged around the bird flock; fixed. Faint rings may still need Heal. |
| **Show what will be fixed (red)** | Shows exactly what the auto tool will change. | Always check this once per roll. |
| **Heal (H)** | Paint over a spot; it's filled from matching texture nearby, colour-matched. | Best for water spots and blotches (IMG_0021's ring, the pavement spots). In busy areas it can pick dark texture; use Clone there. |
| **Clone (S)** | **Alt+click a clean area**, then paint: copies it exactly. | **Choose the source carefully.** My first clone copied a neighbouring tick mark. Picking clean ground just below fixed it. |
| **Scratch line (L)** | Drag along a scratch or hair from end to end; it's erased across its whole length. | Removed the long white hairs in IMG_0021's sky. |
| **Undo spot / Clear spots** | Removes the last brush stroke or all of them. | |

## Detail & effects
| Tool | What it does |
|---|---|
| **Grain / noise reduction** | Smooths grain while keeping edges. 25–40 for grainy night shots. |
| **Color noise reduction** | Removes coloured speckle in shadows (dusk and night shots). |
| **Add film grain + size** | Realistic grain, strongest in midtones. |
| **Sharpen / radius** | Crisper detail. 15–30 is plenty for film. |
| **Clarity** | Local contrast ("punch"). |
| **Halation** | CineStill-style red glow around lights. |
| **Fade** | Lifted, matte blacks. |

## Viewing & export
| Tool | What it does |
|---|---|
| **Compare (B)** | Split view: drag the divider. **BEFORE** = plain conversion without repairs or grading; **AFTER** = everything. |
| **Raw scan (hold \\)** | Shows the original scan. |
| **Zoom 100% / 200%** | Check dust and sharpness. |
| **Sync to roll / Copy / Paste** | Apply one frame's look to the whole roll (crop and repairs stay per frame). |
| **Export** | JPEG, PNG or 16-bit TIFF. **Size**: Full / 6000 / 3000 / 2048 px. |
| **Undo / Redo** | Ctrl+Z / Ctrl+Y. |

---

## Honest limits
- **Water spots and big blotches** aren't always found automatically. One click with **Heal** fixes each one.
- **Orientation** (mirror or rotation) isn't detected automatically yet. Use ⟳ and ⇋.
- **FilmLab direct USB** is built for the CanoScan 8800F and hasn't been tested on the scanner yet (needs the WinUSB switch). Every other scanner works through `Start-FilmLab.cmd` (Windows WIA/TWAIN drivers).
- **Film-stock looks** are built from each stock's known character, not lab-measured profiles.
