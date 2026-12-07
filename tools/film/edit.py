# Cuts the Isaac Yeeton trailer from the frame-stepped takes in captures/trailer/ and rebuilds its sound
# from each take's log. Run from the repo root:  python tools/film/edit.py [--logo PATH] [--stills]
# Needs ffmpeg and Pillow. Writes captures/trailer/out/.
import array, json, math, os, random, subprocess, sys
from PIL import Image, ImageDraw, ImageFont

FPS, W, H, SR = 60, 1920, 1080, 48000
BPM = 168
BEAT = FPS * 60 / BPM  # frames
CAP = "captures/trailer"
OUT = f"{CAP}/out"
AUDIO = "public/assets/audio"
MUSIC = "assets_src/audio/music/elevenlabs/theme-expanded.mp3"
LOGO = sys.argv[sys.argv.index("--logo") + 1] if "--logo" in sys.argv else "C:/Users/Shane/Documents/ChatGPT/Yeetpowder/yeetpowder_trailer-logo.png"

Q1 = "An object in motion will stay in motion."
Q2 = "Acceleration is directly proportional\nto force and mass."
Q3 = "For every action there is a chaotic\nand violent reaction."

def S(take, a, b, beat=None, hit=None, **kw):
    """Source frames [a, b) of a take. hit: a source frame that must land on a musical beat."""
    return dict(take=take, a=a, b=b, hit=hit, **kw)

EDL = [
    # 1. the standoff, then the first shot
    S("boom_tp", 0, 90, quote=Q1, lift=1.18, label="Bunker standoff (quote 1)"),
    S("boom_side", 0, 90, quote=Q1, lift=1.18, label="Standoff, side on (quote 1)"),
    S("boom_fp", 58, 190, hit=90, lift=1.18, mark="blast1", label="First person: two Boomstick blasts drive the shooter back through the closed doors"),
    S("boom_side", 80, 252, hit=90, lift=1.18, label="Replay angle: recoil throws the shooter through the door; view through the wreckage"),
    # 2. the Gatling Copter
    S("copter_over", 0, 66, quote=Q2, label="Coliseum, overhead (quote 2)"),
    S("copter_lift", 22, 122, quote=Q2, label="Gatling Copter picked up (quote 2)"),
    S("copter_fp", 116, 222, hit=120, mark="copter", label="Downward fire lifts the player off"),
    S("copter_lift", 170, 282, label="Climbing, third person"),
    S("copter_over", 250, 392, label="Overhead: height and chaos below"),
    S("copter_fp", 388, 458, hit=420, label="OVERYEATED"),
    S("copter_crash", 530, 678, hit=595, mark="crash", label="Dead-engine crash into the onlookers"),
    # 3. the montage
    S("sakura_side", 0, 34, quote=Q3, lift=1.15, label="Montage cold open (quote 3)"),
    S("reaper_tp", 0, 65, quote=Q3, lift=1.15, label="Reaper's Kick standoff (quote 3)"),
    S("floor_fp", 0, 52, quote=Q3, label="Eyeing the container stack (quote 3)"),
    S("floor_fp", 52, 214, hit=54, mark="floor", label="Floor Launch onto the stack to claim Six-Shot Sakura"),
    S("floor_side", 54, 138, label="Floor Launch arc from outside"),
    S("sakura_fp", 30, 150, hit=37, mark="sakura", label="Six-Shot Sakura: one lunge becomes a chain"),
    S("sakura_side", 134, 214, hit=158, lift=1.15, label="Chain finisher flings the robot"),
    S("reaper_fp", 44, 116, hit=66, lift=1.15, label="Reaper's Kick: setup and shot"),
    S("reaper_tp", 62, 204, hit=66, lift=1.15, mark="reaper", label="Backflip (slow motion), robot goes through the doors, hero landing"),
    # 4. yeet of the match
    S("yotm_fp", 30, 74, hit=60, label="Grenade primed, huddle downrange"),
    S("yotm_wide", 62, 205, hit=150, mark="grenade", label="Wide: throw, bounces, arrival, blast"),
    S("yotm_over", 150, 218, label="Overhead: everyone scatters"),
    S("yotm_replay", 1346, 1572, hit=1396, label="Game's own Yeet of the Match replay: the robot flies"),
]
LOGO_FRAMES = 216
BAD = {("floor_fp", 192): 193, ("yotm_replay", 1409): 1410}  # single bad frames (bare sky; a zoomed grab): hold the neighbour
DROPS = [("blast1", 2), ("crash", 1), ("grenade", 2), ("logo", 1)]  # beats of music silence before each

