# ---------------------------------------------------------------------------
# channelart.py
# Purpose : Lays out the YouTube channel art from the layers tools/film/channelart.mjs renders: three banners
#           (2560x1440) and the profile pictures (800x800), plus check sheets showing what each device crops.
# Usage   : python tools/film/channelart.py   (from the repo root) writes captures/channel/
# Notes   : YouTube shows the whole 2560x1440 on a TV, only the middle 2560x423 on a desktop, and only the middle
#           1546x423 on a phone: so action sits in the middle band and every word sits inside the phone box.
# Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
# ---------------------------------------------------------------------------
import json
import math
import os
import random

from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter, ImageFont

LAYERS = "captures/channel/layers"
OUT = "captures/channel"
UI = "public/assets/ui"
STENCIL = "src/shell/fonts/BlackOpsOne-Regular.ttf"  # the game's own stamp face
W, H = 2560, 1440
PHONE = (507, 509, 2053, 932)
DESKTOP = (0, 509, 2560, 932)
MID = H // 2
PINK = (255, 31, 143)
BONE = (240, 224, 196)
INK = (30, 8, 24)


def layer(name):
    return Image.open(f"{LAYERS}/{name}.png").convert("RGBA")


def cut(name):
    im = layer(name)
    return im.crop(im.getchannel("A").point(lambda a: 255 if a > 8 else 0).getbbox())


def fit(im, width=None, height=None):
    k = width / im.width if width else height / im.height
    return im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)


def faded(im, k):
    out = im.copy()
    out.putalpha(im.getchannel("A").point(lambda a: int(a * k)))
    return out


def put(base, im, cx, cy):
    """Draws `im` centred on (cx, cy); it may hang off any edge."""
    over = Image.new("RGBA", base.size)
    over.paste(im, (round(cx - im.width / 2), round(cy - im.height / 2)))
    base.alpha_composite(over)


def halo(base, im, cx, cy, colour, blur, strength=1.0, dx=0, dy=0):
    """A soft coloured shape of `im` behind it: a glow, or with black and an offset, a drop shadow."""
    pad = blur * 3
    mask = Image.new("L", (im.width + pad * 2, im.height + pad * 2))
    mask.paste(im.getchannel("A"), (pad, pad))
    mask = mask.filter(ImageFilter.GaussianBlur(blur)).point(lambda a: min(255, int(a * strength)))
    out = Image.new("RGBA", mask.size, colour + (0,))
    out.putalpha(mask)
    put(base, out, cx + dx, cy + dy)


def soft_oval(im, inner=0.55):
    """Fades a fire layer out toward its edges, so the title card's own frame never shows as a straight cut."""
    ramp = Image.radial_gradient("L").resize(im.size)  # 0 in the middle, 255 at distance size/2 (times sqrt 2)
    mask = ramp.point(lambda v: max(0, min(255, int((181 - v) / (181 * (1 - inner)) * 255))))
    out = im.copy()
    out.putalpha(ImageChops.multiply(im.getchannel("A"), mask))
    return out


def steel(brightness=1.0):
    plate = Image.open(f"{UI}/intro/plate.webp").convert("RGBA")
    plate = fit(plate, width=W)
    top = (plate.height - H) // 2
    return ImageEnhance.Brightness(plate.crop((0, top, W, top + H))).enhance(brightness)


def wordmark(width):
    atlas = Image.open(f"{UI}/intro/atlas.webp").convert("RGBA")
    card = Image.new("RGBA", (1672, 941))
    pieces = json.load(open(f"{UI}/intro/atlas.json"))
    for name in ["barrel", *[f"letter{i}" for i in range(10)], "flash"]:
        p = pieces[name]
        card.alpha_composite(atlas.crop((p["sx"], p["sy"], p["sx"] + p["w"], p["sy"] + p["h"])), (p["x"], p["y"]))
    return fit(card.crop(card.getbbox()), width=width)


def title(base, cx, cy, width):
    mark = wordmark(width)
    halo(base, mark, cx, cy, (0, 0, 0), 28, 2.6)
    halo(base, mark, cx, cy, (0, 0, 0), 5, 1.5, dx=8, dy=12)
    put(base, mark, cx, cy)


