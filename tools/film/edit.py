# Cuts the Isaac Yeeton trailer from the frame-stepped takes in captures/trailer/ and rebuilds its sound
# from each take's log. Run from the repo root:  python tools/film/edit.py [--logo VIDEO] [--dry|--audio]
# Needs ffmpeg and Pillow. Quote animations are in titles.py. Writes captures/trailer/out/.
import array, json, math, os, random, subprocess, sys
from PIL import Image
import titles

FPS, W, H, SR = 60, 1920, 1080, 48000
BPM = 168
BEAT = FPS * 60 / BPM  # frames
CAP = "captures/trailer"
OUT = f"{CAP}/out"
AUDIO = "public/assets/audio"
MUSIC = "assets_src/audio/music/elevenlabs/theme-expanded.mp3"
LOGO = sys.argv[sys.argv.index("--logo") + 1] if "--logo" in sys.argv else "C:/Users/Shane/Documents/Yeetpowder backups/title-intro.mp4"
NAME = "yeetpowder_isaac-yeeton-gameplay-trailer-v2.mp4"

def S(take, a, b, beat=None, hit=None, **kw):
    """Source frames [a, b) of a take. hit: a source frame that must land on a musical beat."""
    return dict(take=take, a=a, b=b, hit=hit, **kw)

EDL = [
    # 1. through the doors, then the same blasts through the shooter's eyes
    S("boom_side", 83, 252, hit=90, lift=1.18, mark="blast1", label="Recoil throws the shooter through the door; view through the wreckage"),
    S("boom_fp", 58, 190, lift=1.18, quote="q1", label="First person: two Boomstick blasts through the closed doors (quote 1 explodes in)"),
    # 2. the Gatling Copter
    S("copter_over", 0, 66, label="Coliseum, overhead"),
    S("copter_lift", 22, 122, label="Gatling Copter picked up"),
    S("copter_fp", 116, 222, hit=120, mark="copter", label="Downward fire lifts the player off"),
    S("copter_lift", 170, 282, quote="q2", label="Climbing, third person (quote 2 fades in)"),
    S("copter_over", 250, 392, label="Overhead: height and chaos below"),
    S("copter_fp", 388, 458, hit=420, label="OVERYEATED"),
    S("copter_crash", 530, 678, hit=595, mark="crash", label="Dead-engine crash into the onlookers"),
    # 3. the montage
    S("floor_fp", 0, 214, hit=54, mark="floor", snap="prev", quote="q3",
      label="Floor Launch onto the stack to claim Six-Shot Sakura (quote 3 blasts in on the shot)"),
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
LOGO_FRAMES = 300  # the animated title card, whole
BAD = {("floor_fp", 192): 193, ("yotm_replay", 1409): 1410}  # single bad frames (bare sky; a zoomed grab): hold the neighbour
DROPS = [("crash", 1), ("floor", 1), ("grenade", 2)]  # beats of music silence before each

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
                if s.get("snap") == "prev":  # keep this clip's frames; move the cut before it
                    prev = EDL[EDL.index(s) - 1]
                    prev["b"] += shift; prev["len"] += shift; t += shift
                else:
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
def overlays():
    """(first frame, frames shown, card) for each quote, on the timeline."""
    seg = {s["quote"]: s for s in EDL if s.get("quote")}
    q1, q2, q3 = seg["q1"], seg["q2"], seg["q3"]
    a1 = q1["t"] + 90 - q1["a"]    # the first blast
    a2 = q2["t"] + 4
    a3 = q3["t"] + 54 - q3["a"]    # the Floor Launch shot
    jolt = 156 - 90                # the second blast and the doors rattle the letters
    return [
        (a1, q1["t"] + q1["len"] + 28 - a1, titles.Explode(["An object in motion", "will stay in motion."], jolts=(jolt,))),
        (a2, q2["t"] + q2["len"] + 34 - a2, titles.Fade(["Acceleration is directly proportional", "to force and mass."])),
        (a3, 150, titles.Blast(["For every action there is a chaotic", "and violent reaction."])),
    ]

def logo_frames():
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-i", LOGO, "-vf", f"scale={W}:{H}:flags=lanczos,fps={FPS}",
                          "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE)
    last = None
    for _ in range(LOGO_FRAMES):
        raw = p.stdout.read(W * H * 3)
        if len(raw) == W * H * 3:
            last = Image.frombytes("RGB", (W, H), raw)
        if last is None:
            raise SystemExit(f"no frames from {LOGO}")
        yield last
    p.stdout.close(); p.wait()

def frames(total):
    luts = {}
    cards = overlays()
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
            for a, length, card in cards:
                if a <= t < a + length:
                    card(im, t - a, length)
            yield im
    yield from logo_frames()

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
    # hits the edit owns: the third quote's landing, and the replay's title call
    replay = EDL[-1]
    play(sfx, vo, "vo_yotm", replay["t"] / FPS + 0.05, 0, rng)
    play(sfx, vo, "kaboom", marks["floor"] / FPS + 0.1, -4, rng)
    t_logo = marks["logo"] / FPS

    # music: a downbeat of the theme's loud section sits on the first blast
    DOWNBEAT = 0.02 + 14 * 4 * 60 / BPM
    music = array.array("f", decode(MUSIC))
    t1 = first / FPS
    start = DOWNBEAT - t1
    drops = [(marks[m] / FPS - beats * 60 / BPM, marks[m] / FPS) for m, beats in DROPS]
    overlays_at = overlays()
    out = array.array("f", bytes(n * 4))
    block = 240  # 5 ms
    g_prev = 0
    for b0 in range(0, n // 2, block):
        t = b0 / SR
        g = db(-5.0)
        for a, z in drops:
            if a <= t < z:
                g = 0
        for a, length, _ in overlays_at[1:2]:  # a little room under the quiet quote
            if a / FPS <= t < (a + length) / FPS:
                g *= db(-3)
        for h in big:
            if h <= t < h + 0.35:
                g *= db(-5 * (1 - (t - h) / 0.35)); break
        g *= max(0.0, min(1.0, (t_logo - t) / 0.35))  # out of the way of the title card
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
    add(out, decode(LOGO), t_logo, db(-1))  # the title card's own sound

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
    out = f"{OUT}/{NAME}"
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
