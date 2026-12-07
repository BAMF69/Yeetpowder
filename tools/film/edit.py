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
NAME = "yeetpowder_isaac-yeeton-gameplay-trailer-v3.mp4"

def S(take, a, b, beat=None, hit=None, **kw):
    """Source frames [a, b) of a take. hit: a source frame that must land on a musical beat."""
    return dict(take=take, a=a, b=b, hit=hit, **kw)

EDL = [
    # 1. through the doors, then the same blasts through the shooter's eyes
    S("boom_side", 83, 252, hit=90, lift=1.18, mark="blast1", quote="q1", label="Recoil throws the shooter through the door; quote 1 is fired onto the screen on the crash"),
    S("boom_fp", 58, 190, lift=1.18, label="First person: two Boomstick blasts through the closed doors"),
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
# stamps: (take, source frame, word, x, y, frames shown, look). Kept clear of whichever quote is up.
STAMPS = [
    ("boom_side", 90, "BOOM!", 1380, 660, 48, dict(style="burst")),
    ("boom_side", 190, "YEET!", 460, 800, 50, dict(tilt=8)),
    ("boom_fp", 90, "BOOM!", 450, 640, 48, dict(style="burst", tilt=6)),
    ("boom_fp", 156, "YEET!", 1440, 650, 48, dict()),
    ("copter_fp", 160, "BOOM!", 1440, 300, 44, dict(style="burst")),
    ("copter_fp", 190, "YEET!", 480, 310, 48, dict(tilt=7)),
    ("copter_crash", 590, "BOOM!", 960, 250, 60, dict(style="burst", size=140)),
    ("floor_side", 85, "YEET!", 1420, 780, 55, dict()),
    ("sakura_fp", 87, "COMBO!", 1430, 380, 30, dict(style="pink", tilt=8)),
    ("sakura_fp", 114, "COMBO!", 470, 420, 28, dict(style="pink", size=140)),
    ("sakura_fp", 137, "COMBO!", 1400, 300, 40, dict(style="pink", size=165, tilt=6)),
    ("sakura_side", 178, "BOOM!", 520, 330, 44, dict(style="burst")),
    ("reaper_fp", 66, "YEETREAP!", 960, 230, 105, dict(style="burst", size=140, tilt=-5)),
    ("yotm_wide", 150, "BOOM!", 960, 230, 60, dict(style="burst", size=150)),
    ("yotm_replay", 1393, "YEET!", 1440, 720, 70, dict(size=150)),
]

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
def at_frame(take, frame):
    """Timeline frame of a source frame, in the first clip of that take that holds it."""
    for s in EDL:
        if s["take"] == take and s["a"] <= frame < s["b"]:
            return s["t"] + frame - s["a"]
    raise SystemExit(f"{take} frame {frame} is not in the cut")

def overlays():
    """(first frame, frames shown, card): the three quotes, then the stamps."""
    seg = {s["quote"]: s for s in EDL if s.get("quote")}
    a1 = at_frame("boom_side", 157)    # the operator hits the door
    q1_end = next(s for s in EDL if s["take"] == "boom_fp")
    a2 = seg["q2"]["t"] + 4
    a3 = at_frame("floor_fp", 54)      # the Floor Launch shot
    cards = [
        (a1, q1_end["t"] + q1_end["len"] + 24 - a1, titles.Gunfire(["An object in motion", "will stay in motion."])),
        (a2, 284, titles.Fade(["Acceleration is directly proportional", "to force and mass."])),
        (a3, 300, titles.Blast(["For every action there is a chaotic", "and violent reaction."])),
    ]
    for take, frame, word, x, y, length, look in STAMPS:
        cards.append((at_frame(take, frame), length, titles.Stamp(word, x, y, **look)))
    return cards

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

MUSIC_GAIN = 10 ** (-5 / 20)
SAY_ONCE = {"vo_gatling_copter"}

def squeeze(bus):
    r = subprocess.run(["ffmpeg", "-v", "error", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-",
                        "-af", "acompressor=threshold=-14dB:ratio=3:attack=4:release=140,alimiter=limit=0.6:attack=3:release=60:level=disabled",
                        "-f", "f32le", "-"], input=bus.tobytes(), capture_output=True, check=True)
    out = array.array("f"); out.frombytes(r.stdout)
    out.extend([0.0] * (len(bus) - len(out)))
    return out

def mix(logs, marks, first, total):
    dur = total / FPS
    n = int(dur * SR) * 2
    sfx, vo = array.array("f", bytes(n * 4)), array.array("f", bytes(n * 4))
    rng = random.Random(7)
    said = {}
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
            if name.startswith("vo_"):  # other angles of one moment must not repeat the announcer
                before = said.get(name)
                if before is not None and (name in SAY_ONCE or at - before < 4):
                    continue
                said[name] = at
            play(sfx, vo, name, at, offset, rng)
    # hits the edit owns: the third quote's landing, and the replay's title call
    replay = EDL[-1]
    play(sfx, vo, "vo_yotm", replay["t"] / FPS + 0.05, 0, rng)
    play(sfx, vo, "kaboom", marks["floor"] / FPS + 0.1, -4, rng)
    a1, _, gun = overlays()[0]
    for i in range(len(gun.words)):  # a shot for every word of the first quote
        hit = (a1 + gun.words[i]["at"] + gun.FLIGHT) / FPS
        play(sfx, vo, "gun_pistol", hit - 0.02, -3, rng)
        play(sfx, vo, "thwack", hit, -6, rng)
    t_logo = marks["logo"] / FPS

    # music: a downbeat of the theme's loud section sits on the first blast, and it plays unbroken to the last frame
    DOWNBEAT = 0.02 + 14 * 4 * 60 / BPM
    music = decode(MUSIC)
    start = int((DOWNBEAT - first / FPS) * SR) * 2
    if start + n > len(music):
        raise SystemExit("the theme is too short for this cut")
    for i in range(n):
        sfx[i] = sfx[i] * 0.85 + vo[i] * 0.8
    card = decode(LOGO)  # the title card's own sound
    add(sfx, card, t_logo, db(-3))
    sfx = squeeze(sfx)  # peaks are tamed on the effects alone, so they never pump the music
    out = array.array("f", bytes(n * 4))
    for i in range(n):
        t = i // 2 / SR
        g = MUSIC_GAIN
        if t > t_logo - 0.4:  # a little room for the title card, never silence
            g *= 1 + (db(-4) - 1) * min(1.0, (t - t_logo + 0.4) / 0.6)
        g *= max(0.0, min(1.0, (dur - t) / 0.8))
        out[i] = music[start + i] * g + sfx[i]
    with open(f"{OUT}/mix.f32", "wb") as f:
        out.tofile(f)

def master():
    base = ["ffmpeg", "-y", "-v", "error", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", f"{OUT}/mix.f32"]
    # set the loudness with a measured gain and a true-peak limiter (no bus compressor: it ducked the music)
    pre = "anull"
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
