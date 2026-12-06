"""Unified CLI for applying 10 animated RVM ONNX face-cam effects onto talking-head videos."""
import argparse
import json
import math
import os
import subprocess
import sys
import cv2
import numpy as np

from rvm_matte import DEFAULT_MODEL, matte_video, probe_video
from setup_model import ensure_model

ROOT = os.path.dirname(os.path.abspath(__file__))

EFFECTS_CATALOG = [
    ("ui-kit", "Frosted iOS Control Center, notifications & sliders floating behind your head"),
    ("chrome-word", "3D metallic chrome headline + sweeping light ribbons behind your cap/hair"),
    ("layered-captions", "Bold sans-serif headline + italic script overlay stacked behind your head"),
    ("notebook", "Spiral grid-paper notebook page + marker title behind your silhouette"),
    ("growth-curve", "Profile analytics card + animated counter & glowing neon growth curve"),
    ("sfx-timeline", "Multi-track dark NLE audio timeline + sweeping playhead behind your head"),
    ("logo-skyline", "Architectural line-art skyline + popping app badges on the rooftops"),
    ("exploding-captions", "Radial plasma ring + 3D extruded characters bursting behind & around you"),
    ("confetti-slam", "Slamming headline + 157 confetti ribbons split behind and in front of you"),
    ("speed-ramp", "Halo-free radial zoom motion blur + animated Speed Curve multiplier panel"),
]


def print_catalog():
    print("\nRVM Facecam Effects — 10 Animated Effects (RVM ONNX + MIT)\n")
    for i, (name, desc) in enumerate(EFFECTS_CATALOG, 1):
        print(f"  {i:2d}. {name:20s} {desc}")
    print("\nUsage:")
    print("  python kma_effects.py --input clip.mp4 --fx chrome-word --start 1.0 --end 3.5 --text \"RVM\" --out out.mp4")
    print("  python kma_effects.py --input clip.mp4 --plan examples/demo_plan.json --out out.mp4 --hud\n")


def alpha_blend(dst_bgr: np.ndarray, overlay_bgra: np.ndarray) -> np.ndarray:
    a = overlay_bgra[:, :, 3:4].astype(np.float32) / 255.0
    if not np.any(a > 0):
        return dst_bgr
    rgb = overlay_bgra[:, :, :3].astype(np.float32)
    out = dst_bgr.astype(np.float32) * (1.0 - a) + rgb * a
    return np.clip(out, 0, 255).astype(np.uint8)


def radial_zoom_blur(img_bgr: np.ndarray, strength: float, steps: int = 16) -> np.ndarray:
    if strength <= 0.005:
        return img_bgr
    h, w = img_bgr.shape[:2]
    px, py = w * 0.50, h * 0.36
    acc = np.zeros_like(img_bgr, dtype=np.float32)
    for i in range(steps):
        t = i / max(1, steps - 1)
        sc = 1.0 + t * strength
        M = np.array([[sc, 0.0, px * (1.0 - sc)], [0.0, sc, py * (1.0 - sc)]], dtype=np.float32)
        warped = cv2.warpAffine(img_bgr, M, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT_101)
        acc += warped.astype(np.float32)
    return np.clip(acc / steps, 0, 255).astype(np.uint8)