def lettering(text, size, fill, stroke=6, spacing=0):
    font = ImageFont.truetype(STENCIL, size)
    wide = int(sum(font.getlength(c) + spacing for c in text)) + stroke * 4 + 20
    im = Image.new("RGBA", (wide, int(size * 1.5)))
    d = ImageDraw.Draw(im)
    x = stroke * 2 + 4
    for c in text:
        d.text((x + 5, size * 0.2 + 6), c, font=font, fill=(0, 0, 0, 210), stroke_width=stroke, stroke_fill=(0, 0, 0, 210))
        d.text((x, size * 0.2), c, font=font, fill=fill + (255,), stroke_width=stroke, stroke_fill=INK + (255,))
        x += font.getlength(c) + spacing
    return im.crop(im.getbbox())


def stamp(word, size, tilt, style):
    text = lettering(word, size, PINK if style == "box" else (255, 255, 255), stroke=7)
    w, h = text.width + 90, text.height + 60
    im = Image.new("RGBA", (w, h))
    solid = style == "solid"
    ImageDraw.Draw(im).rectangle((8, 8, w - 9, h - 9), fill=PINK + (255,) if solid else (18, 12, 20, 190),
                                 outline=(255, 255, 255, 255) if solid else PINK + (255,), width=11)
    put(im, text, im.width / 2, im.height / 2)
    return im.rotate(-tilt, expand=True, resample=Image.BICUBIC)


def speed_lines(base, cx, cy, count, r0, r1, colour, seed=7, squash=1.0, width=(3, 12), arc=(0, math.tau)):
    rng = random.Random(seed)
    over = Image.new("RGBA", base.size)
    d = ImageDraw.Draw(over)
    for _ in range(count):
        a, far = rng.uniform(*arc), rng.uniform(r1 * 0.7, r1)
        near = rng.uniform(r0, r0 * 1.5)
        half = rng.uniform(*width) / 2
        ux, uy = math.cos(a), math.sin(a) * squash
        tip = (cx + ux * near, cy + uy * near)
        end = (cx + ux * far, cy + uy * far)
        d.polygon([tip, (end[0] - uy * half, end[1] + ux * half), (end[0] + uy * half, end[1] - ux * half)],
                  fill=colour + (rng.randint(60, 170),))
    base.alpha_composite(over)


def figure(base, name, cx, cy, size, trail_from=None):
    im = cut(name)
    im = fit(im, width=size) if im.width > im.height else fit(im, height=size)
    if trail_from:  # a few ghosts back toward the blast read as flight
        for i in (3, 2, 1):
            k = i * 0.055
            put(base, faded(im, 0.22 - i * 0.05), cx + (trail_from[0] - cx) * k, cy + (trail_from[1] - cy) * k)
    halo(base, im, cx, cy, PINK, 22, 0.9)
    put(base, im, cx, cy)


