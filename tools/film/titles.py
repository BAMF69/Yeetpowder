# The Isaac Yeeton quote cards and stamps, one entrance each, drawn over a finished frame. Used by edit.py.
#   Gunfire(text)  words fired onto the screen one round at a time, each leaving cracks and a pink spray
#   Stamp(word)    a stencil stamp slammed over the action
#   Fade(text)     a slow rise and fade in the bottom half
#   Blast(text)    the whole card slams in with a flash, a shock ring and sparks
# Each is called as card(image, k, n): k frames since it started, n frames it stays. Seeded, so renders repeat.
import math, random
from PIL import Image, ImageDraw, ImageFont

W, H = 1920, 1080
CREAM, GOLD, PINK = (248, 244, 232), (228, 184, 92), (255, 70, 170)
WHO = "\u2014  I S A A C   Y E E T O N"
STENCIL = "src/shell/fonts/BlackOpsOne-Regular.ttf"  # the game's own stamp face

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


def starburst(rng, cx, cy, r_in, r_out, points=22):
    return [(cx + math.cos(i / points / 2 * math.tau) * (rng.uniform(0.8, 1.25) * (r_out if i % 2 == 0 else r_in)),
             cy + math.sin(i / points / 2 * math.tau) * (rng.uniform(0.8, 1.25) * (r_out if i % 2 == 0 else r_in)) * 0.62)
            for i in range(points * 2)]


class Gunfire:
    """Each word is a round fired at the glass: it streaks in from the muzzle, cracks the screen and sprays pink."""
    MUZZLE = (1560, 1040)
    EVERY, FLIGHT = 5, 4  # frames between shots, and in the air

    def __init__(self, lines, top=110, size=106, seed=23):
        rng = random.Random(seed)
        f, f2 = ImageFont.truetype(STENCIL, size), ImageFont.truetype(STENCIL, 46)
        rows = [("\u201c" if i == 0 else "") + l + ("\u201d" if i == len(lines) - 1 else "") for i, l in enumerate(lines)]
        self.band = band(top - 20, top + len(lines) * 128 + 70, 135)
        self.words = []
        for r, row in enumerate(rows):
            words = row.split()
            x = (W - f.getlength(row) - 14 * (len(words) - 1)) / 2
            for i, word in enumerate(words):
                side = -1 if i == 0 else 1 if i == len(words) - 1 else 0
                self.words.append(self._round(rng, word, f, CREAM, 6, x, top + r * 128, side))
                x += f.getlength(word + " ") + 14
        self.words.append(self._round(rng, "- ISAAC YEETON", f2, GOLD, 4, (W - f2.getlength("- ISAAC YEETON")) / 2, top + len(rows) * 128 + 22, 0))
        for n, w in enumerate(self.words):
            w["at"] = n * self.EVERY

    def _round(self, rng, text, f, fill, stroke, x, y, side):
        sprite, (ox, oy) = word_layer(text, f, fill, stroke)
        cx, cy = x + ox + sprite.width / 2, y + oy + sprite.height / 2
        # what the hit leaves on the screen: a pink spray, cracks and the hole
        pad = 150
        mark = Image.new("RGBA", (sprite.width + pad * 2, sprite.height + pad * 2), (0, 0, 0, 0))
        d = ImageDraw.Draw(mark)
        mx, my = mark.width / 2, mark.height / 2
        d.polygon(starburst(rng, mx, my, sprite.width * 0.34, sprite.width * 0.56 + 30), fill=PINK + (80,))
        for _ in range(20):
            a, far, dot = rng.uniform(0, math.tau), rng.uniform(0.5, 0.78), rng.uniform(3, 12)
            px, py = mx + math.cos(a) * (sprite.width * far + 20), my + math.sin(a) * (sprite.height * far + 20)
            d.ellipse((px - dot, py - dot, px + dot, py + dot), fill=PINK + (190,))
        hx, hy = mx + side * (sprite.width / 2 + 26), my + rng.uniform(-30, 30)
        for _ in range(7 if side else 0):
            a, px, py = rng.uniform(0, math.tau), hx, hy
            for _ in range(3):
                nx, ny = px + math.cos(a) * rng.uniform(14, 36), py + math.sin(a) * rng.uniform(14, 36)
                d.line((px, py, nx, ny), fill=(255, 255, 255, 175), width=2)
                px, py, a = nx, ny, a + rng.uniform(-0.6, 0.6)
        if side:
            d.ellipse((hx - 15, hy - 15, hx + 15, hy + 15), fill=(235, 235, 240, 200))
            d.ellipse((hx - 9, hy - 9, hx + 9, hy + 9), fill=(10, 6, 12, 255))
        return dict(sprite=sprite, mark=mark, x=cx, y=cy, tilt=rng.uniform(-2.5, 2.5))

    def __call__(self, im, k, n):
        leave = clamp((k - (n - 14)) / 14)
        put(im, self.band, 0, 0, smooth(k / 18) * (1 - leave))
        shake_x = shake_y = 0.0
        for w in self.words:
            since = k - w["at"] - self.FLIGHT
            if 0 <= since < 12:
                d = math.exp(-since / 3)
                shake_x += 9 * d * math.sin(since * 2.4 + w["at"])
                shake_y += 11 * d * math.cos(since * 2.1)
        for w in self.words:  # marks first, so no spray covers a neighbouring word
            if k - w["at"] >= self.FLIGHT:
                put(im, w["mark"], w["x"] - w["mark"].width / 2 + shake_x, w["y"] - w["mark"].height / 2 + shake_y, (1 - leave) * 0.95)
        for w in self.words:
            age = k - w["at"]
            if age < 0:
                continue
            if age < self.FLIGHT:  # in the air: a smear from the muzzle
                for ghost, alpha in ((-0.5, 0.2), (-0.25, 0.4), (0, 1.0)):
                    p = clamp((age + 1) / (self.FLIGHT + 1) + ghost * 0.4)
                    x = self.MUZZLE[0] + (w["x"] - self.MUZZLE[0]) * p
                    y = self.MUZZLE[1] + (w["y"] - self.MUZZLE[1]) * p
                    size = 0.2 + 1.2 * p
                    s = w["sprite"].resize((int(w["sprite"].width * size), int(w["sprite"].height * size)), Image.BILINEAR)
                    put(im, s, x - s.width / 2, y - s.height / 2, alpha)
                continue
            since = age - self.FLIGHT
            size = 1 + 0.22 * math.exp(-since / 2.5) + 0.3 * leave
            s = w["sprite"]
            if size > 1.004:
                s = s.resize((int(s.width * size), int(s.height * size)), Image.BILINEAR)
            s = s.rotate(w["tilt"], resample=Image.BICUBIC, expand=True)
            put(im, s, w["x"] - s.width / 2 + shake_x, w["y"] - s.height / 2 + shake_y, 1 - leave)
            if since < 4:  # the strike itself
                flash = Image.new("RGBA", (260, 180), (0, 0, 0, 0))
                ImageDraw.Draw(flash).polygon(starburst(random.Random(w["at"]), 130, 90, 20, 100, 9), fill=(255, 236, 246, 220))
                put(im, flash, w["x"] - 130, w["y"] - 90, 0.8 * (1 - since / 4))


