# ---------------------------------------------------------------------------
# edit.py
# Purpose : Cut the sizzle reel from the takes tools/film/capture.mjs wrote: picture cut on the music's beat grid,
#           audio rebuilt from each take's sound log with the game's own files, the logo end card.
# Usage   : python tools/film/edit.py [--takes captures/film] [--out captures/film/out]
#           writes yeetpowder_sizzle_v2.mp4 (1920x1080 60 fps) and yeetpowder_sizzle_v2_vertical.mp4 (1080x1920).
# Notes   : Needs ffmpeg on PATH (or the winget link). Music: public/assets/audio/music/theme.mp3 (168 bpm, beat 1 at
#           0 s: measured by onset autocorrelation 2026-12-07). Each move appears once, hits land on beats, and the
#           ultraslash is the footage BAMF69 approved (captures/film/locked, local only).
# Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
# ---------------------------------------------------------------------------
import argparse, json, os, shutil, subprocess, sys

FPS = 60
BPM = 168
BEAT = FPS * 60 / BPM  # 21.43 frames
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
AUDIO = os.path.join(ROOT, "public", "assets", "audio")
FFMPEG = shutil.which("ffmpeg") or os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\WinGet\Links\ffmpeg.exe")

# what the reel must say: the variant the brief named, whatever the take rolled
SWAP = {"vo_headshot": "vo_headshot_b", "vo_headshot_a": "vo_headshot_b", "vo_bashed": "vo_bashed_a"}
# your-own-wipeout reactions read wrong in a highlight (the bot bonking a wall triggers them too)
DROP = ("crowd_aww", "vo_bonked", "vo_knockout", "vo_big_air@copter", "pickup", "heal", "switch", "vo_gatling_copter@ultra")

# Each move once, in order, ultraslash last. anchor: the take frame of the hit (a sound, or a fixed frame);
# on: the beat of the move it lands on; beats: the move's length; shots: (take, first frame after the anchor
# it is on screen from; None = from the start). A second view picks up where the first left off.
MOVES = [
    {"anchor": 69, "on": 1.5, "beats": 9, "shots": [("air_tp", None), ("air_fp", 60)]},
    {"anchor": "vo_bashed", "on": 2.5, "beats": 8, "shots": [("bash_fp", None), ("bash_tp", -6)]},
    {"anchor": "vo_yeetreap", "on": 3, "beats": 7, "shots": [("reap_fp", None), ("reap_tp", -4)]},
    {"anchor": "vo_headshot", "on": 3.5, "beats": 9, "shots": [("headshot_fp", None), ("headshot_tp", -3)]},
    {"anchor": 34, "on": 1.5, "beats": 9, "shots": [("copter_tp", None)]},
]
TITLE_BEATS = 10
ULTRA_FRAMES = (28, 79)  # the approved footage (captures/film/locked), the second piece without its dead tail


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True, cwd=ROOT)
    if r.returncode:
        sys.exit(f"ffmpeg failed:\n{' '.join(cmd)}\n{r.stderr[-2000:]}")


def sounds_of(takes, tid):
    path = os.path.join(takes, "locked", "ultra_sounds.json") if tid == "ultra" else os.path.join(takes, tid, "sounds.json")
    with open(path) as f:
        return json.load(f)["sounds"]


def plan(takes):
    """Pieces: (take, first frame, frames), cut so each hit lands on a beat of the music."""
    pieces, done = [], 0
    for m in MOVES:
        first = m["shots"][0][0]
        anchor = m["anchor"]
        if isinstance(anchor, str):
            hits = [s[0] for s in sounds_of(takes, first) if s[1].startswith(anchor)]
            if not hits:
                sys.exit(f"{first}: no {anchor} in the take: recapture it")
            anchor = hits[0]
        end_beat = done + m["beats"]
        length = round(end_beat * BEAT) - round(done * BEAT)
        start = anchor - round(m["on"] * BEAT)
        if start < 0:
            sys.exit(f"{first}: the take starts too late for its beat ({start})")
        cuts = [start] + [anchor + off for _, off in m["shots"][1:]] + [start + length]
        for i, (tid, _) in enumerate(m["shots"]):
            pieces.append((tid, cuts[i], cuts[i + 1] - cuts[i]))
        done = end_beat
    pieces.append(("ultra", 0, ULTRA_FRAMES[0]))
    pieces.append(("ultra", ULTRA_FRAMES[0], ULTRA_FRAMES[1]))
    return pieces


