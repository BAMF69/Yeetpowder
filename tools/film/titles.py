# The Isaac Yeeton quote cards, one entrance each, drawn over a finished frame. Used by edit.py.
#   Explode(text)  letters burst out of the shot, tumble and land; a jolt can rattle them; they blow apart on the way out
#   Fade(text)     a slow rise and fade in the bottom half
#   Blast(text)    the whole card slams in with a flash, a shock ring and sparks
# Each is called as card(image, k, n): k frames since it started, n frames it stays. Seeded, so renders repeat.
import math, random
from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1920, 1080
CREAM, GOLD, PINK = (248, 244, 232), (228, 184, 92), (255, 70, 170)
WHO = "\u2014  I S A A C   Y E E T O N"

def font(name, size):
    return ImageFont.truetype(f"C:/Windows/Fonts/{name}", size)

def clamp(v):
    return max(0.0, min(1.0, v))

def smooth(v):
    v = clamp(v)
    return v * v * (3 - 2 * v)

def ease_out(v):
    return 1 - (1 - clamp(v)) ** 3

def faded(layer, k):
    if k >= 1:
        return layer
    out = layer.copy()
    out.putalpha(out.getchannel("A").point(lambda v: int(v * clamp(k))))
    return out

def put(im, layer, x, y, k=1.0):
    if k > 0.01:
        layer = faded(layer, k)
        im.paste(layer, (int(round(x)), int(round(y))), layer)

def band(top, bottom, strength, soft=140):
    """A soft dark strip so the words read over bright footage."""
    col = Image.new("L", (1, H))
    for y in range(H):
        col.putpixel((0, y), int(strength * clamp(min((y - top + soft) / soft, (bottom + soft - y) / soft))))
    out = Image.new("RGBA", (W, H), (8, 4, 10, 0))
    out.putalpha(col.resize((W, H)))
    return out

