"""Junkyard, Coliseum (A-0058) and Shark Island (A-0059) level art: assets_src/textures/{level,island}/*.png -> what ships.

  <name>_<slot>.png (colour, normal, roughness, 1024 px) -> public/assets/textures/terrain/<name>_<slot>.jpg, 512 px q88
  decal_*.png (straight alpha)                          -> public/assets/textures/decals/<name>.webp (<= 1024 px)
                                                           and <name>_512.webp (<= 512 px, for weak GPUs)

Usage: python tools/art/prepare_level_textures.py [--check]   (needs Pillow). Rerun after replacing a source image.
  --check lists what would be written and exits 1 if a source is missing or the wrong shape; it writes nothing.

Why a separate tool from prepare_surfaces.py: that one turns every PNG directly in assets_src/textures/ into a square
room surface and would choke on decals. And these are NOT the Poly Haven maps of fetch_level_textures.py (CC0, their own
licence list in docs/licenses/terrain-sources.json): they are BAMF69's generated art (docs/ASSET_LOG.md A-0058).
Decals are resized in premultiplied alpha, so no white or dark fringe appears at their soft edges.
"""
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "assets_src" / "textures" / "level"
TERRAIN_OUT = ROOT / "public" / "assets" / "textures" / "terrain"
DECAL_OUT = ROOT / "public" / "assets" / "textures" / "decals"
KINDS = ["junkyard_dirt", "junkyard_fence", "coliseum_sand", "coliseum_sandstone"]
# Shark Island (A-0059), from assets_src/textures/island/
ISLAND_SOURCE = ROOT / "assets_src" / "textures" / "island"
ISLAND_KINDS = ["island_sand", "island_rock"]
ISLAND_STRIPS = ["island_rock_wet", "island_sand_wet"]  # 1024x256, tile sideways: colour only, 512x128
ISLAND_DECALS = ["island_shallows"]
SLOTS = ["color", "normal", "roughness"]
DECALS = ["decal_tire_tracks_arc", "decal_tire_tracks_loop", "decal_tire_tracks_straight",
          "decal_tire_tracks_swerve", "decal_pink_stain"]
TERRAIN_SIZE, QUALITY = 512, 88  # the same as the other terrain maps (tools/optimize_level_textures.mjs)
DECAL_FULL, DECAL_LOW = 1024, 512  # longest side


def resized_rgba(image: Image.Image, longest: int) -> Image.Image:
    scale = longest / max(image.size)
    size = (max(1, round(image.width * scale)), max(1, round(image.height * scale)))
    premultiplied = image.convert("RGBa").resize(size, Image.LANCZOS)
    return premultiplied.convert("RGBA")


def main(check: bool) -> int:
    problems: list[str] = []
    jobs: list[tuple[Path, Path, str]] = []
    for kind in KINDS:
        for slot in SLOTS:
            jobs.append((SOURCE / f"{kind}_{slot}.png", TERRAIN_OUT / f"{kind}_{slot}.jpg", "terrain"))
    for kind in ISLAND_KINDS:
        for slot in SLOTS:
            jobs.append((ISLAND_SOURCE / f"{kind}_{slot}.png", TERRAIN_OUT / f"{kind}_{slot}.jpg", "terrain"))
    for kind in ISLAND_STRIPS:
        jobs.append((ISLAND_SOURCE / f"{kind}_color.png", TERRAIN_OUT / f"{kind}_color.jpg", "strip"))
    for name in DECALS + ISLAND_DECALS:
        src = ISLAND_SOURCE if name in ISLAND_DECALS else SOURCE
        jobs.append((src / f"{name}.png", DECAL_OUT / f"{name}.webp", "decal"))
        jobs.append((src / f"{name}.png", DECAL_OUT / f"{name}_512.webp", "decal-low"))
    for src, dst, kind in jobs:
        if not src.exists():
            problems.append(f"missing {src.relative_to(ROOT)}")
            continue
        image = Image.open(src)
        if kind == "terrain" and image.width != image.height:
            problems.append(f"{src.name}: {image.width}x{image.height}, a tiling map must be square")
            continue
        if kind not in ("terrain", "strip") and "A" not in image.convert("RGBA").getbands():
            problems.append(f"{src.name}: no alpha")
            continue
        if check:
            print(f"would write {dst.relative_to(ROOT)}")
            continue
        dst.parent.mkdir(parents=True, exist_ok=True)
        if kind == "strip":
            image.convert("RGB").resize((TERRAIN_SIZE, TERRAIN_SIZE // 4), Image.LANCZOS).save(dst, quality=QUALITY, optimize=True)
        elif kind == "terrain":
            image.convert("RGB").resize((TERRAIN_SIZE, TERRAIN_SIZE), Image.LANCZOS).save(dst, quality=QUALITY, optimize=True)
        else:
            resized_rgba(image, DECAL_FULL if kind == "decal" else DECAL_LOW).save(
                dst, quality=90, alpha_quality=100, method=6)
        print(f"{dst.relative_to(ROOT)}  {dst.stat().st_size // 1024} KB")
    for problem in problems:
        print(f"[FAIL] {problem}")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main("--check" in sys.argv))
