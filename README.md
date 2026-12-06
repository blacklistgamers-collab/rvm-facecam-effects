# RVM Facecam Effects (by @kmanafti)

**10 animated face-cam motion effects** rendered cleanly **behind your head** (zero green screen) using **Robust Video Matting (RVM ONNX)** + **HTML/CSS/SVG**, 100% locally and **MIT open-source**.

![Effects 1 to 5](assets/preview_effects_1_to_5.jpg)
![Effects 6 to 10](assets/preview_effects_6_to_10.jpg)

---

## Why this repo?

Most talking-head effect scripts rely on basic selfie segmentation that clips hats, hair, glasses, or microphones, and draw primitives pixel-by-pixel.

**`rvm-facecam-effects`** pairs:
1. **RVM ONNX (`rvm_mobilenetv3_fp32.onnx`)** — sharp temporal matte around caps, beards, ears, and studio mics, with automatic CUDA acceleration (CPU fallback supported) and jump-cut state reset (`--cuts`).
2. **Headless HTML/CSS/SVG Engine (`render_effects.js`)** — crisp typography, chrome SVG gradients, animations, dual-depth particle compositing (`back` + `front`), and halo-free inpainted radial zoom blur for `speed-ramp`.

---

## The 10 Included Effects

| # | Effect (`--fx`) | Visual & Depth Behavior |
|---|---|---|
| 01 | `ui-kit` | Floating frosted iOS Control Center, notifications, switches & audio meter behind you |
| 02 | `chrome-word` | 3D metallic chrome headline with sweeping light ribbons behind your cap/hair |
| 03 | `layered-captions` | Giant bold sans-serif headline + italic script overlay stacked behind your head |
| 04 | `notebook` | Spiral grid-paper notebook page + marker wipe & sun doodle behind your head |
| 05 | `growth-curve` | Liquid analytics card with counting number & glowing neon curve drawing live |
| 06 | `sfx-timeline` | Multi-track dark NLE audio timeline (`VOICE`, `SFX`, `MUSIC`) + sweeping playhead |
| 07 | `logo-skyline` | White architectural skyline + popping app badges on rooftops & stickman doodle |
| 08 | `exploding-captions` | Glowing plasma ring + 3D extruded characters bursting behind & around the frame |
| 09 | `confetti-slam` | Slamming headline + 157 confetti ribbons split **behind and in front** of your silhouette |
| 10 | `speed-ramp` | Halo-free inpainted radial zoom blur + animated Speed Curve (`1x -> 4.8x -> 1x`) panel |

---

## Quick Setup (Windows / macOS / Linux)

**Prerequisites:** Python 3.10+, Node.js 18+, `ffmpeg` / `ffprobe` in `PATH`, and Chrome or Edge installed.

```bash
git clone https://github.com/blacklistgamers-collab/rvm-facecam-effects.git
cd rvm-facecam-effects

pip install -r requirements.txt
npm install
python setup_model.py
```

---

## Usage

### List all 10 effects
```bash
python kma_effects.py --list
```

### Apply a single effect to a video
```bash
python kma_effects.py --input clip.mp4 --fx chrome-word --start 0.5 --end 3.0 --text "CHROME" --out output.mp4 --hud
```

### Apply a full multi-effect timeline (`--plan`)
```bash
python kma_effects.py --input clip.mp4 --plan examples/demo_plan.json --out output.mp4 --hud
```

If your video already contains hard jump-cuts, pass their timestamps in seconds so RVM resets its temporal state cleanly:
```bash
python kma_effects.py --input clip.mp4 --plan examples/demo_plan.json --cuts 2.4,6.8,11.2 --out output.mp4
```

---

## Bonus: 56 Additional Personal-Use Effects

Want even more face-cam templates (`orbit`, `headline-wall`, `apple-toggles`, `match-cut`, `place-in-grid`, `fire-word`, `knockout-text`, `logo-pop`, etc.)?

Check out Vibha Ramprakash's open repository (uses YuNet + MediaPipe Selfie Segmenter):
- **GitHub:** https://github.com/Vibha-Ramprakash/claude-video-effects
- **Note:** As of Dec 2026, that companion repo is licensed by its author for **personal, strictly non-commercial use** (`free for personal use, strictly non-commercial`).

---

## Credits & License

- **Author:** [@kmanafti](https://instagram.com/kmanafti) ([blacklistgamers-collab](https://github.com/blacklistgamers-collab))
- **Matting Model:** [Robust Video Matting (RVM ONNX)](https://github.com/PeterL1n/RobustVideoMatting) by Shanchuan Lin et al. (GPLv3 model weights — auto-downloaded via `setup_model.py`, not bundled in Git)
- **Repository Code License:** [MIT](LICENSE)
