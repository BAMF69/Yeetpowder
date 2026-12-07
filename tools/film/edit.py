# ---------------------------------------------------------------------------
# edit.py
# Purpose : Cut the sizzle reel (version 4) from the takes tools/film/capture.mjs wrote: a pink blast that opens on the
#           first shot, picture cut on the music's beat grid with punch-ins, shake and flashes on the hits, the HUD over
#           the first-person shots, audio rebuilt from each take's sound log, and BAMF69's animated title as the ending.
# Usage   : node tools/film/blast.mjs (once), then python tools/film/edit.py [--outro "<title video>"]
#           reads captures/film/v3 and captures/film/locked, writes captures/film/out/yeetpowder_sizzle_v4.mp4
#           (1920x1080 60 fps) and yeetpowder_sizzle_v4_vertical.mp4 (1080x1920).
# Notes   : Needs ffmpeg (PATH or the winget link) and Pillow. Music: theme.mp3, 168 bpm, beat 1 at 0 s. The
#           ultraslash is the footage BAMF69 approved (captures/film/locked: read only).
# Authored: Written with Claude (Opus 5.5, claude-opus-5-5); version 3 with Claude (Sonnet 5.5)
# ---------------------------------------------------------------------------
import argparse, json, math, os, re, shutil, subprocess, sys
from PIL import Image, ImageDraw, ImageFilter

FPS = 60
BEAT = FPS * 60 / 168  # 21.43 frames
W, H = 1920, 1080
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
AUDIO = os.path.join(ROOT, "public", "assets", "audio")
TAKES = os.path.join(ROOT, "captures", "film", "v3")
LOCKED = os.path.join(ROOT, "captures", "film", "locked")
OUT = os.path.join(ROOT, "captures", "film", "out")
WORK = os.path.join(OUT, "work_v4")
FFMPEG = shutil.which("ffmpeg") or os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\WinGet\Links\ffmpeg.exe")
FFPROBE = os.path.join(os.path.dirname(FFMPEG), "ffprobe.exe")
BLAST = os.path.join(TAKES, "blast")  # tools/film/blast.mjs
LEAD = round(BEAT)   # one beat of explosion on black; the first shot starts on beat 2, inside the fire
TALL_W = 1500        # the window of the wide picture the vertical version shows
OPENING = [(0.0, "kaboom", 0), (0.0, "boom", -2)]  # the blast's own sound: (seconds, event, dB)
OUTRO = r"C:\Users\Shane\Documents\Yeetpowder backups\yeetpowder title 1.5s.mp4"
# the vertical version ends on the vertical title with the web address (BAMF69's pick)
OUTRO_TALL = r"C:\Users\Shane\Documents\Yeetpowder backups\yeetpowdercom vertical.mp4"

# The cut: (take, first take frame, length in beats). "ultra" is cut by frames (see ULTRA).
CUT = [
    ("gslash_tp", 20, 4),
    ("bash_fp", 5, 1), ("bash_tp", 24, 3.5),
    ("head_fp", 21, 1), ("head_tp", 42, 3.5),
    ("air_fp", 18, 1), ("air_tp", 36, 3),
    ("reap_fp", 8, 1.86), ("reap_tp", 48, 3),
    ("ultra", None, None),
    ("copter_tp", 12, 3), ("copter_fp", 40, 1.5), ("copter_tp", 135, 2),
]
ULTRA = list(range(32, 66))  # the approved footage: aim, third-person slashes, out before the camera meets the head
ULTRA_STAMP_LEAD = 10        # its stamp is up from the first frame of the cut, so there is time to read it
# Impacts: take -> [(take frame, strength 0..1, point to punch toward as fractions of the frame)]
HITS = {
    "gslash_tp": [(21, 0.6, (0.55, 0.45)), (70, 1.0, (0.40, 0.52))],
    "bash_tp": [(26, 1.0, (0.5, 0.5))],
    "head_tp": [(42, 0.9, (0.5, 0.42))],
    "air_fp": [(18, 0.9, (0.5, 0.55))],
    "reap_tp": [(48, 1.0, (0.5, 0.42))],
    "ultra": [(32, 0.8, (0.5, 0.5)), (44, 0.5, (0.6, 0.45))],
    "copter_tp": [(16, 0.5, (0.5, 0.4)), (156, 0.7, (0.5, 0.55))],
}
# One announcer line per move, said once: (take, take frame, event)
LINES = [
    ("gslash_tp", 21, "vo_grenade_slash"), ("bash_tp", 26, "vo_bashed_a"), ("head_tp", 43, "vo_headshot_b"),
    ("air_tp", 49, "vo_big_air"), ("reap_tp", 49, "vo_yeetreap"), ("ultra", 32, "vo_ultraslash"),
    ("copter_tp", 14, "vo_gatling_copter"),
]
# Extra weight under impacts whose own sound is thin: (take, take frame, event, dB)
BOOSTS = [("bash_tp", 26, "kaboom", -5), ("head_tp", 42, "kaboom", -7), ("ultra", 32, "kaboom", -8),
          ("gslash_tp", 70, "boom", -4), ("copter_tp", 156, "kaboom", -7)]
