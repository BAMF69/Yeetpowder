"""Room surface textures: assets_src/textures/<name>.png -> public/assets/textures/surfaces/<name>.jpg (512 px).

Usage: python tools/art/prepare_surfaces.py        (needs Pillow). Rerun after adding or replacing a source image.
"""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "assets_src" / "textures"
OUT = ROOT / "public" / "assets" / "textures" / "surfaces"
SIZE, QUALITY = 512, 88  # the same as the terrain maps (tools/optimize_level_textures.mjs)


def main() -> None:
    sources = sorted(SOURCE.glob("*.png"))
    if not sources:
        raise SystemExit(f"no PNG files in {SOURCE}")
    OUT.mkdir(parents=True, exist_ok=True)
    for path in sources:
        image = Image.open(path).convert("RGB")
        if image.width != image.height:
            raise SystemExit(f"{path.name}: {image.width}x{image.height}, a surface texture must be square")
        target = OUT / f"{path.stem}.jpg"
        image.resize((SIZE, SIZE), Image.LANCZOS).save(target, quality=QUALITY, optimize=True)
        print(f"{target.relative_to(ROOT)}  {target.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