def render_pieces(takes, pieces, work):
    files = []
    enc = ["-c:v", "libx264", "-preset", "medium", "-crf", "14", "-pix_fmt", "yuv420p", "-r", str(FPS)]
    for i, (tid, a, n) in enumerate(pieces):
        out = os.path.join(work, f"p{i:02d}.mp4")
        if tid == "ultra":
            # approved picture, plus the game's stamp filmed on a clear background over the same take frames
            clip = os.path.join(takes, "locked", "ultra_a.mp4" if a == 0 else "ultra_b.mp4")
            run([FFMPEG, "-v", "error", "-y", "-i", clip, "-framerate", str(FPS), "-start_number", str(a),
                 "-i", os.path.join(takes, "ultra_stamp", "f_%05d.png"), "-filter_complex", "[0][1]overlay=format=auto",
                 "-frames:v", str(n), *enc, out])
        else:
            frames = os.path.join(takes, tid, "f_%05d.jpg")
            have = len([x for x in os.listdir(os.path.dirname(frames)) if x.endswith(".jpg")])
            if a + n > have:
                sys.exit(f"{tid}: needs frame {a + n}, has {have}")
            run([FFMPEG, "-v", "error", "-y", "-framerate", str(FPS), "-start_number", str(a), "-i", frames,
                 "-frames:v", str(n), "-vf", "scale=in_range=pc:out_range=tv,format=yuv420p", *enc, out])
        files.append(out)
    return files


def end_card(work, frames):
    out = os.path.join(work, "title.mp4")
    logo = os.path.join(ROOT, "public", "assets", "ui", "title_metal.webp")
    zoom = f"zoompan=z='1+0.05*on/{frames}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s=1920x1080:fps={FPS}"
    run([FFMPEG, "-v", "error", "-y", "-loop", "1", "-i", logo, "-frames:v", str(frames),
         "-vf", f"scale=3840:2160,{zoom},fade=in:st=0:d=0.12:color=white,fade=out:st={frames/FPS-0.5}:d=0.5",
         "-c:v", "libx264", "-preset", "medium", "-crf", "14", "-pix_fmt", "yuv420p", out])
    return out


def event_file(events, name):
    e = events.get(name)
    if not e:
        return None, 0
    lo, hi = (e.get("volume_db") or [0, 0])
    return os.path.join(AUDIO, e["files"][0]), (lo + hi) / 2


def dropped(name, move):
    return any(name.startswith(d.split("@")[0]) and ("@" not in d or d.split("@")[1] == move) for d in DROP)