VOICE_TEMPO = 1.18  # seven lines in eleven seconds: said a little faster, whole, one after another
DROP = ("vo_", "crowd_", "pickup", "heal", "switch")


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True, cwd=ROOT)
    if r.returncode:
        sys.exit(f"ffmpeg failed:\n{' '.join(cmd)}\n{r.stderr[-2000:]}")
    return r.stderr


def sounds_of(take):
    path = os.path.join(LOCKED, "ultra_sounds.json") if take == "ultra" else os.path.join(TAKES, take, "sounds.json")
    with open(path) as f:
        return json.load(f)["sounds"]


def plan():
    """[(take, [take frames])], each boundary rounded from the running beat count so cuts stay on the grid."""
    pieces, beats, frame = [], 1.0, LEAD  # beat 1 belongs to the blast
    for i, (take, first, length) in enumerate(CUT):
        if take == "ultra":
            pieces.append((take, ULTRA))
            frame += len(ULTRA)
            continue
        beats += length
        # the shot before the ultraslash absorbs its odd length, so the finale starts back on the beat
        end = round(beats * BEAT)
        if i + 1 < len(CUT) and CUT[i + 1][0] == "ultra":
            ub = math.ceil((end + len(ULTRA)) / BEAT)
            end = round(ub * BEAT) - len(ULTRA)
            beats = ub
        pieces.append((take, list(range(first, first + end - frame))))
        frame = end
    return pieces


def ultra_frames():
    """The approved clips as stills, numbered the way their sound log counts (28 of the first, then the second)."""
    d = os.path.join(WORK, "ultra")
    os.makedirs(d)
    run([FFMPEG, "-v", "error", "-y", "-i", os.path.join(LOCKED, "ultra_a.mp4"), "-i", os.path.join(LOCKED, "ultra_b.mp4"),
         "-filter_complex", "[0:v]trim=end_frame=28,setpts=PTS-STARTPTS[a];[a][1:v]concat=n=2:v=1[v]", "-map", "[v]",
         "-fps_mode", "passthrough", "-start_number", "0", os.path.join(d, "f_%05d.png")])
    return d


def source(take, n, udir):
    if take != "ultra":
        path = os.path.join(TAKES, take, f"f_{n:05d}.jpg")
        if not os.path.exists(path):
            sys.exit(f"{take}: no frame {n}: recapture it or shorten the shot")
        return Image.open(path).convert("RGB")
    im = Image.open(os.path.join(udir, f"f_{n:05d}.png")).convert("RGBA")
    stamp = Image.open(os.path.join(TAKES, "ultra_stamp", f"f_{max(n + ULTRA_STAMP_LEAD, 44):05d}.png")).convert("RGBA")
    return Image.alpha_composite(im, stamp).convert("RGB")


def finish(im, take, n, i, count):
    """A slow push across every shot; on an impact a punch toward it, a short shake and a white flash."""
    zoom, fx, fy, dx, dy, flash = 1.0 + 0.035 * i / max(count, 1), 0.5, 0.5, 0.0, 0.0, 0.0
    for at, power, (px, py) in HITS.get(take, []):
        d = n - at
        if d < 0 or d > 36:
            continue
        k = math.exp(-d / 11)
        zoom += 0.16 * power * k
        fx, fy = fx + (px - 0.5) * k, fy + (py - 0.5) * k
        if d < 14:
            amp = 22 * power * (1 - d / 14)
            dx, dy = dx + amp * math.sin(d * 2.4), dy + amp * math.cos(d * 3.1)
        if d < 3:
            flash = max(flash, power * (0.5, 0.26, 0.1)[d])
    cw, ch = W / zoom, H / zoom
    left = min(max(fx * W - cw / 2 + dx, 0), W - cw)
    top = min(max(fy * H - ch / 2 + dy, 0), H - ch)
    out = im.resize((W, H), Image.BICUBIC, box=(left, top, left + cw, top + ch))
    return Image.blend(out, Image.new("RGB", (W, H), (255, 255, 255)), flash) if flash else out