# ---- timeline -------------------------------------------------------------------------------------------------------
def timeline():
    logs = {}
    t = 0
    marks = {}
    first = None
    for s in EDL:
        if s["take"] not in logs:
            logs[s["take"]] = json.load(open(f"{CAP}/{s['take']}/log.json"))
        n = len([f for f in os.listdir(f"{CAP}/{s['take']}") if f.endswith(".jpg")])
        if s["hit"] is not None:
            at = t + (s["hit"] - s["a"])
            if first is None:
                first = at  # the grid hangs off the first blast
            else:
                snapped = first + round((at - first) / BEAT) * BEAT
                shift = int(round(snapped - at))  # later hit = earlier in-point
                s["a"] -= shift
        if s["a"] < 0 or s["b"] > n:
            raise SystemExit(f"{s['take']}: frames {s['a']}-{s['b']} outside the take ({n})")
        s["t"], s["len"] = t, s["b"] - s["a"]
        if s.get("mark"):
            marks[s["mark"]] = t + (s["hit"] - s["a"]) if s["hit"] is not None else t
        t += s["len"]
    # the reaper and sakura hits that matter for the music
    marks["logo"] = first + round((t - first) / BEAT) * BEAT
    extra = int(round(marks["logo"])) - t
    if extra:
        last = EDL[-1]
        last["b"] += extra; last["len"] += extra; t += extra
    marks["logo"] = t
    for s in EDL:
        if s.get("mark") == "grenade":
            marks["grenade"] = s["t"] + (s["hit"] - s["a"])
        if s.get("mark") == "crash":
            marks["crash"] = s["t"] + (s["hit"] - s["a"])
    return logs, marks, first, t + LOGO_FRAMES

# ---- picture --------------------------------------------------------------------------------------------------------
def font(name, size):
    return ImageFont.truetype(f"C:/Windows/Fonts/{name}", size)

def quote_card(text):
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    f = font("georgiab.ttf", 66)
    lines = f"\u201c{text}\u201d".split("\n")
    y = 130  # upper third: the players stay visible under it
    shade = Image.new("L", (1, H))  # a soft dark band behind the words only
    bottom = y + len(lines) * 88 + 130
    for row in range(H):
        shade.putpixel((0, row), int(165 * max(0, min(1, (row - 20) / 110, (bottom + 60 - row) / 110))))
    im.putalpha(shade.resize((W, H)))
    d = ImageDraw.Draw(im)
    for line in lines:
        w = d.textlength(line, font=f)
        d.text(((W - w) / 2 + 3, y + 4), line, font=f, fill=(0, 0, 0, 220))
        d.text(((W - w) / 2, y), line, font=f, fill=(248, 244, 232, 255))
        y += 88
    d.rectangle((W / 2 - 90, y + 20, W / 2 + 90, y + 23), fill=(214, 170, 84, 255))
    f2 = font("georgia.ttf", 38)
    who = "\u2014  I S A A C   Y E E T O N"
    w = d.textlength(who, font=f2)
    d.text(((W - w) / 2 + 2, y + 48), who, font=f2, fill=(0, 0, 0, 220))
    d.text(((W - w) / 2, y + 46), who, font=f2, fill=(224, 182, 96, 255))
    return im

