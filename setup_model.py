"""Download the RVM MobileNetV3 ONNX model into models/rvm_mobilenetv3_fp32.onnx."""
import os
import sys
import urllib.request

ROOT = os.path.dirname(os.path.abspath(__file__))
MODELS_DIR = os.path.join(ROOT, "models")
MODEL_PATH = os.path.join(MODELS_DIR, "rvm_mobilenetv3_fp32.onnx")
MODEL_URL = "https://github.com/PeterL1n/RobustVideoMatting/releases/download/v1.0.0/rvm_mobilenetv3_fp32.onnx"
MIN_BYTES = 10_000_000


def ensure_model() -> str:
    os.makedirs(MODELS_DIR, exist_ok=True)
    if os.path.exists(MODEL_PATH) and os.path.getsize(MODEL_PATH) >= MIN_BYTES:
        print(f"Model ready: {MODEL_PATH} ({os.path.getsize(MODEL_PATH):,} bytes)")
        return MODEL_PATH

    print(f"Downloading RVM ONNX model (~14.9 MB) from:\n  {MODEL_URL}")
    tmp_path = MODEL_PATH + ".part"

    def progress(blocks: int, block_size: int, total: int):
        if total > 0:
            pct = min(100.0, (blocks * block_size * 100.0) / total)
            sys.stdout.write(f"\r  Progress: {pct:5.1f}%")
            sys.stdout.flush()

    urllib.request.urlretrieve(MODEL_URL, tmp_path, reporthook=progress)
    print()
    size = os.path.getsize(tmp_path)
    if size < MIN_BYTES:
        os.remove(tmp_path)
        raise RuntimeError(f"Downloaded file too small ({size} bytes)")
    os.replace(tmp_path, MODEL_PATH)
    print(f"Model saved -> {MODEL_PATH} ({size:,} bytes)")
    return MODEL_PATH


if __name__ == "__main__":
    ensure_model()