# ---------------------------------------------------------------- banners
def blown_away():
    base = steel(0.9)
    gun = layer("boomstick_side")
    box = gun.getchannel("A").point(lambda a: 255 if a > 8 else 0).getbbox()
    mx, my = json.load(open(f"{LAYERS}/muzzle.json"))["boomstick_side"]
    k = 690 / (box[2] - box[0])
    gun = fit(gun.crop(box), width=690)
    gx, gy = 270, MID + 10
    muzzle = (gx - gun.width / 2 + (mx - box[0]) * k, gy - gun.height / 2 + (my - box[1]) * k)

    smoke = soft_oval(layer("boom_late"), 0.35).resize((2500, 640), Image.LANCZOS)
    put(base, faded(smoke, 0.8), muzzle[0] + 1050, muzzle[1])
    jet = soft_oval(layer("boom_mid"), 0.4)
    put(base, jet.resize((1700, 600), Image.LANCZOS), muzzle[0] + 640, muzzle[1])
    put(base, soft_oval(layer("boom_early"), 0.5).resize((900, 560), Image.LANCZOS), muzzle[0] + 170, muzzle[1])
    speed_lines(base, muzzle[0], muzzle[1], 46, 700, 1900, (255, 214, 238), squash=0.3, width=(4, 12), arc=(-0.6, 0.6))
    flash = layer("shot")
    put(base, flash.resize((flash.width * 7 // 10, flash.height * 7 // 10), Image.LANCZOS), muzzle[0] + 40, muzzle[1])
    halo(base, gun, gx, gy, (0, 0, 0), 16, 1.8)
    put(base, gun, gx, gy)

    title(base, 1405, MID, 1200)
    figure(base, "fly_vanguard_natural", 2290, MID - 5, 420, trail_from=muzzle)
    return base


def everybody_yeets(cast, seed=7):
    base = steel(0.8)
    fire = soft_oval(layer("boom_mid"), 0.45)
    put(base, faded(soft_oval(layer("boom_late"), 0.4).resize((2700, 1350), Image.LANCZOS), 0.75), W / 2, MID)
    put(base, fire.resize((2150, 1100), Image.LANCZOS), W / 2, MID)
    speed_lines(base, W / 2, MID, 60, 820, 1450, (255, 214, 238), seed=seed, squash=0.62, width=(4, 10))
    # (centre x, centre y, size): all inside the desktop band, spread so each reads as thrown outward
    spots = [(205, MID + 35, 390), (515, MID - 35, 390), (2025, MID + 70, 340), (2235, MID - 70, 330), (2445, MID + 45, 320)]
    for name, (x, y, size) in zip(cast, spots):
        figure(base, name, x, y, size)
    title(base, 1270, MID - 40, 1160)
    tag = lettering("RECOIL. LAUNCH. REPEAT.", 70, BONE, stroke=7, spacing=5)
    halo(base, tag, 1280, MID + 118, (0, 0, 0), 20, 2.5)
    put(base, tag, 1280, MID + 118)
    return base


def steel_and_stamps():
    base = steel(1.25)
    for cx, cy, size, k in [(400, MID, 700, 0.5), (2160, MID, 700, 0.5), (1280, MID + 60, 1100, 0.3)]:
        glow = Image.new("RGBA", (size * 2, size), PINK + (0,))
        glow.putalpha(Image.radial_gradient("L").resize(glow.size).point(lambda v: int(max(0, 1 - v / 128) ** 1.4 * k * 255)))
        put(base, glow, cx, cy)
    title(base, 1280, MID, 1240)
    put(base, stamp("YEET!", 92, -10, "solid"), 710, MID - 137)
    put(base, stamp("BONK!", 84, 8, "box"), 1860, MID - 137)
    put(base, stamp("KABOOM!", 84, -5, "box"), 1500, MID + 138)
    return base


# ---------------------------------------------------------------- profile pictures
def pink_disc(seed):
    base = Image.new("RGBA", (800, 800), (150, 0, 88, 255))
    glow = ImageChops.invert(Image.radial_gradient("L").resize((1100, 1100)))
    light = Image.new("RGBA", (1100, 1100), (255, 96, 188, 0))
    light.putalpha(glow.point(lambda v: min(255, int(v * 1.35))))
    put(base, light, 400, 360)
    speed_lines(base, 400, 400, 80, 270, 620, (255, 224, 243), seed=seed, width=(6, 22))
    return base


def face(name, scale, cx, cy, seed):
    base = pink_disc(seed)
    im = fit(layer(name), width=round(800 * scale))
    halo(base, im, cx, cy, (40, 0, 30), 18, 1.1, dx=-10, dy=14)
    put(base, im, cx, cy)
    return base


def turned(point, size, angle, k):
    """Where a point of a layer lands after rotating the layer `angle` degrees about its middle and scaling by k."""
    a = math.radians(angle)
    x, y = point[0] - size[0] / 2, point[1] - size[1] / 2
    return (x * math.cos(a) + y * math.sin(a)) * k, (-x * math.sin(a) + y * math.cos(a)) * k


def flail():
    base = pink_disc(21)
    im = layer("silly_flail").rotate(13, resample=Image.BICUBIC, expand=True)
    im = fit(im, width=round(im.width * 0.585))
    halo(base, im, 400, 500, (40, 0, 30), 18, 1.1, dx=-10, dy=14)
    put(base, im, 400, 500)
    return base


def launch():
    base = pink_disc(22)
    raw = layer("silly_launch")
    muzzle = json.load(open(f"{LAYERS}/muzzle.json"))["silly_launch"]
    angle = 34  # tips the gun down and back, so he is riding the blast up and to the right
    box = raw.getchannel("A").point(lambda a: 255 if a > 8 else 0).getbbox()
    im = raw.rotate(angle, resample=Image.BICUBIC, expand=True)
    solid = im.getchannel("A").point(lambda a: 255 if a > 8 else 0).getbbox()
    k = 610 / max(solid[2] - solid[0], solid[3] - solid[1])
    mid = ((solid[0] + solid[2]) / 2 - im.width / 2, (solid[1] + solid[3]) / 2 - im.height / 2)
    im = fit(im, width=round(im.width * k))
    cx, cy = 450 - mid[0] * k, 365 - mid[1] * k  # the figure sits a little up and right: the blast needs room
    dx, dy = turned(muzzle, raw.size, angle, k)
    at = (cx + dx, cy + dy)
    ahead = (-math.cos(math.radians(angle)), math.sin(math.radians(angle)))  # where the barrels point
    side = min(layer("boom_early").size)
    fire = layer("boom_early")
    fire = fire.crop(((fire.width - side) // 2, 0, (fire.width + side) // 2, side))
    put(base, soft_oval(fire, 0.55).resize((470, 470), Image.LANCZOS), at[0] + ahead[0] * 130, at[1] + ahead[1] * 130)
    halo(base, im, cx, cy, (40, 0, 30), 16, 1.2, dx=-8, dy=12)
    put(base, im, cx, cy)
    shot = cut("shot")
    side = min(shot.size)
    put(base, fit(soft_oval(shot.crop((0, 0, side, side)), 0.6), width=240), at[0] + ahead[0] * 55, at[1] + ahead[1] * 55)
    return base


def barrels():
    """The Boomstick's two bores head-on. Painted: the game's low-poly gun does not hold up this close."""
    k = 4  # drawn large and shrunk, for smooth edges
    size = (600 * k, 440 * k)
    grit = Image.open(f"{UI}/dark_metal.webp").convert("L").resize(size, Image.LANCZOS)

    def disc(box):
        m = Image.new("L", size)
        ImageDraw.Draw(m).ellipse([v * k for v in box], fill=255)
        return m

    def shade(mask, top, bottom, rough=0.35):
        ramp = Image.linear_gradient("L").resize(size)
        col = Image.composite(Image.new("RGB", size, bottom), Image.new("RGB", size, top), ramp)
        col = Image.blend(col, ImageChops.overlay(col, grit.convert("RGB")), rough)
        out = col.convert("RGBA")
        out.putalpha(mask)
        return out

    im = Image.new("RGBA", size)
    wood = Image.new("L", size)  # the forearm under the barrels: what says "shotgun" and not "binoculars"
    ImageDraw.Draw(wood).rounded_rectangle([v * k for v in (150, 240, 450, 436)], radius=92 * k, fill=255)
    im.alpha_composite(shade(wood, (205, 112, 60), (112, 52, 28), 0.2))
    bead = Image.new("L", size)
    d = ImageDraw.Draw(bead)
    d.rounded_rectangle([v * k for v in (272, 40, 328, 150)], radius=14 * k, fill=255)
    im.alpha_composite(shade(bead, (170, 164, 160), (60, 54, 56)))
    im.alpha_composite(shade(disc((276, 12, 324, 60)), (255, 224, 160), (160, 104, 46), 0.1))  # the brass bead
    for cx in (162, 438):
        cy = 220
        ring = lambda r, dy=0: (cx - r, cy - r + dy, cx + r, cy + r + dy)
        im.alpha_composite(shade(disc(ring(142)), (232, 226, 220), (52, 46, 50), 0.5))
        im.alpha_composite(shade(disc(ring(116)), (40, 34, 38), (196, 186, 180)))
        im.alpha_composite(shade(disc(ring(104)), (2, 0, 2), (46, 24, 36), 0.15))
        for r, dy, c in ((86, -7, (18, 9, 15)), (66, -13, (8, 3, 8)), (48, -17, (0, 0, 0))):  # the tube going away
            im.alpha_composite(shade(disc(ring(r, dy)), c, c, 0))
        d = ImageDraw.Draw(im)
        d.arc([v * k for v in ring(130)], 195, 295, fill=(255, 255, 255, 215), width=7 * k)
        d.arc([v * k for v in ring(132)], 20, 130, fill=PINK + (255,), width=8 * k)
    return im.resize((600, 440), Image.LANCZOS)


def down_the_barrel():
    base = Image.new("RGBA", (800, 800), (14, 8, 14, 255))
    fire = layer("boom_mid")
    side = fire.height
    fire = fire.crop(((fire.width - side) // 2, 0, (fire.width + side) // 2, side)).resize((1000, 1000), Image.LANCZOS)
    ring = Image.radial_gradient("L").resize((1000, 1000)).point(lambda v: max(0, min(255, (v - 112) * 6)))
    for turn, k in ((0, 1.0), (90, 0.9), (200, 0.8)):  # three turns of the same fireball close the ring
        f = fire.rotate(turn, resample=Image.BICUBIC)
        f.putalpha(ImageChops.multiply(f.getchannel("A"), ring))
        put(base, faded(f, k), 400, 400)
    speed_lines(base, 400, 400, 60, 300, 600, (255, 214, 238), seed=3, width=(4, 14))
    gun = fit(barrels(), width=640)
    halo(base, gun, 400, 420, PINK, 30, 1.6)
    halo(base, gun, 400, 420, (0, 0, 0), 8, 1.6)
    put(base, gun, 400, 420)
    shot = cut("shot")  # the right barrel is going off
    side = min(shot.size)
    blast = fit(soft_oval(shot.crop((0, 0, side, side)), 0.6), width=470)
    put(base, blast, 400 + 147, 420)
    return base


# ---------------------------------------------------------------- check sheets
def crops_sheet(banners):
    """Each banner as a TV, a desktop and a phone show it."""
    label = ImageFont.truetype(STENCIL, 22)
    rows = []
    for name, im in banners.items():
        row = Image.new("RGB", (1620, 300), (24, 24, 28))
        d = ImageDraw.Draw(row)
        d.text((12, 6), name, font=label, fill=(255, 255, 255))
        x = 12
        for what, box, height in (("TV", (0, 0, W, H), 240), ("desktop", DESKTOP, 130), ("phone", PHONE, 130)):
            view = fit(im.crop(box).convert("RGB"), height=height)
            if what == "desktop":
                view = fit(view, width=640)
            if what == "phone":
                view = fit(view, width=480)
            row.paste(view, (x, 40))
            d.text((x, 44 + view.height), what, font=label, fill=(180, 180, 190))
            x += view.width + 16
        rows.append(row)
    sheet = Image.new("RGB", (1620, 300 * len(rows)))
    for i, row in enumerate(rows):
        sheet.paste(row, (0, 300 * i))
    return sheet


def avatar_sheet(avatars):
    """The profile pictures circle-cropped at channel-page size and at comment size."""
    label = ImageFont.truetype(STENCIL, 26)
    sheet = Image.new("RGB", (300 * len(avatars) + 20, 470), (15, 15, 15))
    d = ImageDraw.Draw(sheet)
    for i, (name, im) in enumerate(avatars.items()):
        x = 20 + 300 * i
        for size, at in ((260, (x, 20)), (88, (x + 40, 315)), (40, (x + 170, 340))):
            big = im.convert("RGB").resize((size, size), Image.LANCZOS)
            mask = Image.new("L", (size * 4, size * 4))
            ImageDraw.Draw(mask).ellipse((0, 0, size * 4, size * 4), fill=255)
            sheet.paste(big, at, mask.resize((size, size), Image.LANCZOS))
        d.text((x, 425), name, font=label, fill=(255, 255, 255))
    return sheet


def main():
    os.makedirs(OUT, exist_ok=True)
    banners = {
        "banner_1_blown_away": blown_away(),
        "banner_2_everybody_yeets": everybody_yeets(["fly_ninja", "fly_viking", "fly_samurai", "fly_robot", "fly_alien"]),
        "banner_2b_everybody_yeets_humans": everybody_yeets(["fly_ninja", "fly_viking", "fly_samurai", "fly_widow", "fly_vanguard_natural"]),
        "banner_3_steel_and_stamps": steel_and_stamps(),
    }
    for name, im in banners.items():
        im.convert("RGB").save(f"{OUT}/{name}.png", optimize=True)
    avatars = {
        "A_alien": face("head_alien", 0.93, 405, 430, 11),
        "A_black_widow": face("head_widow", 1.1, 385, 440, 12),
        "A_vanguard": face("head_vanguard_natural", 1.08, 395, 420, 13),
        "A_vanguard_ingame": face("head_vanguard", 1.08, 395, 420, 13),
        "C_down_the_barrel": down_the_barrel(),
        "D_vanguard_flail": flail(),
        "E_vanguard_launch": launch(),
    }
    for name, im in avatars.items():
        im.convert("RGB").save(f"{OUT}/profile_{name}.png", optimize=True)
    crops_sheet(banners).save(f"{OUT}/check_banners.jpg", quality=92)
    avatar_sheet(avatars).save(f"{OUT}/check_profiles.jpg", quality=92)
    for f in sorted(os.listdir(OUT)):
        if f.startswith(("banner", "profile")):
            print(f, os.path.getsize(f"{OUT}/{f}") // 1024, "KB")


if __name__ == "__main__":
    main()