def frames(total):
    cards = {q: quote_card(q) for q in (Q1, Q2, Q3)}
    luts = {}
    # runs of the same quote across cuts fade once
    runs = {}
    for s in EDL:
        if s.get("quote"):
            a, b = runs.get(s["quote"], (s["t"], s["t"]))
            runs[s["quote"]] = (min(a, s["t"]), max(b, s["t"] + s["len"]))
    for s in EDL:
        for i in range(s["len"]):
            t = s["t"] + i
            n = s["a"] + i
            im = Image.open(f"{CAP}/{s['take']}/f_{BAD.get((s['take'], n), n):05d}.jpg").convert("RGB")
            if im.size != (W, H):
                im = im.resize((W, H), Image.LANCZOS)
            im.paste(im.crop((6, 22, 36, 38)), (6, 6))  # a stray HUD sliver in the top-left corner
            if s.get("lift"):
                g = s["lift"]
                lut = luts.setdefault(g, [round(255 * (v / 255) ** (1 / g)) for v in range(256)] * 3)
                im = im.point(lut)
            q = s.get("quote")
            if q:
                a, b = runs[q]
                k = min(1, (t - a + 1) / 10, (b - t) / 8)
                if q == Q1 and t == a:
                    k = max(k, 0.6)
                im = Image.blend(im, Image.new("RGB", (W, H)), 0.12 * k)
                card = cards[q]
                if k < 1:
                    card = card.copy(); card.putalpha(card.getchannel("A").point(lambda v: int(v * k)))
                im.paste(card, (0, 0), card)
            yield im
    logo = Image.open(LOGO).convert("RGB").resize((W, H), Image.LANCZOS)
    for i in range(LOGO_FRAMES):
        z = 1.06 - 0.06 * min(1, i / 9) + 0.012 * i / LOGO_FRAMES  # slam in, then a slow push
        cw, ch = W / z, H / z
        im = logo.resize((W, H), Image.BILINEAR, box=((W - cw) / 2, (H - ch) / 2, (W + cw) / 2, (H + ch) / 2))
        if i < 7:
            im = Image.blend(im, Image.new("RGB", (W, H), (255, 232, 196)), 0.7 * (1 - i / 7))
        if i > LOGO_FRAMES - 24:
            im = Image.blend(im, Image.new("RGB", (W, H)), (i - (LOGO_FRAMES - 24)) / 24)
        yield im

# ---- sound ----------------------------------------------------------------------------------------------------------
EVENTS = json.load(open("data/audio_events.json"))
LAYERS = json.load(open("data/audio_layers.json"))["layers"]
_pcm = {}

def decode(path, extra=()):
    key = (path, extra)
    if key not in _pcm:
        raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, *extra, "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
        a = array.array("f"); a.frombytes(raw); _pcm[key] = a
    return _pcm[key]

def add(bus, pcm, at, gain, fade_out=None):
    i0 = int(at * SR) * 2
    n = min(len(pcm), len(bus) - i0)
    if n <= 0:
        return
    for i in range(0, n):
        bus[i0 + i] += pcm[i] * gain

def db(v):
    return 10 ** (v / 20)

# what matters in the mix: the report, the rotor, the bounce and the collisions
TRIM = {"boom": 3, "door_smash": 5, "gun_copter": 1, "brrt": 1, "wup": 4, "bonk": 4, "thud": 3, "thwack": 2, "grenade_blast": 4, "kaboom": 2,
        "krak": 2, "crowd_ooh": -4, "crowd_cheer": -4, "crowd_aww": -6, "whistle": -2, "ouch": -4, "alert": -8, "low_health": -12,
        "click": -8, "pickup": -2, "popin": -6}
MUTE_PREFIX = ("vo_headshot", "vo_got_ko", "vo_bonked", "vo_bot", "vo_last", "vo_lead", "vo_respawn", "vo_spawn", "vo_knockout")

def play(sfx, vo, name, at, offset, rng):
    for ev in [name] + LAYERS.get(name, []):
        e = EVENTS["events"].get(ev)
        if not e or ev.startswith(MUTE_PREFIX):
            continue
        vol = sum(e.get("volume_db", [0, 0])) / 2 + offset + TRIM.get(ev, 0)
        path = f"{AUDIO}/{rng.choice(e['files'])}"
        add(vo if ev.startswith("vo_") else sfx, decode(path), at, db(vol))

