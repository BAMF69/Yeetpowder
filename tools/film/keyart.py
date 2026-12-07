# ---------------------------------------------------------------------------
# keyart.py
# Purpose : A second sizzle that follows the original key art video (yeetpowder-recoil-sizzle.mp4): a pink gunshot
#           that opens onto the first frame, Boomstick recoil through the doors, Gatling Copter take-off and crash, Reaper's backflip and landing, then the title.
#           Cut from footage that already exists; nothing is re-filmed.
# Usage   : node tools/film/blast.mjs (once), then python tools/film/keyart.py   writes captures/film/out/yeetpowder_keyart_v3.mp4 and _vertical.mp4
# Notes   : Needs the reel takes (captures/film/v3) and the Isaac Yeeton trailer's takes and stamp lettering in the
#           sibling checkout ../repo-trailer (local only, branch marketing/yeeton-trailer). Shares edit.py's
#           encoder, impact moves, mix and delivery.
# Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
# ---------------------------------------------------------------------------
import json, os, shutil, sys
from PIL import Image, ImageDraw, ImageFilter
import edit

TRAILER = os.path.join(os.path.dirname(edit.ROOT), "repo-trailer")
CAP = os.path.join(TRAILER, "captures", "trailer")
LEAD = round(edit.BEAT)   # the gunshot's beat: it opens onto the first frame, held until the beat is over
MUZZLE = (950, 500)       # where the shot goes off: on the shooter in the first frame
REEL_TAKES = {"copter_tp"}  # everything else is the trailer's
LIFT = {"boom_tp": 1.2, "boom_side": 1.2, "reaper_tp": 1.15}  # the yard and warehouse are filmed dim
ZOOM = {"boom_tp": (1.55, 930, 600), "boom_side": (1.12, 960, 540), "copter_crash": (1.5, 960, 640),
        "reaper_tp": (1.12, 960, 520)}  # framing closer than the take: (zoom, centre x, centre y)

# (take, take frames, ends on a beat). The backflip was filmed at quarter speed, which only moves on every other
# frame, so frames 72-110 are taken two at a time: half speed and smooth.
CUT = [
    ("boom_tp", range(87, 110), False),
    ("boom_side", range(108, 134), False),
    ("boom_side", range(155, 222), True),
    ("copter_tp", range(4, 166), True),
    ("copter_crash", range(572, 666), True),
    ("reaper_tp", [*range(58, 72), *range(72, 111, 2), *range(111, 270)], False),  # held to the take's end, past the landing's line
]
HITS = {
    "boom_tp": [(90, 1.0, (0.5, 0.5))], "boom_side": [(157, 1.0, (0.55, 0.45))], "copter_tp": [(16, 0.5, (0.5, 0.4))],
    "copter_crash": [(596, 1.0, (0.5, 0.6))], "reaper_tp": [(66, 1.0, (0.45, 0.5)), (168, 0.6, (0.5, 0.65))],
}
# "reveal" is the opening beat. "Look at that air" follows the Gatling Copter call (BAMF69).
LINES = [("reveal", 2, "vo_got_ko_h"), ("copter_tp", 16, "vo_gatling_copter"), ("copter_tp", 60, "vo_big_air"),
         ("reaper_tp", 66, "vo_yeetreap"), ("reaper_tp", 168, "vo_hero_landing")]
BOOSTS = [("boom_tp", 90, "kaboom", -3), ("boom_side", 157, "kaboom", -6), ("copter_crash", 596, "kaboom", -2),
          ("reaper_tp", 66, "kaboom", -6)]
# (take, take frame, word, x, y, frames shown, look): the Gatling's stamp is already in its take
STAMPS = [("boom_tp", 90, "YEET!", 1360, 330, 46, dict()),
          ("copter_crash", 596, "BOOM!", 960, 250, 56, dict(style="burst", size=140)),
          ("reaper_tp", 66, "YEETREAP!", 960, 905, 70, dict(style="burst", size=118, tilt=-5)),
          ("reaper_tp", 168, "HERO LANDING!", 960, 210, 101, dict(size=140))]


def sounds_of(take):
    if take == "reveal":
        return []
    path = os.path.join(edit.TAKES, take, "sounds.json") if take in REEL_TAKES else os.path.join(CAP, take, "log.json")
    with open(path) as f:
        return json.load(f)["sounds"]


def source(take, n):
    folder = edit.TAKES if take in REEL_TAKES else CAP
    path = os.path.join(folder, take, f"f_{n:05d}.jpg")
    if not os.path.exists(path):
        sys.exit(f"missing footage: {path}")
    im = Image.open(path).convert("RGB")
    if take not in REEL_TAKES:
        im.paste(im.crop((6, 22, 36, 38)), (6, 6))  # a stray HUD sliver in the trailer takes' top left corner
    if take in LIFT:
        im = im.point([round(255 * (v / 255) ** (1 / LIFT[take])) for v in range(256)] * 3)
    if take in ZOOM:
        z, x, y = ZOOM[take]
        w, h = edit.W / z, edit.H / z
        left, top = min(max(x - w / 2, 0), edit.W - w), min(max(y - h / 2, 0), edit.H - h)
        im = im.resize((edit.W, edit.H), Image.BICUBIC, box=(left, top, left + w, top + h))
    return im