def mix(takes, pieces, title_at, total, out_wav):
    with open(os.path.join(ROOT, "data", "audio_events.json")) as f:
        events = json.load(f)["events"]
    cues, t = [], 0  # (seconds, file, dB)
    for tid, a, n in pieces:
        move = tid.split("_")[0]
        sounds = sounds_of(takes, tid)
        seen = set()
        for fr, name, off in sounds:
            if a <= fr < a + n and not dropped(name, move):
                name = SWAP.get(name, name)
                key = (fr, name)
                if key in seen:
                    continue
                seen.add(key)
                path, db = event_file(events, name)
                if path and os.path.exists(path):
                    boost = 4 if name.startswith("vo_") else 0
                    cues.append(((t + fr - a) / FPS, path, db + max(off, -30) + boost))
        t += n
    path, db = event_file(events, "vo_title_alt")
    cues.append((title_at / FPS + 0.15, path or os.path.join(AUDIO, "vo", "announcer_title_alt.mp3"), 4))
    # the Gatling's 15 rounds a second: thin it to every other shot so it stays a rattle, not a wall
    thinned, last = [], {}
    for c in sorted(cues):
        if "rifle_" in c[1] or "brrt" in c[1]:
            if c[0] - last.get(c[1], -1) < 0.11:
                continue
            last[c[1]] = c[0]
        thinned.append(c)
    cues = thinned
    # every cue is an amovie source inside one graph script: a command line with ~150 inputs is too long for Windows
    rel = lambda p: os.path.relpath(p, ROOT).replace("\\", "/")
    graph = [f"amovie=public/assets/audio/music/theme.mp3,atrim=0:{total/FPS},aformat=sample_rates=48000:channel_layouts=stereo,volume=-9dB,afade=t=out:st={total/FPS-1.6}:d=1.6[m]"]
    for i, (sec, path, db) in enumerate(cues):
        ms = int(sec * 1000)
        graph.append(f"amovie={rel(path)},aformat=sample_rates=48000:channel_layouts=stereo,volume={db:.1f}dB,adelay={ms}|{ms}[s{i}]")
    ins = "[m]" + "".join(f"[s{i}]" for i in range(len(cues)))
    graph.append(f"{ins}amix=inputs={len(cues)+1}:normalize=0:dropout_transition=0,volume=-6dB,loudnorm=I=-14:TP=-1.5:LRA=11,atrim=0:{total/FPS}[out]")
    script = out_wav + ".graph.txt"
    with open(script, "w") as f:
        f.write(";\n".join(graph))
    args = [FFMPEG, "-v", "error", "-y", "-/filter_complex", script, "-map", "[out]", "-ar", "48000", out_wav]
    run(args)
    return len(cues)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--takes", default=os.path.join(ROOT, "captures", "film"))
    ap.add_argument("--out", default=os.path.join(ROOT, "captures", "film", "out"))
    a = ap.parse_args()
    work = os.path.join(a.out, "work")
    shutil.rmtree(work, ignore_errors=True)
    os.makedirs(work)
    pieces = plan(a.takes)
    files = render_pieces(a.takes, pieces, work)
    title = round(TITLE_BEATS * BEAT)
    files.append(end_card(work, title))
    with open(os.path.join(work, "list.txt"), "w") as f:
        f.writelines(f"file '{os.path.basename(x)}'\n" for x in files)
    body = sum(p[2] for p in pieces)
    total = body + title
    wav = os.path.join(work, "mix.wav")
    cues = mix(a.takes, pieces, body, total, wav)
    wide = os.path.join(a.out, "yeetpowder_sizzle_v2.mp4")
    run([FFMPEG, "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", os.path.join(work, "list.txt"), "-i", wav,
         "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p",
         "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-shortest", wide])
    # vertical: a near-square window of the same cut over a blurred fill, so the stamps and both fighters stay in frame
    tall = os.path.join(a.out, "yeetpowder_sizzle_v2_vertical.mp4")
    run([FFMPEG, "-v", "error", "-y", "-i", wide, "-filter_complex",
         f"[0:v]split=3[a][b][c];[a]crop=608:1080,scale=270:480,boxblur=8:2,eq=brightness=-0.25,scale=1080:1920[bg];"
         f"[b]crop=1280:1080,scale=1080:-2[fg];[c]scale=1080:-2[logo];[bg][fg]overlay=0:(H-h)/2:enable='lt(t,{body/FPS})'[g];"
         f"[g][logo]overlay=0:(H-h)/2:enable='gte(t,{body/FPS})',format=yuv420p[v]",
         "-map", "[v]", "-map", "0:a", "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-c:a", "copy",
         "-movflags", "+faststart", tall])
    print(f"{wide}: {total/FPS:.2f} s, {len(pieces)} shots, {cues} sound cues")
    print(tall)


if __name__ == "__main__":
    main()

# ---------------------------------------------------------------------------
# end of edit.py
# ---------------------------------------------------------------------------
