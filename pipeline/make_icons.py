"""Draw the Vesto mark (a V hanging from a wardrobe rail) and export every icon size.

Needs `resvg` on PATH. Run: python pipeline/make_icons.py
"""
import subprocess
from pathlib import Path

PUBLIC = Path(__file__).resolve().parent.parent / "public"

V = "M128 218 L228 408 C233 418 247 418 252 408 L352 218"
HOOK = "M352 218 C366 190 392 172 392 134 A46 46 0 0 0 300 134"
GRAIN = [(40, 14, 5), (82, -10, 3), (206, 18, 4), (256, -14, 6), (308, 20, 3), (360, -16, 5), (414, 16, 4), (466, -12, 6)]


def icon(radius: int, scale: float = 1.0) -> str:
    """radius 0 fills the square, for platforms that cut their own shape; scale leaves them a safe margin."""
    grain = "".join(
        f'<path d="M-10 {y}C140 {y - a} 330 {y + a} 522 {y - 4}" stroke="#000" stroke-opacity=".13" stroke-width="{w}"/>'
        for y, a, w in GRAIN
    )
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">
  <defs>
    <linearGradient id="wood" x2="0" y2="1"><stop stop-color="#83522f"/><stop offset="1" stop-color="#3f2314"/></linearGradient>
    <linearGradient id="rail" x2="0" y2="1"><stop stop-color="#a87a2c"/><stop offset=".3" stop-color="#ffe9ad"/><stop offset=".62" stop-color="#cfa550"/><stop offset="1" stop-color="#7a5719"/></linearGradient>
    <linearGradient id="v" gradientUnits="userSpaceOnUse" x1="150" y1="190" x2="290" y2="430"><stop stop-color="#fffaf0"/><stop offset="1" stop-color="#dccda9"/></linearGradient>
    <linearGradient id="hook" gradientUnits="userSpaceOnUse" x1="300" y1="80" x2="400" y2="220"><stop stop-color="#fff"/><stop offset="1" stop-color="#b9b6aa"/></linearGradient>
    <clipPath id="tile"><rect width="512" height="512" rx="{radius}"/></clipPath>
  </defs>
  <g clip-path="url(#tile)">
    <rect width="512" height="512" fill="url(#wood)"/>{grain}
    <g transform="translate(256 256) scale({scale}) translate(-256 -256)">
      <rect x="-300" y="154" width="1112" height="18" fill="#000" fill-opacity=".28"/>
      <rect x="-300" y="114" width="1112" height="40" fill="url(#rail)"/>
      <g stroke-linecap="round" stroke-linejoin="round">
        <path d="{HOOK}" stroke="#1c0e06" stroke-opacity=".6" stroke-width="38"/>
        <path d="{HOOK}" stroke="url(#hook)" stroke-width="27"/>
        <path d="{V}" transform="translate(9 16)" stroke="#000" stroke-opacity=".34" stroke-width="66"/>
        <path d="{V}" stroke="#1c0e06" stroke-opacity=".55" stroke-width="74"/>
        <path d="{V}" stroke="url(#v)" stroke-width="65"/>
        <path d="{V}" transform="translate(-10 -8)" stroke="#fff" stroke-opacity=".55" stroke-width="7"/>
      </g>
    </g>
  </g>
</svg>
"""


def png(svg: str, name: str, size: int) -> None:
    subprocess.run(["resvg", "-w", str(size), "-", str(PUBLIC / name)], input=svg.encode(), check=True)


def main() -> None:
    rounded, full, maskable = icon(112), icon(0), icon(0, 0.8)
    (PUBLIC / "icon.svg").write_text(rounded)
    png(full, "apple-touch-icon.png", 180)
    png(rounded, "icon-192.png", 192)
    png(rounded, "icon-512.png", 512)
    png(maskable, "icon-maskable-512.png", 512)


if __name__ == "__main__":
    main()