def make_clean_zoom_bg(frame_bgr: np.ndarray, alpha_2d: np.ndarray, p: float) -> np.ndarray:
    """Inpaint foreground out before radial zoom blur so KMA never casts a dark halo."""
    bell = math.sin(math.pi * max(0.0, min(1.0, p))) ** 1.6
    strength = 0.04 + 0.14 * bell
    h, w = frame_bgr.shape[:2]
    sw, sh = max(270, w // 2), max(480, h // 2)
    small_img = cv2.resize(frame_bgr, (sw, sh), interpolation=cv2.INTER_AREA)
    mask_u8 = (alpha_2d > 0.15).astype(np.uint8) * 255
    mask_small = cv2.dilate(cv2.resize(mask_u8, (sw, sh), interpolation=cv2.INTER_NEAREST), np.ones((21, 21), np.uint8))
    bg_inpaint = cv2.inpaint(small_img, mask_small, 10, cv2.INPAINT_TELEA)
    bg_full = cv2.resize(bg_inpaint, (w, h), interpolation=cv2.INTER_CUBIC)
    return radial_zoom_blur(bg_full, strength=strength, steps=16)


def main():
    ap = argparse.ArgumentParser(description="Apply animated RVM ONNX face-cam effects to a video.")
    ap.add_argument("--list", action="store_true", help="List all 10 available effects")
    ap.add_argument("--input", help="Input MP4/MOV video path")
    ap.add_argument("--out", help="Output MP4 path")
    ap.add_argument("--plan", help="JSON plan path with {\"effects\": [...]}")
    ap.add_argument("--fx", help="Single effect name (if not using --plan)")
    ap.add_argument("--start", type=float, default=0.0, help="Effect start time in seconds")
    ap.add_argument("--end", type=float, default=2.5, help="Effect end time in seconds")
    ap.add_argument("--text", default="", help="Optional headline/label text")
    ap.add_argument("--handle", default="@kmanafti", help="Handle displayed in HUD and cards")
    ap.add_argument("--hud", action="store_true", help="Show top index/slug HUD pills")
    ap.add_argument("--matte", default="", help="Optional precomputed RVM matte MP4 path")
    ap.add_argument("--model", default=DEFAULT_MODEL, help="Path to rvm_mobilenetv3_fp32.onnx")
    ap.add_argument("--cuts", default="", help="Comma-separated jump-cut timestamps for RVM reset")
    args = ap.parse_args()

    if args.list:
        print_catalog()
        return
    if not args.input or not args.out:
        ap.error("--input and --out are required unless --list is used.")

    if not os.path.exists(args.model):
        ensure_model()

    if args.plan:
        with open(args.plan, "r", encoding="utf-8-sig") as f:
            effects = json.load(f).get("effects", [])
    elif args.fx:
        effects = [{"fx": args.fx, "start": args.start, "end": args.end, "text": args.text}]
    else:
        ap.error("Provide either --plan <file.json> or --fx <effect_name>.")

    meta = probe_video(args.input)
    W, H, fps = meta["width"], meta["height"], meta["fps"]

    work_dir = os.path.join(os.path.dirname(os.path.abspath(args.out)), "_rvm_fx_work")
    os.makedirs(work_dir, exist_ok=True)
    overlays_dir = os.path.join(work_dir, "overlays")

    matte_path = args.matte or os.path.join(work_dir, "matte.mp4")
    if not os.path.exists(matte_path):
        cuts = [float(x) for x in args.cuts.split(",") if x.strip()] if args.cuts else []
        matte_video(args.input, matte_path, model_path=args.model, cuts=cuts)
    else:
        print(f"Using cached RVM matte: {matte_path}")

    cap_base = cv2.VideoCapture(args.input)
    cap_matte = cv2.VideoCapture(matte_path)
    total_frames = int(cap_base.get(cv2.CAP_PROP_FRAME_COUNT))
    matte_frames = int(cap_matte.get(cv2.CAP_PROP_FRAME_COUNT))
    if total_frames != matte_frames:
        raise RuntimeError(f"Frame count mismatch: base={total_frames}, matte={matte_frames}")

    job_path = os.path.join(work_dir, "render_job.json")
    with open(job_path, "w", encoding="utf-8") as f:
        json.dump({
            "width": W,
            "height": H,
            "fps": fps,
            "total_frames": total_frames,
            "overlays_dir": overlays_dir,
            "hud": args.hud,
            "handle": args.handle,
            "effects": effects,
        }, f, indent=2)

    render_js = os.path.join(ROOT, "render_effects.js")
    print("Rendering transparent overlay layers via Puppeteer...")
    subprocess.run(["node", render_js, job_path], check=True)

    with open(os.path.join(overlays_dir, "manifest.json"), "r", encoding="utf-8") as f:
        manifest = {item["frame"]: item for item in json.load(f)}

    video_only = os.path.join(work_dir, "video_only.mp4")
    enc = subprocess.Popen([
        "ffmpeg", "-y", "-v", "error",
        "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", f"{fps:.6f}", "-i", "-",
        "-c:v", "libx264", "-crf", "16", "-preset", "fast", "-pix_fmt", "yuv420p",
        "-movflags", "+faststart", video_only
    ], stdin=subprocess.PIPE)

    print(f"Compositing {total_frames} frames ({W}x{H} @ {fps:.2f} fps)...")
    try:
        for fidx in range(total_frames):
            ok1, frame_bgr = cap_base.read()
            ok2, matte_bgr = cap_matte.read()
            if not ok1 or not ok2:
                break

            item = manifest.get(fidx)
            if not item:
                enc.stdin.write(frame_bgr.tobytes())
                continue

            m = matte_bgr[:, :, 0].astype(np.float32) / 255.0
            alpha = np.clip((m - 0.04) / 0.90, 0.0, 1.0)
            a3 = alpha[:, :, None]

            if item["fx"] == "speed-ramp":
                canvas = make_clean_zoom_bg(frame_bgr, alpha, item["p"])
            else:
                canvas = frame_bgr.copy()

            back_png = cv2.imread(os.path.join(overlays_dir, item["back"]), cv2.IMREAD_UNCHANGED)
            if back_png is not None:
                canvas = alpha_blend(canvas, back_png)

            # Soft drop shadow + RVM ONNX sharp foreground ON TOP of back layer
            shad = cv2.GaussianBlur(alpha, (21, 21), 0)[:, :, None] * 0.40
            canvas_f = canvas.astype(np.float32) * (1.0 - shad * (1.0 - a3))
            canvas = np.clip(canvas_f * (1.0 - a3) + frame_bgr.astype(np.float32) * a3, 0, 255).astype(np.uint8)

            if item.get("front"):
                front_png = cv2.imread(os.path.join(overlays_dir, item["front"]), cv2.IMREAD_UNCHANGED)
                if front_png is not None:
                    canvas = alpha_blend(canvas, front_png)

            enc.stdin.write(canvas.tobytes())
    finally:
        cap_base.release()
        cap_matte.release()
        if enc.stdin:
            enc.stdin.close()
        ret = enc.wait()
        if ret != 0:
            raise RuntimeError(f"ffmpeg composer exited with {ret}")

    # Mux original audio back seamlessly
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    subprocess.run([
        "ffmpeg", "-y", "-v", "error",
        "-i", video_only, "-i", args.input,
        "-map", "0:v:0", "-map", "1:a:0?",
        "-c:v", "copy", "-c:a", "copy", "-shortest", "-movflags", "+faststart", args.out
    ], check=True)
    print(f"Done! Output video -> {args.out}")


if __name__ == "__main__":
    main()
