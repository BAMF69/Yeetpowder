#!/usr/bin/env python3
# ---------------------------------------------------------------------------
# prepare_snake.py
# Purpose : Turns the picked takes from SnakeF8's two free gun packs ("Snake's Authentic Gun Sounds" and "Snake's
#           SECOND Authentic Gun Sounds", A-0027) into short game-ready OGGs: leading silence cut, trimmed to a
#           length that suits each gun, faded out, mono, peaks at -1 dBFS. The real gunshots play UNDER the code-made
#           cartoon sounds (data/audio_layers.json), so the guns get weight and the game stays silly.
# Usage   : python tools/audio/prepare_snake.py --src <folder holding the two unzipped packs>
#           python tools/audio/prepare_snake.py --check      (every output listed below exists)
# Notes   : The packs themselves are not in the repo (12 MB + 11 MB of WAV and MP3): get them free from
#           f8studios.itch.io (the URLs are in docs/licenses/A-0027.txt). Needs ffmpeg with libvorbis.
#           Lengths and fades are picked by ear for a fast arena shooter; tune PICKS and rerun.
# Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
# ---------------------------------------------------------------------------
import argparse
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public/assets/audio/sfx/snake"

# output name -> (file name in either pack, seconds kept, fade-out seconds). Searched by exact file name, WAV only.
PICKS = {
    # gunshots, layered under the cartoon shots
    "pistol_9mm": ("9mm Single Isolated.wav", 0.45, 0.25),            # Pea Pistol
    "pistol_22": ("22LR Single Isolated WAV.wav", 0.40, 0.25),        # Pea Pistol, second take
    "shotgun_20g": ("20 Gauge Single.wav", 1.10, 0.60),               # Boomstick (with its natural tail)
    "sniper_308": ("308 Single.wav", 1.30, 0.70),                     # Spin Doctor and Reaper
    "sniper_762r": ("762x54r Single WAV.wav", 1.20, 0.60),            # Spin Doctor and Reaper, second take
    "rifle_762": ("762x39 Single Isolated WAV.wav", 0.28, 0.15),      # Gatling Copter: short, it fires fast
    "rifle_556": ("556 Single Isolated WAV.wav", 0.28, 0.15),         # Gatling Copter, second take
    "revolver_556": ("556 Single WAV.wav", 0.90, 0.50),               # Sakura's revolver
    # handling
    "reload_pistol": ("9mm Pistol Reload 1.wav", 0.40, 0.05),
    "reload_shotgun": ("Pump Shell Load WAV.wav", 0.85, 0.10),
    "reload_sniper": ("308 Magazine Part 1 WAV.wav", 0.60, 0.08),
    "reload_copter": ("AK Reload Part 1 WAV.wav", 0.70, 0.08),
    "reload_revolver": ("44 Magnum Open Cylinder.wav", 0.65, 0.08),
    "loaded_pistol": ("9mm Pistol Slide Release.wav", 0.32, 0.05),
    "loaded_shotgun": ("Pump Reload Part 2 WAV.wav", 0.70, 0.08),
    "loaded_sniper": ("308 Bolt Cycle WAV.wav", 0.96, 0.10),
    "loaded_copter": ("AK Rack WAV.wav", 1.00, 0.10),
    "loaded_revolver": ("44 Magnum Close Cylinder.wav", 0.35, 0.05),
    "dry_pistol": ("9mm Pistol Dry Fire.wav", 0.34, 0.05),
}
PEAK_DB = -1.0


def find(src: Path, name: str) -> Path:
    """The pack file with this exact name (the packs keep MP3 copies in MP3 folders; skip those)."""
    hits = [p for p in src.rglob(name) if "MP3" not in p.parts]
    if not hits:
        raise SystemExit(f"error: '{name}' is not under {src}: unzip both packs there (see the file header)")
    return hits[0]


def peak_db(path: Path, filt: str) -> float:
    """The loudest sample after the trim filter, in dBFS (ffmpeg volumedetect)."""
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(path), "-af", filt + ",volumedetect",
                        "-f", "null", "-"], capture_output=True, text=True, check=True)
    m = re.search(r"max_volume:\s*(-?[\d.]+) dB", r.stderr)
    if not m:
        raise SystemExit(f"error: ffmpeg gave no level for {path}")
    return float(m.group(1))


def prepare(src: Path, out: Path, debug: bool) -> None:
    out.mkdir(parents=True, exist_ok=True)
    for name, (file, keep, fade) in PICKS.items():
        path = find(src, file)
        # cut leading silence so the shot lands with the muzzle flash, then keep `keep` s and fade the tail
        trim = (f"silenceremove=start_periods=1:start_threshold=-45dB,atrim=0:{keep},"
                f"afade=t=out:st={max(0.0, keep - fade):.3f}:d={fade},aformat=channel_layouts=mono")
        gain = PEAK_DB - peak_db(path, trim)
        dest = out / f"{name}.ogg"
        subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(path),
                        "-af", f"{trim},volume={gain:.2f}dB", "-ar", "44100", "-c:a", "libvorbis", "-q:a", "5",
                        str(dest)], check=True)
        if debug:
            print(f"  {name}: {path.name}, {keep} s, gain {gain:+.1f} dB, {dest.stat().st_size} bytes")
    total = sum(p.stat().st_size for p in out.glob("*.ogg"))
    print(f"prepare_snake: {len(PICKS)} sounds in {out.relative_to(ROOT)} ({total // 1024} KB)")


def check(out: Path) -> int:
    missing = [n for n in PICKS if not (out / f"{n}.ogg").is_file()]
    for n in missing:
        print(f"missing: {out.relative_to(ROOT)}/{n}.ogg (run with --src)")
    if not missing:
        print(f"prepare_snake: all {len(PICKS)} sounds present")
    return 1 if missing else 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__ or "Prepare SnakeF8 gun sounds for Yeetpowder.")
    ap.add_argument("--src", type=Path, help="folder holding the two unzipped packs")
    ap.add_argument("--check", action="store_true", help="only check the outputs exist")
    ap.add_argument("--debug", action="store_true", help="print each file's gain and size")
    a = ap.parse_args()
    if a.check:
        return check(OUT)
    if not a.src:
        ap.error("--src is required (or --check)")
    if not shutil.which("ffmpeg"):
        raise SystemExit("error: ffmpeg is not on PATH")
    prepare(a.src.resolve(), OUT, a.debug)
    return 0


if __name__ == "__main__":
    sys.exit(main())

# End of prepare_snake.py