def reveal(first, k):
    """Opening frame k: black, then a hole the gunshot blows open onto the first frame of the cut."""
    # a small settle, so the frame is never frozen; it ends exactly on the first frame of the shot
    z = 1 + 0.05 * (1 - k / LEAD) ** 2
    w, h = first.width / z, first.height / z
    first = first.resize(first.size, Image.BICUBIC, box=((first.width - w) / 2, (first.height - h) / 2, (first.width + w) / 2, (first.height + h) / 2))
    u = min(max((k - 2) / 15, 0.0), 1.0)
    if u >= 1:
        return first
    x, y = MUZZLE
    r = 2200 * u * u * (3 - 2 * u)
    if not r:
        return Image.new("RGB", first.size)
    box = [(x - r) / 4, (y - r) / 4, (x + r) / 4, (y + r) / 4]
    small = (edit.W // 4, edit.H // 4)
    hole = Image.new("L", small, 0)
    ImageDraw.Draw(hole).ellipse(box, fill=255)
    out = Image.composite(first, Image.new("RGB", first.size), hole.filter(ImageFilter.GaussianBlur(3)).resize(first.size))
    rim = Image.new("RGBA", small, (0, 0, 0, 0))
    ImageDraw.Draw(rim).ellipse(box, outline=(255, 46, 136, 255), width=12)
    rim = rim.filter(ImageFilter.GaussianBlur(4)).resize(first.size, Image.BILINEAR)
    return Image.alpha_composite(out.convert("RGBA"), rim).convert("RGB")


def gunshot(im, k):
    """The muzzle burst and its smoke, over the opening and a little way into the action."""
    path = os.path.join(edit.BLAST, f"s_{k:05d}.png")
    if not os.path.exists(path):
        return im
    layer = Image.new("RGBA", im.size)
    layer.paste(Image.open(path).convert("RGBA"), (MUZZLE[0] - edit.W // 2, MUZZLE[1] - edit.H // 2))
    fade = min(max((LEAD - k) / 8, 0.0), 1.0)  # gone before the action starts, so the shooter is clear
    layer.putalpha(layer.getchannel("A").point(lambda a: int(a * fade)))
    return Image.alpha_composite(im.convert("RGBA"), layer).convert("RGB")


def plan():
    pieces, frame = [("reveal", list(range(LEAD)))], LEAD
    for take, frames, on_beat in CUT:
        frames = list(frames)
        if on_beat:  # trim back to the nearest beat so the next act starts on one
            end = int((frame + len(frames)) / edit.BEAT) * edit.BEAT
            frames = frames[:round(end) - frame]
        pieces.append((take, frames))
        frame += len(frames)
    return pieces


def main():
    sys.path.insert(0, os.path.join(TRAILER, "tools", "film"))
    import titles  # the trailer's stamp lettering
    os.chdir(edit.ROOT)
    edit.WORK = os.path.join(edit.OUT, "work_keyart")
    edit.LEAD, edit.VOICE_TEMPO = 0, 1.0
    edit.OPENING = [(0.0, "gun_shotgun", 3), (0.0, "kaboom", -4)]
    if not os.path.exists(os.path.join(edit.BLAST, "s_00000.png")):
        sys.exit("no gunshot frames: run node tools/film/blast.mjs")
    edit.HITS, edit.LINES, edit.BOOSTS, edit.sounds_of = HITS, LINES, BOOSTS, sounds_of
    shutil.rmtree(edit.WORK, ignore_errors=True)
    os.makedirs(edit.WORK)
    pieces = plan()
    where, t = {}, 0
    for take, frames in pieces:
        for i, n in enumerate(frames):
            where.setdefault((take, n), t + i)
        t += len(frames)
    body = t
    cards = [(where[(take, n)], length, titles.Stamp(word, x, y, **look)) for take, n, word, x, y, length, look in STAMPS]
    silent, window = os.path.join(edit.WORK, "picture.mp4"), os.path.join(edit.WORK, "tall_body.mp4")
    enc, tall = edit.encoder(edit.W, silent), edit.encoder(edit.TALL_W, window)
    k = 0
    opener, shot = pieces[1]
    first = edit.finish(source(opener, shot[0]), opener, shot[0], 0, len(shot))
    for take, frames in pieces:
        print(f"  {k / edit.FPS:5.2f}s  {take:12s} frames {frames[0]}-{frames[-1]}")
        for i, n in enumerate(frames):
            im = reveal(first, k) if take == "reveal" else edit.finish(source(take, n), take, n, i, len(frames))
            im = gunshot(im, k)
            for at, length, card in cards:
                if at <= k < at + length:
                    card(im, k - at, length)
            enc.stdin.write(im.tobytes())
            tall.stdin.write(edit.tall_window(im, None).tobytes())
            k += 1
    tail = edit.title(enc, edit.OUTRO)
    for proc in (enc, tall):
        proc.stdin.close()
        if proc.wait():
            sys.exit("encoding the picture failed")
    edit.deliver("yeetpowder_keyart_v3", pieces, silent, window, body, tail, edit.OUTRO, edit.OUTRO_TALL)


if __name__ == "__main__":
    main()

# ---------------------------------------------------------------------------
# end of keyart.py
# ---------------------------------------------------------------------------
