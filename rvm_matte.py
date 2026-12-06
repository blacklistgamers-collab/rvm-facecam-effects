"""Extract RVM ONNX alpha matte for video (MP4/MOV) or still image, with auto CUDA/CPU fallback and cut resets."""
import argparse
import json
import os
import subprocess
import sys
import cv2
import numpy as np
import onnxruntime as ort

ROOT = os.path.dirname(os.path.abspath(__file__))
DEFAULT_MODEL = os.path.join(ROOT, "models", "rvm_mobilenetv3_fp32.onnx")


def probe_video(path: str) -> dict:
    cmd = [
        "ffprobe", "-v", "error", "-select_streams", "v:0",
        "-show_entries", "stream=width,height,r_frame_rate,avg_frame_rate,nb_frames:format=duration",
        "-of", "json", path,
    ]
    out = subprocess.check_output(cmd, text=True)
    data = json.loads(out)
    s = data["streams"][0]
    rate_str = s.get("avg_frame_rate") or s.get("r_frame_rate") or "30/1"
    if "/" in rate_str:
        num, den = rate_str.split("/", 1)
        fps = float(num) / max(1.0, float(den))
    else:
        fps = float(rate_str)
    dur = float(data.get("format", {}).get("duration") or 0.0)
    return {
        "width": int(s["width"]),
        "height": int(s["height"]),
        "fps": fps,
        "duration": dur,
    }


def make_session(model_path: str) -> ort.InferenceSession:
    avail = ort.get_available_providers()
    providers = []
    if "CUDAExecutionProvider" in avail:
        providers.append("CUDAExecutionProvider")
    providers.append("CPUExecutionProvider")
    return ort.InferenceSession(model_path, providers=providers)


def pick_ds_ratio(w: int, h: int) -> float:
    m = max(w, h)
    if m <= 720:
        return 0.5
    if m <= 1280:
        return 0.375
    return 0.25


def matte_image(src_img: str, out_png: str, model_path: str = DEFAULT_MODEL, passes: int = 4):
    bgr = cv2.imread(src_img, cv2.IMREAD_COLOR)
    if bgr is None:
        raise RuntimeError(f"Cannot read image: {src_img}")
    h, w = bgr.shape[:2]
    sess = make_session(model_path)
    ds = np.array([pick_ds_ratio(w, h)], dtype=np.float32)
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
    src = np.transpose(rgb, (2, 0, 1))[None, ...]
    rec = [np.zeros((1, 1, 1, 1), dtype=np.float32) for _ in range(4)]

    pha = None
    for _ in range(passes):
        _, pha_out, r1, r2, r3, r4 = sess.run(
            None, {"src": src, "r1i": rec[0], "r2i": rec[1], "r3i": rec[2], "r4i": rec[3], "downsample_ratio": ds}
        )
        rec = [r1, r2, r3, r4]
        pha = pha_out[0, 0]

    alpha_u8 = np.clip(pha * 255.0, 0, 255).astype(np.uint8)
    os.makedirs(os.path.dirname(os.path.abspath(out_png)), exist_ok=True)
    cv2.imwrite(out_png, alpha_u8)
    print(f"Image matte written -> {out_png} ({w}x{h})")


def matte_video(src_vid: str, out_mp4: str, model_path: str = DEFAULT_MODEL, cuts: list[float] | None = None):
    if not os.path.exists(model_path):
        raise FileNotFoundError(f"Model not found: {model_path}. Run setup_model.py first.")

    meta = probe_video(src_vid)
    w, h, fps = meta["width"], meta["height"], meta["fps"]
    ds_val = pick_ds_ratio(w, h)
    ds = np.array([ds_val], dtype=np.float32)

    cut_frames = set()
    if cuts:
        for c in cuts:
            cut_frames.add(int(round(float(c) * fps)))

    sess = make_session(model_path)
    print(f"RVM Matte: {src_vid} ({w}x{h} @ {fps:.2f} fps, ds={ds_val}, providers={sess.get_providers()})")

    dec = subprocess.Popen([
        "ffmpeg", "-v", "error", "-i", src_vid,
        "-fps_mode", "passthrough",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"
    ], stdout=subprocess.PIPE)

    os.makedirs(os.path.dirname(os.path.abspath(out_mp4)), exist_ok=True)
    enc = subprocess.Popen([
        "ffmpeg", "-y", "-v", "error",
        "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{w}x{h}", "-r", f"{fps:.6f}", "-i", "-",
        "-c:v", "libx264", "-crf", "14", "-preset", "fast", "-pix_fmt", "yuv420p",
        "-movflags", "+faststart", out_mp4
    ], stdin=subprocess.PIPE)

    rec = [np.zeros((1, 1, 1, 1), dtype=np.float32) for _ in range(4)]
    frame_bytes = w * h * 3
    idx = 0

    try:
        while True:
            raw = dec.stdout.read(frame_bytes)
            if len(raw) < frame_bytes:
                break
            if idx in cut_frames:
                rec = [np.zeros((1, 1, 1, 1), dtype=np.float32) for _ in range(4)]

            rgb = np.frombuffer(raw, dtype=np.uint8).reshape((h, w, 3)).astype(np.float32) / 255.0
            src = np.transpose(rgb, (2, 0, 1))[None, ...]
            _, pha_out, r1, r2, r3, r4 = sess.run(
                None, {"src": src, "r1i": rec[0], "r2i": rec[1], "r3i": rec[2], "r4i": rec[3], "downsample_ratio": ds}
            )
            rec = [r1, r2, r3, r4]
            pha_u8 = np.clip(pha_out[0, 0] * 255.0, 0, 255).astype(np.uint8)
            enc.stdin.write(pha_u8.tobytes())
            idx += 1
            if idx % 100 == 0:
                print(f"  Matte frames: {idx}")
    finally:
        dec.stdout.close()
        dec.wait()
        if enc.stdin:
            enc.stdin.close()
        ret = enc.wait()
        if ret != 0:
            raise RuntimeError(f"ffmpeg matte encoder exited with {ret}")

    print(f"Video matte written -> {out_mp4} ({idx} frames)")


def main():
    ap = argparse.ArgumentParser(description="Extract RVM ONNX alpha matte for video or image.")
    ap.add_argument("input", help="Input video (.mp4/.mov) or image (.png/.jpg)")
    ap.add_argument("output", help="Output matte video (.mp4) or image (.png)")
    ap.add_argument("--model", default=DEFAULT_MODEL, help="Path to rvm_mobilenetv3_fp32.onnx")
    ap.add_argument("--cuts", default="", help="Comma-separated timestamps (seconds) to reset recurrent state")
    args = ap.parse_args()

    ext = os.path.splitext(args.input)[1].lower()
    if ext in (".png", ".jpg", ".jpeg", ".webp"):
        matte_image(args.input, args.output, model_path=args.model)
    else:
        cuts = [float(x) for x in args.cuts.split(",") if x.strip()] if args.cuts else []
        matte_video(args.input, args.output, model_path=args.model, cuts=cuts)


if __name__ == "__main__":
    main()