def word_layer(text, f, fill, stroke=0, pad=24):
    """Text on its own transparent layer: a drop shadow, then the letters."""
    probe = ImageDraw.Draw(Image.new("RGBA", (1, 1)))
    x0, y0, x1, y1 = probe.textbbox((0, 0), text, font=f, stroke_width=stroke)
    im = Image.new("RGBA", (int(x1 - x0) + pad * 2, int(y1 - y0) + pad * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    at = (pad - x0, pad - y0)
    d.text((at[0] + 5, at[1] + 6), text, font=f, fill=(0, 0, 0, 200), stroke_width=stroke, stroke_fill=(0, 0, 0, 200))
    d.text(at, text, font=f, fill=fill + (255,), stroke_width=stroke, stroke_fill=(30, 8, 24, 255))
    return im, (x0 - pad, y0 - pad)


class Explode:
    BURST = (960, 600)  # about where the blast leaves the gun

    def __init__(self, lines, top=92, size=104, jolts=(), seed=11):
        self.jolts = jolts  # frames (since the start) at which something hits hard
        rng = random.Random(seed)
        self.band = band(top, top + len(lines) * 124 + 70, 120)
        self.glyphs = []
        rows = [(f"\u201c{lines[0]}", font("georgiab.ttf", size), CREAM, 3, top)]
        rows += [(l + ("\u201d" if i == len(lines) - 2 else ""), font("georgiab.ttf", size), CREAM, 3, top + (i + 1) * 124)
                 for i, l in enumerate(lines[1:])]
        rows.append((WHO, font("georgia.ttf", 44), GOLD, 2, top + len(lines) * 124 + 26))
        for text, f, fill, stroke, y in rows:
            left = (W - f.getlength(text)) / 2
            for i, ch in enumerate(text):
                if ch == " ":
                    continue
                sprite, (ox, oy) = word_layer(ch, f, fill, stroke)
                home = (left + f.getlength(text[:i]) + ox + sprite.width / 2, y + oy + sprite.height / 2)
                self.glyphs.append(dict(
                    sprite=sprite, home=home, delay=rng.uniform(0, 5), flight=rng.uniform(17, 25),
                    spin=rng.choice((-1, 1)) * rng.uniform(220, 640), arc=rng.uniform(20, 150), swerve=rng.uniform(-170, 170),
                    out=rng.uniform(-1, 1), shake=(rng.uniform(-1, 1), rng.uniform(-1, 1))))

    def __call__(self, im, k, n):
        leave = clamp((k - (n - 16)) / 16)
        if k < 9:  # the pink flash the letters come out of
            glow = Image.new("L", (W // 8, H // 8), 0)
            cx, cy, r = self.BURST[0] / 8, self.BURST[1] / 8, 12 + k * 6
            star = [(cx + math.cos(i / 28 * math.tau) * r * (1.5 if i % 2 else 0.6), cy + math.sin(i / 28 * math.tau) * r * (1.2 if i % 2 else 0.5))
                    for i in range(28)]
            ImageDraw.Draw(glow).polygon(star, fill=int(215 * (1 - k / 9)))
            im.paste(Image.new("RGB", (W, H), (255, 130, 200)), (0, 0), glow.filter(ImageFilter.GaussianBlur(3)).resize((W, H), Image.BILINEAR))
        put(im, self.band, 0, 0, smooth((k - 6) / 14) * (1 - leave))
        for g in self.glyphs:
            p = (k - g["delay"]) / g["flight"]
            if p <= 0:
                continue
            e = ease_out(p)
            hx, hy = g["home"]
            x = self.BURST[0] + (hx - self.BURST[0]) * e + math.sin(math.pi * clamp(p)) * g["swerve"]
            y = self.BURST[1] + (hy - self.BURST[1]) * e - math.sin(math.pi * clamp(p)) * g["arc"]
            turn = g["spin"] * (1 - e)
            scale = 0.25 + 0.75 * e + 0.3 * math.sin(math.pi * clamp(p))
            if p > 1:  # a small bounce on landing
                after = k - g["delay"] - g["flight"]
                y -= 18 * math.exp(-after / 5) * abs(math.sin(after / 2.6))
            for j in self.jolts:
                if k >= j:
                    d = math.exp(-(k - j) / 7)
                    x += g["shake"][0] * 34 * d * math.cos((k - j) * 1.7)
                    y += g["shake"][1] * 42 * d * math.sin((k - j) * 1.9 + 1)
                    turn += g["shake"][0] * 26 * d
            if leave:
                x += (hx - self.BURST[0]) * 0.9 * leave * leave + g["out"] * 260 * leave
                y += -240 * leave + 900 * leave * leave
                turn += g["spin"] * 0.7 * leave
            s = g["sprite"]
            if abs(scale - 1) > 0.01:
                s = s.resize((max(1, int(s.width * scale)), max(1, int(s.height * scale))), Image.BILINEAR)
            if abs(turn) > 0.3:
                s = s.rotate(turn, resample=Image.BICUBIC, expand=True)
            put(im, s, x - s.width / 2, y - s.height / 2, min(1, p * 4) * (1 - leave * leave))


class Fade:
    def __init__(self, lines, top=742, size=68):
        self.band = band(top - 10, H, 150, 190)
        f = font("georgiai.ttf", size)
        quoted = [("\u201c" if i == 0 else "") + l + ("\u201d" if i == len(lines) - 1 else "") for i, l in enumerate(lines)]
        self.lines = []
        for i, text in enumerate(quoted):
            layer, (ox, oy) = word_layer(text, f, CREAM)
            self.lines.append((layer, (W - f.getlength(text)) / 2 + ox, top + i * 92 + oy))
        self.rule_y = top + len(lines) * 92 + 26
        f2 = font("georgia.ttf", 36)
        layer, (ox, oy) = word_layer(WHO, f2, GOLD)
        self.who = (layer, (W - f2.getlength(WHO)) / 2 + ox, self.rule_y + 24 + oy)

    def __call__(self, im, k, n):
        leave = 1 - smooth((k - (n - 22)) / 22)
        put(im, self.band, 0, 0, smooth(k / 30) * leave)
        for i, (layer, x, y) in enumerate(self.lines):
            a = smooth((k - i * 8) / 34)
            put(im, layer, x, y + 20 * (1 - ease_out((k - i * 8) / 48)), a * leave)
        grow = ease_out((k - 18) / 36)
        if grow > 0 and leave > 0.05:
            rule = Image.new("RGBA", (max(2, int(240 * grow)), 3), (214, 170, 84, int(255 * leave)))
            put(im, rule, W / 2 - rule.width / 2, self.rule_y)
        layer, x, y = self.who
        put(im, layer, x, y, smooth((k - 22) / 30) * leave)


class Blast:
    HIT = 6  # frames from nowhere to landed

    def __init__(self, lines, top=64, size=92, seed=5):
        f, f2 = font("georgiaz.ttf", size), font("georgia.ttf", 40)
        card = Image.new("RGBA", (W, 460), (0, 0, 0, 0))
        quoted = [("\u201c" if i == 0 else "") + l + ("\u201d" if i == len(lines) - 1 else "") for i, l in enumerate(lines)]
        y = 30
        for text in quoted:
            layer, (ox, oy) = word_layer(text, f, CREAM, 6)
            card.alpha_composite(layer, (int((W - f.getlength(text)) / 2 + ox), int(y + oy)))
            y += 114
        card.alpha_composite(Image.new("RGBA", (260, 6), PINK + (255,)), (W // 2 - 130, y + 22))
        layer, (ox, oy) = word_layer(WHO, f2, GOLD, 3)
        card.alpha_composite(layer, (int((W - f2.getlength(WHO)) / 2 + ox), int(y + 48 + oy)))
        box = card.getbbox()
        self.card = card.crop(box)
        self.centre = (W / 2, top - 30 + (box[1] + box[3]) / 2)
        self.band = band(top, top + self.card.height - 20, 130)
        rng = random.Random(seed)
        self.sparks = [(rng.uniform(0, math.tau), rng.uniform(34, 120), rng.uniform(30, 130), rng.choice((PINK, CREAM, (255, 180, 220))))
                       for _ in range(90)]

    def __call__(self, im, k, n):
        leave = clamp((k - (n - 12)) / 12)
        cx, cy = self.centre
        since = k - self.HIT
        if since < 0:
            scale, alpha = 1 + 2.4 * (1 - k / self.HIT) ** 2, 0.35 + 0.65 * k / self.HIT
        else:  # it punches past its size and settles
            scale, alpha = 1 - 0.09 * math.exp(-since / 5) * math.cos(since / 2.2), 1.0
        scale *= 1 + 0.35 * leave * leave
        put(im, self.band, 0, 0, smooth(k / 8) * (1 - leave))
        if 0 <= since < 22:
            fx = Image.new("RGBA", (W, H), (0, 0, 0, 0))
            d = ImageDraw.Draw(fx)
            r = 90 + 1100 * ease_out(since / 20)
            d.ellipse((cx - r, cy - r * 0.45, cx + r, cy + r * 0.45), outline=PINK + (int(230 * (1 - since / 22)),),
                      width=max(2, int(34 * (1 - since / 22))))
            for angle, speed, length, colour in self.sparks:
                r0 = 120 + speed * since
                r1 = r0 + length * (1 - since / 22)
                d.line((cx + math.cos(angle) * r0, cy + math.sin(angle) * r0 * 0.6, cx + math.cos(angle) * r1, cy + math.sin(angle) * r1 * 0.6),
                       fill=colour + (int(255 * (1 - since / 22)),), width=5)
            im.paste(fx, (0, 0), fx)
        s = self.card
        if abs(scale - 1) > 0.004:
            s = s.resize((int(s.width * scale), int(s.height * scale)), Image.BILINEAR)
        dx = dy = 0.0
        if since >= 0:
            d = math.exp(-since / 6)
            dx, dy = 26 * d * math.sin(since * 2.3), 18 * d * math.cos(since * 1.9)
        put(im, s, cx - s.width / 2 + dx, cy - s.height / 2 + dy, alpha * (1 - leave))
        if 0 <= since < 9:
            im.paste(Image.blend(im, Image.new("RGB", (W, H), (255, 205, 232)), 0.75 * (1 - since / 9)))
