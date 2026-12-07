#!/usr/bin/env python3
# ---------------------------------------------------------------------------
# make_title_intro.py
# Purpose : Cuts the title art (title_metal.webp, A-0023) into the pieces the animated intro moves:
#           a clean metal plate, ten letters, the little gun barrel and its pink flash.
# Usage   : python tools/art/make_title_intro.py      (needs Pillow; rerun if the title art changes)
# Output  : public/assets/ui/intro/{plate.webp, atlas.webp, atlas.json}
#           atlas.json gives each piece's place in the atlas (sx, sy, w, h) and on the 1672x941 card (x, y).
# ---------------------------------------------------------------------------
import json
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "public/assets/ui/title_metal.webp"
OUT = ROOT / "public/assets/ui/intro"
BAND = (130, 360, 1640, 570)      # where the logo sits on the card
HOLE_MAX = 400                    # enclosed dark patches smaller than this are rust, not a letter's counter
PAD = 3


def components(mask):
    """4-connected blobs of a binary 'L' image as lists of (x, y)."""
    w, h = mask.size
    data, seen = mask.tobytes(), bytearray(w * h)
    for start in range(w * h):
        if not data[start] or seen[start]:
            continue
        seen[start], stack, pts = 1, [start], []
        while stack:
            i = stack.pop()
            x, y = i % w, i // w
            pts.append((x, y))
            for j, ok in ((i - 1, x > 0), (i + 1, x < w - 1), (i - w, y > 0), (i + w, y < h - 1)):
                if ok and data[j] and not seen[j]:
                    seen[j] = 1
                    stack.append(j)
        yield pts


def binary(img, test):
    out = Image.new("L", img.size, 0)
    out.putdata([255 if test(*p) else 0 for p in img.get_flattened_data()])
    return out


def letters(card):
    band = card.crop(BAND)
    cream = binary(band, lambda r, g, b: r > 80 and g > 55 and r - g < 90)
    blobs = [p for p in components(cream) if len(p) > 3000]
    blobs.sort(key=lambda p: min(x for x, _ in p))
    if len(blobs) != 10:
        raise SystemExit(f"expected 10 letters, found {len(blobs)}: adjust the colour test")
    for pts in blobs:
        x0, y0 = min(x for x, _ in pts) - PAD, min(y for _, y in pts) - PAD
        x1, y1 = max(x for x, _ in pts) + PAD + 1, max(y for _, y in pts) + PAD + 1
        m = Image.new("L", (x1 - x0, y1 - y0), 0)
        for x, y in pts:
            m.putpixel((x - x0, y - y0), 255)
        for hole in components(ImageChops.invert(m)):
            if len(hole) < HOLE_MAX:
                for p in hole:
                    m.putpixel(p, 255)
        yield m.filter(ImageFilter.GaussianBlur(0.6)), (x0 + BAND[0], y0 + BAND[1])


def barrel(card):
    box = (1466, 440, 1525, 478)
    crop = card.crop(box)
    m = binary(crop, lambda r, g, b: r > 85 and g > 55 and r - g < 80)
    d = ImageDraw.Draw(m)
    d.ellipse((1498 - box[0], 447 - box[1], 1522 - box[0], 471 - box[1]), fill=255)  # the black muzzle ring
    d.rectangle((1476 - box[0], 449 - box[1], 1506 - box[0], 468 - box[1]), fill=255)
    # the R's bowl and leg reach into this box: keep only what is right of the R
    d.polygon([(0, 0), (1486 - box[0], 0), (1475 - box[0], 450 - box[1]), (1475 - box[0], 38), (0, 38)], fill=0)
    return m.filter(ImageFilter.GaussianBlur(0.6)), box[:2]


def flash(card):
    box = (1505, 405, 1625, 510)  # pink spikes and white core: anything brighter than the dark metal
    crop = card.crop(box)
    m = Image.new("L", crop.size, 0)
    m.putdata([max(0, min(255, (r - 50) * 4)) for r, _, _ in crop.get_flattened_data()])
    return m.filter(ImageFilter.GaussianBlur(0.5)), box[:2]


def plate(card):
    """The card without its logo: metal borrowed from above and below the logo, cross-faded."""
    x0, y0, x1, y1 = 118, 350, 1632, 600
    h = y1 - y0
    above = card.crop((x0, y0 - h, x1, y0))
    below = card.crop((x0, y1, x1, y1 + h))
    ramp = Image.linear_gradient("L").resize((x1 - x0, h))
    fill = Image.composite(below, above, ramp)
    edge = Image.new("L", (x1 - x0, h), 0)
    ImageDraw.Draw(edge).rectangle((14, 12, x1 - x0 - 15, h - 13), fill=255)
    out = card.copy()
    out.paste(fill, (x0, y0), edge.filter(ImageFilter.GaussianBlur(6)))
    return out


def main():
    card = Image.open(SRC).convert("RGB")
    OUT.mkdir(parents=True, exist_ok=True)
    pieces = [(f"letter{i}", m, at) for i, (m, at) in enumerate(letters(card))]
    pieces.append(("barrel", *barrel(card)))
    pieces.append(("flash", *flash(card)))
    atlas = Image.new("RGBA", (sum(m.width + 4 for _, m, _ in pieces), max(m.height for _, m, _ in pieces)))
    meta, sx = {}, 0
    for name, m, (x, y) in pieces:
        piece = card.crop((x, y, x + m.width, y + m.height)).convert("RGBA")
        piece.putalpha(m)
        atlas.paste(piece, (sx, 0))
        meta[name] = {"sx": sx, "sy": 0, "w": m.width, "h": m.height, "x": x, "y": y}
        sx += m.width + 4
    atlas.save(OUT / "atlas.webp", quality=95, method=6)
    plate(card).save(OUT / "plate.webp", quality=90, method=6)
    (OUT / "atlas.json").write_text(json.dumps(meta, indent=1) + "\n", newline="\n")
    print(f"wrote {len(pieces)} pieces, atlas {atlas.size}")


if __name__ == "__main__":
    main()
