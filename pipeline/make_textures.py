"""Build Vesto's material textures from CC0 scans (Poly Haven, ambientCG).

Woods are graded to one walnut palette. Everything else becomes a transparent light/shadow
relief, so any theme colour can sit under it. Downloads are cached outside the repo.
Run: .venv/bin/python pipeline/make_textures.py
"""
import io
import json
import urllib.request
import zipfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

OUT = Path(__file__).resolve().parent.parent / "src/assets/textures"
CACHE = Path.home() / ".cache/vesto-textures"


def fetch(url: str, name: str) -> bytes:
    path = CACHE / name
    if not path.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        req = urllib.request.Request(url, headers={"User-Agent": "texture-fetch/1.0"})
        path.write_bytes(urllib.request.urlopen(req, timeout=120).read())
    return path.read_bytes()


def polyhaven(asset: str, kind: str, res: str) -> Image.Image:
    files = json.loads(fetch(f"https://api.polyhaven.com/files/{asset}", f"{asset}.json"))
    return Image.open(io.BytesIO(fetch(files[kind][res]["jpg"]["url"], f"{asset}_{kind}_{res}.jpg"))).convert("RGB")


def ambientcg(asset: str, kind: str) -> Image.Image:
    data = fetch(f"https://ambientcg.com/get?file={asset}_1K-JPG.zip", f"{asset}.zip")
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        return Image.open(io.BytesIO(z.read(f"{asset}_1K-JPG_{kind}.jpg"))).convert("RGB")


def luma(im: Image.Image) -> np.ndarray:
    return np.asarray(im.convert("L"), dtype=float)


def flatten(im: Image.Image, radius: int) -> np.ndarray:
    """Remove broad stains so tiling is not obvious; wraps at the edges to stay seamless."""
    a = np.pad(luma(im), radius * 2, mode="wrap")
    blur = np.asarray(Image.fromarray(a.astype("uint8")).filter(ImageFilter.GaussianBlur(radius)), dtype=float)
    k = radius * 2
    return (a - blur)[k:-k, k:-k]


def unit(a: np.ndarray) -> np.ndarray:
    return (a - a.mean()) / (a.std() or 1)


def save_wood(name: str, asset: str, vertical: bool, size: int) -> None:
    im = polyhaven(asset, "Diffuse", "2k").resize((size, size), Image.Resampling.LANCZOS)
    t = np.clip(0.48 + 0.125 * unit(luma(im)), 0.12, 0.95)
    stops = np.array([[30, 14, 7], [74, 40, 22], [116, 69, 40], [158, 104, 64], [196, 142, 94]], dtype=float)
    rgb = np.stack([np.interp(t, np.linspace(0, 1, len(stops)), stops[:, c]) for c in range(3)], -1)
    out = Image.fromarray(rgb.astype("uint8"))
    if vertical:
        out = out.transpose(Image.Transpose.ROTATE_90)
    out.save(OUT / name, "WEBP", quality=62, method=6)


def save_relief(name: str, diffuse: Image.Image, normal: Image.Image, strength: float, size: int, weave: float = 0.5) -> None:
    """Blend the scan's own shading with its normal map lit from above."""
    diffuse = diffuse.resize((size, size), Image.Resampling.LANCZOS)
    normal = normal.resize((size, size), Image.Resampling.LANCZOS)
    lit = np.asarray(normal, dtype=float)
    relief = weave * unit(flatten(diffuse, 24)) + (1 - weave) * unit(0.85 * lit[..., 1] - 0.5 * lit[..., 0])
    v = np.clip(relief, -2.6, 2.6) / 2.6
    rgba = np.zeros((*v.shape, 4))
    rgba[..., :3] = np.where(v[..., None] > 0, 255, 0)
    rgba[..., 3] = np.abs(v) * strength * 255
    Image.fromarray(rgba.astype("uint8"), "RGBA").save(OUT / name, "WEBP", quality=30, alpha_quality=35, method=6)


def save_brushed(name: str) -> None:
    """Brushed metal is just directional noise, so it needs no scan."""
    rng = np.random.default_rng(1907)
    n = 256
    f = np.fft.fftfreq(n)
    filt = np.exp(-2 * np.pi**2 * ((f[:, None] * 0.45) ** 2 + (f[None, :] * 34) ** 2))
    v = np.clip(unit(np.fft.ifft2(np.fft.fft2(rng.standard_normal((n, n))) * filt).real), -2.5, 2.5) / 2.5
    rgba = np.zeros((n, n, 4))
    rgba[..., :3] = np.where(v[..., None] > 0, 255, 0)
    rgba[..., 3] = np.abs(v) * 0.2 * 255
    Image.fromarray(rgba.astype("uint8"), "RGBA").save(OUT / name, "WEBP", quality=30, alpha_quality=35, method=6)


def main() -> None:
    for old in OUT.glob("*.webp"):
        old.unlink()
    save_wood("walnut-v.webp", "american_walnut_veneer", True, 1280)
    save_wood("walnut-h.webp", "american_walnut_veneer", False, 1280)
    save_wood("burl-h.webp", "smoked_walnut_veneer", False, 1000)

    def ph(name: str, asset: str, strength: float, size: int, weave: float = 0.5) -> None:
        save_relief(name, polyhaven(asset, "Diffuse", "1k"), polyhaven(asset, "nor_gl", "1k"), strength, size, weave)

    ph("linen.webp", "rough_linen", 0.3, 560)
    ph("canvas.webp", "hessian_380", 0.3, 480)
    ph("velvet.webp", "scuba_suede", 0.2, 400)
    ph("leather.webp", "brown_leather", 0.4, 560, 0.35)
    for name, asset, strength, size in (("paper.webp", "Paper001", 0.1, 400), ("card.webp", "Cardboard001", 0.16, 480)):
        save_relief(name, ambientcg(asset, "Color"), ambientcg(asset, "NormalGL"), strength, size)
    save_brushed("brushed.webp")

    for f in sorted(OUT.glob("*.webp")):
        print(f.name, f.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