def mix(logs, marks, first, total):
    dur = total / FPS
    n = int(dur * SR) * 2
    sfx, vo = array.array("f", bytes(n * 4)), array.array("f", bytes(n * 4))
    rng = random.Random(7)
    big = []
    for s in EDL:
        last = {}
        for frame, name, offset in logs[s["take"]]["sounds"]:
            if not (s["a"] <= frame < s["b"]):
                continue
            at = (s["t"] + frame - s["a"]) / FPS
            cool = EVENTS["events"].get(name, {}).get("cooldown_ms", 0) / 1000
            if at - last.get(name, -9) < cool:
                continue
            last[name] = at
            play(sfx, vo, name, at, offset, rng)
            if name in ("boom", "door_smash", "grenade_blast", "kaboom", "krak"):
                big.append(at)
    # hits the edit owns: the logo slam, and the replay's title call
    replay = EDL[-1]
    play(sfx, vo, "vo_yotm", replay["t"] / FPS + 0.05, 0, rng)
    t_logo = marks["logo"] / FPS
    for name, off in (("boom", 0), ("grenade_blast", -2), ("kaboom", -6)):
        play(sfx, vo, name, t_logo, off, rng)

    # music: a downbeat of the theme's loud section sits on the first blast
    DOWNBEAT = 0.02 + 14 * 4 * 60 / BPM
    music = array.array("f", decode(MUSIC))
    t1 = first / FPS
    start = DOWNBEAT - t1
    drops = [(marks[m] / FPS - beats * 60 / BPM, marks[m] / FPS) for m, beats in DROPS]
    out = array.array("f", bytes(n * 4))
    block = 240  # 5 ms
    g_prev = 0
    for b0 in range(0, n // 2, block):
        t = b0 / SR
        g = db(-5.0)
        if t < t1:
            g *= db(-7) * min(1, 0.2 + t / 0.8)  # held back under the quote
        for a, z in drops:
            if a <= t < z:
                g = 0
        for q in (Q2, Q3):
            segs = [s for s in EDL if s.get("quote") == q]
            if segs[0]["t"] / FPS <= t < (segs[-1]["t"] + segs[-1]["len"]) / FPS:
                g *= db(-4)
        for h in big:
            if h <= t < h + 0.35:
                g *= db(-5 * (1 - (t - h) / 0.35)); break
        if t >= t_logo:
            g = 0
        src = int((start + t) * SR) * 2
        for i in range(block):
            j = b0 * 2 + i * 2
            if j + 1 >= n:
                break
            gg = g_prev + (g - g_prev) * i / block
            k = src + i * 2
            if 0 <= k + 1 < len(music):
                out[j] = music[k] * gg
                out[j + 1] = music[k + 1] * gg
        g_prev = g
    # the final hit: the theme's own downbeat, left to ring
    stab = decode(MUSIC, ("-ss", f"{DOWNBEAT:.3f}", "-t", "0.36", "-af", "afade=t=out:st=0.25:d=0.11,apad=pad_dur=3,aecho=0.8:0.9:90|170|310|520:0.5|0.4|0.3|0.2,afade=t=out:st=1.8:d=1.5"))
    add(out, stab, t_logo, db(-1))

    for i in range(n):
        out[i] += sfx[i] * 0.85 + vo[i] * 0.8
    with open(f"{OUT}/mix.f32", "wb") as f:
        out.tofile(f)

def master():
    base = ["ffmpeg", "-y", "-v", "error", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", f"{OUT}/mix.f32"]
    # glue and catch the transients first, then set the loudness with a measured gain and a true-peak limiter
    pre = "acompressor=threshold=-14dB:ratio=3:attack=4:release=140:makeup=1"
    def measure(chain, src):
        r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", *src, "-af", chain + "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True)
        tail = r.stderr[r.stderr.rindex("Summary:"):]
        i = float(tail.split("I:")[1].split("LUFS")[0]); p = float(tail.split("Peak:")[1].split("dBFS")[0])
        return i, p
    src = base[4:]
    i, _ = measure(pre + ",", src)
    gain = -14 - i
    for _ in range(4):
        chain = f"{pre},volume={gain:.2f}dB,aresample=192000,alimiter=limit=0.79:attack=3:release=60:level=disabled,aresample={SR}"
        i, p = measure(chain + ",", src)
        if abs(-14 - i) < 0.3:
            break
        gain += -14 - i
    subprocess.run(base + ["-af", chain, "-c:a", "pcm_s24le", f"{OUT}/mix.wav"], check=True)
    print(f"mix {i} LUFS, true peak {p} dBFS before AAC")

def main():
    os.makedirs(OUT, exist_ok=True)
    logs, marks, first, total = timeline()
    print(f"{total / FPS:.2f} s, {total} frames")
    for s in EDL:
        print(f"{s['t'] / FPS:6.2f}  {s['take']:13s} {s['a']:5d}-{s['b']:<5d} {s['label']}")
    print({k: round(v / FPS, 2) for k, v in marks.items()})
    if "--dry" in sys.argv:
        return
    mix(logs, marks, first, total)
    master()
    if "--audio" in sys.argv:
        return
    out = f"{OUT}/yeetpowder_isaac-yeeton-gameplay-trailer.mp4"
    enc = subprocess.Popen(["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                            "-i", f"{OUT}/mix.wav", "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
                            "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-profile:v", "high",
                            "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
                            "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", "-shortest", out], stdin=subprocess.PIPE)
    for im in frames(total):
        enc.stdin.write(im.tobytes())
    enc.stdin.close()
    if enc.wait():
        raise SystemExit("ffmpeg failed")
    print(out)

if __name__ == "__main__":
    main()