class Stamp:
    """The game's own stencil stamps, slammed on over the action. style: box, burst (pink starburst) or pink."""

    def __init__(self, text, x, y, size=120, tilt=-7, style="box", seed=3):
        f = ImageFont.truetype(STENCIL, size)
        colour = PINK if style == "pink" else CREAM
        word, _ = word_layer(text, f, colour, 7, pad=20)
        w, h = word.width + 60, word.height + 30
        card = Image.new("RGBA", (int(w * 1.7), int(h * 2.6)), (0, 0, 0, 0))
        d = ImageDraw.Draw(card)
        cx, cy = card.width / 2, card.height / 2
        if style == "burst":
            rng = random.Random(seed)
            d.polygon(starburst(rng, cx, cy, w * 0.52, w * 0.74, 14), fill=PINK + (235,), outline=(30, 8, 24, 255))
        else:
            box = (cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2)
            d.rectangle(box, fill=(18, 12, 20, 150), outline=colour + (255,), width=10)
        card.alpha_composite(word, (int(cx - word.width / 2), int(cy - word.height / 2)))
        self.card = card.rotate(-tilt, resample=Image.BICUBIC, expand=True)
        self.x, self.y = x, y

    def __call__(self, im, k, n):
        leave = clamp((k - (n - 10)) / 10)
        scale = 1 + 1.3 * max(0.0, 1 - k / 5) ** 2
        if k >= 5:
            scale = 1 - 0.07 * math.exp(-(k - 5) / 4) * math.cos((k - 5) / 2)
        scale *= 1 + 0.2 * leave
        s = self.card
        if abs(scale - 1) > 0.004:
            s = s.resize((int(s.width * scale), int(s.height * scale)), Image.BILINEAR)
        put(im, s, self.x - s.width / 2, self.y - s.height / 2, min(1, 0.4 + k / 5) * (1 - leave))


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
