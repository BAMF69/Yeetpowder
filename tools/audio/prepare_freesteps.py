#!/usr/bin/env python3
# ---------------------------------------------------------------------------
# prepare_freesteps.py
# Purpose : Turns Dryoma's free "Footsteps sounds" pack (https://dryoma.itch.io/footsteps-sounds; "You can use the
#           sounds for commercial and non-commercial projects") into the game's footstep clips: a few steps per
#           surface, mono, levelled to one peak, Ogg Vorbis, in public/assets/audio/sfx/steps/.
# Usage   : python tools/audio/prepare_freesteps.py --src "<folder with FreeSteps/>"    # the game's three surfaces
#           python tools/audio/prepare_freesteps.py --src ... --audition captures/sound-gaps/steps   # all 8, to listen
# Needs   : Python 3.8+ and ffmpeg on PATH. The pack itself is not in the repo.
# Notes   : MAP says which pack folder serves which game surface (sand <- Dirt, concrete <- Floor, metal <- Tiles) and
#           which clips; edit it to swap. Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
# ---------------------------------------------------------------------------
import argparse
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "assets" / "audio" / "sfx" / "steps"
# game surface: (pack folder, clip numbers, peak dBFS). Quieter ground sits lower.
MAP = {"sand": ("Dirt", [3, 8, 13, 18], -13), "concrete": ("Floor", [3, 8, 13, 18], -10), "metal": ("Tiles", [3, 8, 13, 18], -10)}


def ffmpeg(*args: str) -> subprocess.CompletedProcess:
    return subprocess.run(["ffmpeg", "-nostdin", "-hide_banner", *args], capture_output=True, text=True)


def peak_db(src: Path) -> float:
    m = re.search(r"max_volume: (-?[\d.]+) dB", ffmpeg("-i", str(src), "-af", "volumedetect", "-f", "null", "-").stderr)
    if not m:
        sys.exit(f"[FAIL] cannot measure {src}")
    return float(m.group(1))


def convert(src: Path, dst: Path, peak: float) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    gain = peak - peak_db(src)
    r = ffmpeg("-y", "-i", str(src), "-ac", "1", "-af", f"volume={gain:.2f}dB", "-c:a", "libvorbis", "-q:a", "4", str(dst))
    if r.returncode:
        sys.exit(f"[FAIL] {src.name}: {r.stderr[-300:]}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True, help="folder that holds FreeSteps/")
    ap.add_argument("--audition", help="write three clips of every surface here instead (to listen and choose)")
    a = ap.parse_args()
    pack = Path(a.src) / "FreeSteps"
    if not pack.is_dir():
        sys.exit(f"[FAIL] {pack} not found")
    if a.audition:
        for folder in sorted(p for p in pack.iterdir() if p.is_dir()):
            for n in (3, 10, 17):
                convert(next(folder.glob(f"*-{n:03d}.ogg")), Path(a.audition) / f"{folder.name.lower()}_{n}.ogg", -10)
        print(f"[ OK ] audition clips in {a.audition}")
        return 0
    for surface, (folder, nums, peak) in MAP.items():
        for i, n in enumerate(nums, start=1):
            src = next((pack / folder).glob(f"*-{n:03d}.ogg"))
            convert(src, OUT / f"step_{surface}_{i}.ogg", peak)
        print(f"[ OK ] {surface}: {len(nums)} clips from {folder}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
