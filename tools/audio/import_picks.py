#!/usr/bin/env python3
# ---------------------------------------------------------------------------
# import_picks.py
# Purpose : Brings BAMF69's soundboard picks into the game (2026-12-12: "all my notes and approve/disproves are in").
#           Reads <board>/decisions.json + sounds.json (tools/audio/soundboard.py), and for each target below writes
#           the approved takes, trimmed of silence, capped in length, mono for one-shots, matched in loudness to the
#           sound they replace (or a reference event), as OGG under public/assets/audio/.
# Usage   : python tools/audio/soundboard.py --no-serve   # board current
#           python tools/audio/import_picks.py            # writes the files and prints the audio_events.json lists
# Needs   : ffmpeg on PATH
# Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
# ---------------------------------------------------------------------------
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).parent))
from soundboard import BOARD  # noqa: E402

AUDIO = ROOT / "public/assets/audio"
# target: (board slot, name filter regex or None, mean loudness to match (dBFS, measured on the replaced sound),
#          max seconds (None = a loop, kept whole), mono, out folder)
TARGETS = {
    "casing": ("casing", None, -24.3, 0.5, True, "sfx/picks"),
    "crowd_aww": ("crowd_aww", None, -14.6, 2.5, False, "sfx/picks"),
    "crowd_cheer": ("crowd_cheer", None, -16.6, 3.0, False, "sfx/picks"),
    "crowd_ooh": ("crowd_ooh", None, -14.8, 2.5, False, "sfx/picks"),
    "fizz": ("fizz", None, -23.1, 0.6, True, "sfx/picks"),
    "pin_pull": ("pin_pull", None, -20.5, 0.6, True, "sfx/picks"),
    "shield_block": ("shield_block", None, -20.7, 0.6, True, "sfx/picks"),
    "step_metal": ("step_metal", None, -17.6, 0.45, True, "sfx/picks"),
    "step_sand": ("step_sand", None, -24.7, 0.45, True, "sfx/picks"),
    "step_scrap": ("step_scrap", None, -17.6, 0.45, True, "sfx/picks"),
    "thud": ("thud", r"soft", -17.4, 0.7, True, "sfx/picks"),
    "thud_hard": ("thud", r"hard", -14.0, 0.9, True, "sfx/picks"),
    "draw": ("draw", None, -17.6, 0.5, True, "sfx/picks"),
    "holster": ("holster", None, -17.6, 0.5, True, "sfx/picks"),
    "pump": ("pump", None, -17.6, 0.7, True, "sfx/picks"),
    "splash": ("splash", None, -19.1, 1.4, True, "sfx/picks"),
    "shark_bite": ("shark_bite", None, -19.1, 1.2, True, "sfx/picks"),
    "swim": ("swim", None, -26.0, None, True, "sfx/loops"),
    "wind_fall_fast": ("wind_fall", r"G06-wind_fall", -26.0, None, False, "sfx/loops"),
    "wind_fall_slow": ("wind_fall", r"wind_loop", -26.0, None, False, "sfx/loops"),
    "heartbeat": ("low_health", r"heartbeat", -8.9, None, True, "sfx/loops"),
    "amb_coliseum": ("amb_coliseum", None, -30.0, None, False, "ambience"),
    "amb_industrial": ("amb_industrial", None, -30.0, None, False, "ambience"),
    "amb_island": ("amb_island", None, -30.0, None, False, "ambience"),
    "amb_junkyard": ("amb_junkyard", None, -30.0, None, False, "ambience"),
    "amb_sandbox": ("amb_sandbox", None, -30.0, None, False, "ambience"),
}


def mean_db(path, filt=""):
    """Mean volume (dBFS) of the sound, silence trimmed."""
    trim = "silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse"
    out = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(path), "-af", f"{trim}{filt},volumedetect", "-f", "null", "-"],
                         capture_output=True, text=True).stderr
    return float(re.search(r"mean_volume: (-?[\d.]+) dB", out).group(1))


def approved():
    dec = json.loads((BOARD / "decisions.json").read_text(encoding="utf-8"))["sounds"]
    out = []
    for s in json.loads((BOARD / "sounds.json").read_text(encoding="utf-8"))["sounds"]:
        st = (dec.get(s["id"]) or {}).get("status") or s["status"]
        if s["kind"] == "candidate" and st == "approved for replacement":
            out.append(s)
    return out


def main():
    picks = approved()
    lists = {}
    for target, (slot, pat, ref, cap, mono, folder) in TARGETS.items():
        takes = sorted([s for s in picks if s["slot"] == slot and (not pat or re.search(pat, s["name"]))], key=lambda s: s["name"])
        if not takes:
            print(f"[warn] {target}: no approved takes")
            continue
        want = ref
        (AUDIO / folder).mkdir(parents=True, exist_ok=True)
        files = []
        for i, s in enumerate(takes, 1):
            src = BOARD / s["file"]
            name = f"{target}_{i}.ogg" if len(takes) > 1 else f"{target}.ogg"
            dest = AUDIO / folder / name
            chain = []
            if cap:
                chain += ["silenceremove=start_periods=1:start_threshold=-50dB", "areverse",
                          "silenceremove=start_periods=1:start_threshold=-50dB", "areverse",
                          f"atrim=0:{cap}", f"afade=t=out:st={max(0, cap - 0.04)}:d=0.04"]
            gain = want - mean_db(src)
            chain.append(f"volume={gain:.2f}dB")
            chain.append("alimiter=limit=0.89:level=false")
            args = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(src), "-af", ",".join(chain),
                    "-ar", "44100", "-c:a", "libvorbis", "-q:a", "4"]
            if mono:
                args += ["-ac", "1"]
            subprocess.run(args + [str(dest)], check=True)
            files.append(f"{folder}/{name}".replace("sfx/", "sfx/", 1))
            print(f"[ OK ] {dest.relative_to(ROOT)}  <- {s['name']} ({gain:+.1f} dB)")
        lists[target] = [f[len("sfx/"):] if False else f for f in files]
    print(json.dumps(lists, indent=1))
    (ROOT / "assets_src/audio/picks.json").write_text(json.dumps(
        {"_about": "Written by tools/audio/import_picks.py: which approved soundboard take became which game file.",
         "files": {f"{t}": [s["name"] for s in sorted([p for p in picks if p["slot"] == TARGETS[t][0] and (not TARGETS[t][1] or re.search(TARGETS[t][1], p["name"]))], key=lambda s: s["name"])] for t in lists},
         "lists": lists}, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