def blast_over(im, k):
    """The explosion on output frame k: it grows until it engulfs the lens, then a hole opens in its middle onto the shot."""
    if k >= LEAD + 27:
        return im
    fire = Image.open(os.path.join(BLAST, f"b_{k:05d}.png")).convert("RGBA")
    zoom = 1.0 + 1.5 * min(k / LEAD, 1.0) + 0.02 * max(k - LEAD, 0)
    cx, cy = W / 2, H * 0.55  # the burst's centre
    fire = fire.resize((W, H), Image.BILINEAR, box=(cx - cx / zoom, cy - cy / zoom, cx + (W - cx) / zoom, cy + (H - cy) / zoom))
    alpha = fire.getchannel("A")
    if k >= LEAD - 1:
        r = 90 + (k - LEAD + 1) * 62
        hole = Image.new("L", (W // 8, H // 8), 255)
        ImageDraw.Draw(hole).ellipse([(cx - r * 1.35) / 8, (cy - r) / 8, (cx + r * 1.35) / 8, (cy + r) / 8], fill=0)
        hole = hole.filter(ImageFilter.GaussianBlur(11)).resize((W, H), Image.BILINEAR)
        fade = min(max((LEAD + 27 - k) / 14, 0.0), 1.0)
        alpha = Image.composite(alpha, Image.new("L", (W, H), 0), hole).point(lambda a: int(a * fade))
    out = Image.composite(fire.convert("RGB"), im, alpha)
    flash = {LEAD - 2: 0.35, LEAD - 1: 0.75, LEAD: 0.45, LEAD + 1: 0.2}.get(k, 0)
    return Image.blend(out, Image.new("RGB", (W, H), (255, 214, 240)), flash) if flash else out


def hud_of(take, n):
    """The HUD layer of a first-person take, or None."""
    path = os.path.join(TAKES, take, f"h_{n:05d}.png")
    return Image.open(path).convert("RGBA") if take.endswith("_fp") and os.path.exists(path) else None


def tall_window(im, hud):
    """The vertical version's window, with the HUD's corners moved in so none of it is cut off."""
    side = (W - TALL_W) // 2
    out = im.crop((side, 0, side + TALL_W, H)).convert("RGBA")
    if hud:
        third = W // 3
        for x0, to in ((0, 0), (third, third - side), (2 * third, TALL_W - third)):
            out.alpha_composite(hud.crop((x0, 0, x0 + third, H)), (to, 0))
    return out.convert("RGB")


def encoder(width, path):
    return subprocess.Popen([FFMPEG, "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{width}x{H}", "-r", str(FPS),
                            "-i", "-", "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-c:v", "libx264",
                            "-preset", "slow", "-crf", "17", "-colorspace", "bt709", "-color_primaries", "bt709",
                            "-color_trc", "bt709", path], stdin=subprocess.PIPE, cwd=ROOT)


def picture(pieces, outro, path, tall_path):
    """The wide picture, and the body of the vertical one (same frames, its own HUD placement)."""
    if not os.path.exists(os.path.join(BLAST, "b_00000.png")):
        sys.exit("no blast frames: run node tools/film/blast.mjs")
    udir = ultra_frames()
    enc, tall = encoder(W, path), encoder(TALL_W, tall_path)
    k = 0

    def put(im, hud):
        wide = im if hud is None else Image.alpha_composite(im.convert("RGBA"), hud).convert("RGB")
        enc.stdin.write(blast_over(wide, k).tobytes())
        # the blast covers the vertical window too, so it goes on before the window is cut
        tall.stdin.write(tall_window(blast_over(im, k), hud).tobytes())

    black = Image.new("RGB", (W, H))
    for k in range(LEAD):
        put(black, None)
    k = LEAD
    for take, frames in pieces:
        for i, n in enumerate(frames):
            put(finish(source(take, n, udir), take, n, i, len(frames)), hud_of(take, n))
            k += 1
    tall.stdin.close()
    if tall.wait():
        sys.exit("encoding the vertical picture failed")
    n = title(enc, outro)
    enc.stdin.close()
    if enc.wait():
        sys.exit("encoding the picture failed")
    return n


def title(enc, outro):
    """The title video, scaled to the reel (1672x940 is 16:9 within a pixel), written after the cut; its length."""
    odir = os.path.join(WORK, "outro")
    os.makedirs(odir)
    run([FFMPEG, "-v", "error", "-y", "-i", outro, "-vf", f"scale={W}:{H}:flags=lanczos", "-fps_mode", "passthrough",
         os.path.join(odir, "f_%05d.png")])
    stills = sorted(os.listdir(odir))
    for name in stills:
        enc.stdin.write(Image.open(os.path.join(odir, name)).convert("RGB").tobytes())
    return len(stills)


def cues(pieces):
    """(seconds, event, dB) for the effects, and for the announcer lines."""
    fx, voice, t = list(OPENING), [], LEAD
    for take, frames in pieces:
        where = {n: t + i for i, n in enumerate(frames)}
        for n, name, off in sounds_of(take):
            if n in where and not name.startswith(DROP):
                fx.append((where[n] / FPS, name, max(off, -30)))
        for tk, n, name, db in BOOSTS:
            if tk == take and n in where:
                fx.append((where[n] / FPS, name, db))
        for tk, n, name in LINES:
            if tk == take and n in where and name not in [v[1] for v in voice]:
                voice.append((where[n] / FPS, name, 4))
        t += len(frames)
    missing = [line[2] for line in LINES if line[2] not in [v[1] for v in voice]]
    if missing:
        sys.exit(f"announcer lines whose moment is not in the cut: {missing}")
    # the Gatling's 15 rounds a second: thin each of its sounds so it stays a rattle, not a wall
    out, last = [], {}
    for c in sorted(set(fx)):
        if c[1].startswith(("rifle", "brrt")):
            if c[0] - last.get(c[1], -1) < 0.11:
                continue
            last[c[1]] = c[0]
        out.append(c)
    return out, sorted(voice)


def mix(pieces, body, tail, outro, path):
    with open(os.path.join(ROOT, "data", "audio_events.json")) as f:
        events = json.load(f)["events"]
    rel = lambda p: os.path.relpath(p, ROOT).replace("\\", "/")
    fmt = "aformat=sample_rates=48000:channel_layouts=stereo"
    total, start = (body + tail) / FPS, body / FPS
    fx, voice = cues(pieces)
    graph, groups = [], {"fx": [], "vo": []}

    def add(group, sec, name, db, tempo=1.0):
        e = events.get(name)
        if not e:
            return
        lo, hi = e.get("volume_db") or [0, 0]
        ms, label = int(sec * 1000), f"{group}{len(groups[group])}"
        speed = f",atempo={tempo}" if tempo != 1.0 else ""
        graph.append(f"amovie={rel(os.path.join(AUDIO, e['files'][0]))},{fmt}{speed},volume={(lo + hi) / 2 + db:.1f}dB,adelay={ms}|{ms}[{label}]")
        groups[group].append(f"[{label}]")

    for sec, name, db in fx:
        add("fx", sec, name, db)
    free = 0.0
    for sec, name, db in voice:  # on its moment, or as soon as the line before has been said
        at = max(sec, free)
        length = float(subprocess.run([FFPROBE, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0",
                                       os.path.join(AUDIO, events[name]["files"][0])], capture_output=True, text=True).stdout)
        free = at + (length - 0.2) / VOICE_TEMPO  # the files end in about 0.2 s of silence
        add("vo", at, name, db, VOICE_TEMPO)
        print(f"  line {name:20s} moment {sec:5.2f}s  said {at:5.2f}-{free:5.2f}s")
    if free > total:
        sys.exit("the last line runs past the end")
    # music runs unbroken through the title (a little lower under its own sound); only the effects are compressed
    graph.append(f"amovie=public/assets/audio/music/theme.mp3,atrim=0:{total},{fmt},volume=-9dB,"
                 f"volume='if(gte(t,{start}),0.7,1)':eval=frame,afade=t=out:st={total - 0.35}:d=0.35[music]")
    graph.append(f"{''.join(groups['fx'])}amix=inputs={len(groups['fx'])}:normalize=0:dropout_transition=0,"
                 f"acompressor=threshold=-12dB:ratio=4:attack=3:release=120[fxbus]")
    graph.append(f"{''.join(groups['vo'])}amix=inputs={len(groups['vo'])}:normalize=0:dropout_transition=0[vobus]")
    shutil.copy(outro, os.path.join(WORK, "outro.mp4"))  # amovie cannot take a path with spaces and a drive letter
    ms = int(start * 1000)
    graph.append(f"amovie={rel(os.path.join(WORK, 'outro.mp4'))},{fmt},adelay={ms}|{ms}[title]")
    graph.append(f"[music][fxbus][vobus][title]amix=inputs=4:normalize=0:dropout_transition=0,volume=-6dB,apad,atrim=0:{total}[out]")
    script, raw = path + ".graph.txt", path + ".raw.wav"
    with open(script, "w") as f:
        f.write(";\n".join(graph))
    run([FFMPEG, "-v", "error", "-y", "-/filter_complex", script, "-map", "[out]", "-ar", "48000", "-c:a", "pcm_f32le", raw])
    # to -14 LUFS with one fixed gain and a peak limiter, so nothing pumps; the limiter costs a little, so go again
    gain = -14 - loudness(raw)
    for _ in range(3):
        run([FFMPEG, "-v", "error", "-y", "-i", raw, "-af", f"volume={gain:.2f}dB,alimiter=limit=0.8:attack=3:release=60:level=false",
             "-ar", "48000", path])
        miss = -14 - loudness(path)
        if abs(miss) < 0.3:
            break
        gain += miss
    return len(fx), len(voice)


def loudness(path):
    log = run([FFMPEG, "-nostats", "-i", path, "-af", "ebur128", "-f", "null", "-"])
    return float(re.findall(r"I:\s+(-?[\d.]+) LUFS", log)[-1])


def deliver(name, pieces, silent, window, body, tail, outro, outro_tall):
    """Mixes and writes <name>.mp4 and <name>_vertical.mp4 from the wide picture and the vertical window's body."""
    wide, tall = os.path.join(OUT, f"{name}.mp4"), os.path.join(OUT, f"{name}_vertical.mp4")
    wav, wav_tall = os.path.join(WORK, "mix.wav"), os.path.join(WORK, "mix_tall.wav")
    n_fx, n_vo = mix(pieces, body, tail, outro, wav)
    mix(pieces, body, tail, outro_tall, wav_tall)
    run([FFMPEG, "-v", "error", "-y", "-i", silent, "-i", wav, "-map", "0:v", "-map", "1:a", "-c:v", "copy",
         "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", wide])
    # vertical: a window of the same cut (wide enough for every stamp) over a blurred fill, then the vertical title
    run([FFMPEG, "-v", "error", "-y", "-i", wide, "-i", window, "-i", outro_tall, "-i", wav_tall, "-filter_complex",
         f"[0:v]crop=608:1080,scale=270:480,boxblur=8:2,eq=brightness=-0.25,scale=1080:1920[bg];[1:v]scale=1080:-2[fg];"
         f"[bg][fg]overlay=0:(H-h)/2,trim=end_frame={body},setpts=PTS-STARTPTS,setsar=1,format=yuv420p[cut];"
         f"[2:v]scale=1080:1920:flags=lanczos,fps={FPS},setsar=1,format=yuv420p[title];[cut][title]concat=n=2:v=1[v]",
         "-map", "[v]", "-map", "3:a", "-c:v", "libx264", "-preset", "slow", "-crf", "19", "-c:a", "aac", "-b:a", "192k",
         "-movflags", "+faststart", tall])
    print(f"{wide}: {(body + tail) / FPS:.2f} s, {len(pieces)} shots, {n_fx} effects, {n_vo} lines, {loudness(wide):.1f} LUFS")
    print(f"{tall}: {loudness(tall):.1f} LUFS")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--outro", default=OUTRO)
    ap.add_argument("--outro-tall", default=OUTRO_TALL)
    a = ap.parse_args()
    for path in (a.outro, a.outro_tall):
        if not os.path.exists(path):
            sys.exit(f"no title video at {path}")
    shutil.rmtree(WORK, ignore_errors=True)
    os.makedirs(WORK)
    pieces = plan()
    body = LEAD + sum(len(f) for _, f in pieces)
    silent, window = os.path.join(WORK, "picture.mp4"), os.path.join(WORK, "tall_body.mp4")
    tail = picture(pieces, a.outro, silent, window)
    t = LEAD
    for take, frames in pieces:
        print(f"  {t / FPS:5.2f}s  {take:10s} frames {frames[0]}-{frames[-1]}")
        t += len(frames)
    deliver("yeetpowder_sizzle_v4", pieces, silent, window, body, tail, a.outro, a.outro_tall)


if __name__ == "__main__":
    main()

# ---------------------------------------------------------------------------
# end of edit.py
# ---------------------------------------------------------------------------
