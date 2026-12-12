#!/usr/bin/env python3
# ---------------------------------------------------------------------------
# yeet_sounds.py
# Purpose : Yeetpowder's placeholder sounds, made in code with Wavesmith's synth (retro sfxr-style, no download, no
#           license question: the output is ours). One table of recipes below; this script writes each recipe as
#           JSON (assets_src/audio/, the source of truth) and renders it to public/assets/audio/sfx/*.wav.
# Usage   : python tools/audio/yeet_sounds.py            # render everything (overwrites)
#           python tools/audio/yeet_sounds.py bonk boom  # only these sounds
#           then: python tools/audio/wavesmith/wavesmith.py events validate data/audio_events.json --root public/assets/audio
# Needs   : Python 3.8+ only (Wavesmith is in tools/audio/wavesmith/)
# Notes   : Variants are small pitch/length changes of one recipe, so a sound never repeats identically; the
#           events file adds a pitch range on top. Tune a sound here, rerun, reload the game. Parameters are the
#           synth's (python tools/audio/wavesmith/wavesmith.py synth --list): wave, freq, slide, duty, vibrato_*,
#           repeat, attack, sustain, decay, punch, lowpass, highpass, volume.
# Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
# ---------------------------------------------------------------------------
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SYNTH = ROOT / "tools" / "audio" / "wavesmith" / "wavesmith.py"
SRC = ROOT / "assets_src" / "audio"
OUT = ROOT / "public" / "assets" / "audio" / "sfx"

# name: (recipe, variant multipliers on freq). Comments say what the sound is for.
SOUNDS = {
    "crane_beep": ({"wave": "square", "freq": 1020, "duty": 0.46, "attack": 0.01,
                    "sustain": 0.18, "decay": 0.025, "lowpass": 2400, "volume": 0.23}, [1.0]),
    "forklift_skid": ({"wave": "saw", "freq": 1180, "slide": -0.28, "vibrato_depth": 7, "vibrato_rate": 23,
                       "attack": 0.10, "sustain": 0.34, "decay": 0.21, "highpass": 1050, "lowpass": 4200,
                       "volume": 0.21}, [1.0]),
    "tank_whoosh": ({"wave": "noise", "freq": 800, "attack": 0.10, "sustain": 0.35, "decay": 0.24,
                      "highpass": 180, "lowpass": 2600, "volume": 0.32}, [1.0]),
    # Pea Pistol: a bright cartoon "pew-pop"
    "pea": ({"wave": "square", "freq": 980, "slide": -2.6, "duty": 0.3, "sustain": 0.02, "decay": 0.09,
             "punch": 0.5, "lowpass": 7000, "volume": 0.42}, [1.0, 1.07, 0.94]),
    # Boomstick: a fat noisy BOOM with a long tail
    "boom": ({"wave": "noise", "freq": 95, "slide": -0.9, "sustain": 0.09, "decay": 0.55, "punch": 0.8,
              "lowpass": 2600, "volume": 0.42}, [1.0, 0.9]),
    # Spin Doctor: a sharp KRAK that rings out
    "krak": ({"wave": "noise", "freq": 620, "slide": -2.2, "sustain": 0.025, "decay": 0.4, "punch": 0.9,
              "lowpass": 7000, "highpass": 180, "volume": 0.45}, [1.0, 1.08]),
    # Gatling Copter: one bullet "tk" (plays many times a second)
    "brrt": ({"wave": "noise", "freq": 320, "slide": -1.5, "sustain": 0.008, "decay": 0.045, "punch": 0.6,
              "lowpass": 4500, "volume": 0.4}, [1.0, 1.12, 0.9]),
    # Gatling Copter: the rotor "wup", retriggered while firing so it chops like a helicopter
    "wup": ({"wave": "saw", "freq": 62, "vibrato_depth": 5, "vibrato_rate": 16, "sustain": 0.16, "decay": 0.06,
             "lowpass": 900, "volume": 0.55}, [1.0, 1.05]),
    # a launch: the slide whistle going up ("fweeee!")
    "whistle": ({"wave": "sine", "freq": 420, "slide": 2.2, "vibrato_depth": 0.4, "vibrato_rate": 7,
                 "attack": 0.02, "sustain": 0.42, "decay": 0.12, "volume": 0.42}, [1.0, 1.12, 0.9]),
    # wall bonk: a hollow cartoon BONK
    "bonk": ({"wave": "triangle", "freq": 210, "slide": -1.8, "sustain": 0.03, "decay": 0.26, "punch": 0.9,
              "lowpass": 2400, "volume": 0.5}, [1.0, 1.1, 0.9]),
    # dummy hit: a little thwack
    "thwack": ({"wave": "saw", "freq": 380, "slide": -3.0, "sustain": 0.02, "decay": 0.12, "punch": 0.5,
                "lowpass": 3500, "volume": 0.38}, [1.0, 1.1, 0.9]),
    # dummy knocked out: a comic "boing" as it flies
    "boing": ({"wave": "sine", "freq": 260, "slide": 0.9, "vibrato_depth": 5, "vibrato_rate": 13,
               "sustain": 0.28, "decay": 0.22, "volume": 0.45}, [1.0, 1.1]),
    # hard landing
    "thud": ({"wave": "noise", "freq": 70, "slide": -1.2, "sustain": 0.015, "decay": 0.12, "punch": 0.4,
              "lowpass": 1400, "volume": 0.45}, [1.0, 0.9]),
    # copter overheat: a sputtering alarm
    "sputter": ({"wave": "square", "freq": 760, "slide": -0.8, "duty": 0.3, "vibrato_depth": 3,
                 "vibrato_rate": 19, "repeat": 0.12, "sustain": 0.45, "decay": 0.15, "lowpass": 5000,
                 "volume": 0.36}, [1.0]),
    # copter crash landing: KABOOM
    "kaboom": ({"wave": "noise", "freq": 105, "slide": -0.6, "sustain": 0.15, "decay": 0.95, "punch": 0.7,
                "lowpass": 3000, "volume": 0.45}, [1.0]),
    # weapon switch: a small click
    "click": ({"wave": "square", "freq": 1400, "duty": 0.2, "sustain": 0.012, "decay": 0.03, "volume": 0.28},
              [1.0]),
    # Fight Back: a dummy throws its ball (a rising "fwip")
    "lob": ({"wave": "square", "freq": 300, "slide": 1.8, "duty": 0.4, "sustain": 0.04, "decay": 0.1,
             "lowpass": 4000, "volume": 0.35}, [1.0, 1.08]),
    # Rocket Launcher: a short pressure crack with a falling exhaust rush.
    "rocket_backblast": ({"wave": "noise", "freq": 420, "slide": -1.85, "attack": 0.003, "sustain": 0.10,
                           "decay": 0.42, "punch": 0.85, "lowpass": 3900, "highpass": 75, "volume": 0.49}, [1.0]),
    "rocket_port_open": ({"wave": "noise", "freq": 1500, "slide": -1.35, "repeat": 0.047, "sustain": 0.054,
                          "decay": 0.073, "punch": 0.65, "lowpass": 5700, "highpass": 510, "volume": 0.48}, [1.0]),
    "rocket_round_seat": ({"wave": "noise", "freq": 620, "slide": -1.9, "attack": 0.024, "sustain": 0.048,
                           "decay": 0.13, "punch": 0.6, "lowpass": 2900, "highpass": 215, "volume": 0.46}, [1.0]),
    "rocket_port_latch": ({"wave": "triangle", "freq": 370, "slide": -2.0, "repeat": 0.035, "sustain": 0.04,
                           "decay": 0.075, "punch": 0.86, "lowpass": 3800, "volume": 0.49}, [1.0]),
    "shotgun_break_open": ({"wave": "noise", "freq": 1500, "slide": -1.35, "repeat": 0.037, "sustain": 0.04,
                            "decay": 0.085, "punch": 0.68, "lowpass": 5900, "highpass": 530, "volume": 0.42}, [1.0]),
    "shotgun_shell_seat": ({"wave": "noise", "freq": 2100, "slide": -1.2, "sustain": 0.012, "decay": 0.062,
                            "punch": 0.73, "lowpass": 4900, "highpass": 850, "volume": 0.37}, [1.0]),
    "shotgun_break_close": ({"wave": "noise", "freq": 660, "slide": -1.5, "sustain": 0.022, "decay": 0.115,
                             "punch": 0.82, "lowpass": 3900, "highpass": 190, "volume": 0.42}, [1.0]),
    # Kaboomerax canister: threads scrape, the fresh canister seats, then the collar locks.
    "axe_canister_loosen": ({"wave": "noise", "freq": 940, "slide": -0.7, "repeat": 0.071, "attack": 0.008,
                             "sustain": 0.155, "decay": 0.086, "punch": 0.4, "lowpass": 4100,
                             "highpass": 500, "volume": 0.39}, [1.0]),
    "axe_canister_seat": ({"wave": "noise", "freq": 430, "slide": -1.5, "sustain": 0.027, "decay": 0.098,
                           "punch": 0.75, "lowpass": 2700, "highpass": 220, "volume": 0.48}, [1.0]),
    "axe_canister_lock": ({"wave": "noise", "freq": 1630, "slide": -0.9, "repeat": 0.03, "sustain": 0.041,
                           "decay": 0.07, "punch": 0.7, "lowpass": 5600, "highpass": 1000, "volume": 0.43}, [1.0]),
    # a ball splats on a wall
    "splat": ({"wave": "noise", "freq": 240, "slide": -1.6, "sustain": 0.01, "decay": 0.12, "punch": 0.5,
               "lowpass": 2200, "volume": 0.4}, [1.0, 0.9]),
    # you get hit
    "ouch": ({"wave": "saw", "freq": 300, "slide": -2.2, "sustain": 0.03, "decay": 0.16, "punch": 0.6,
              "lowpass": 2500, "volume": 0.45}, [1.0, 0.92]),
    # low health: a short, steady warning beep
    "low_health": ({"wave": "triangle", "freq": 940, "attack": 0.006, "sustain": 0.13, "decay": 0.08,
                    "volume": 0.72}, [1.0]),
    # you are knocked out: a long falling whistle
    "ko": ({"wave": "sine", "freq": 900, "slide": -1.4, "vibrato_depth": 0.6, "vibrato_rate": 8,
            "sustain": 0.7, "decay": 0.25, "volume": 0.42}, [1.0]),
    # picking up a gun
    "pickup": ({"wave": "square", "freq": 660, "arp_mult": 1.5, "arp_time": 0.08, "duty": 0.4, "sustain": 0.12,
                "decay": 0.22, "punch": 0.3, "lowpass": 8000, "volume": 0.38}, [1.0]),
    # a run-and-gun tumble starts: a quick wobbly whistle down
    "tumble": ({"wave": "sine", "freq": 700, "slide": -2.0, "vibrato_depth": 2, "vibrato_rate": 14,
                "sustain": 0.35, "decay": 0.12, "volume": 0.4}, [1.0, 1.1]),
    # a dummy starts glowing: about to shoot
    "alert": ({"wave": "square", "freq": 1100, "duty": 0.3, "repeat": 0.09, "sustain": 0.17, "decay": 0.03,
               "volume": 0.26}, [1.0]),
    # --- Body sounds (A-0055). Short, quiet, mono noise bursts: they sit under the guns (the player's shot leads). ---
    # footsteps, one recipe per surface; three variants each so a run never machine-guns one sample
    "step_sand": ({"wave": "noise", "freq": 380, "slide": -0.6, "attack": 0.012, "sustain": 0.018, "decay": 0.1,
                   "lowpass": 1700, "highpass": 260, "volume": 0.3}, [1.0, 0.9, 1.12]),
    "step_concrete": ({"wave": "noise", "freq": 520, "slide": -1.6, "sustain": 0.008, "decay": 0.065, "punch": 0.6,
                       "lowpass": 3400, "highpass": 330, "volume": 0.3}, [1.0, 0.92, 1.1]),
    "step_metal": ({"wave": "square", "freq": 760, "slide": -0.9, "duty": 0.12, "sustain": 0.006, "decay": 0.085,
                    "punch": 0.5, "lowpass": 4600, "highpass": 420, "volume": 0.22}, [1.0, 1.13, 0.9]),
    # take-off: a short rising scuff of shoe and cloth
    "jump": ({"wave": "noise", "freq": 560, "slide": 0.9, "attack": 0.01, "sustain": 0.03, "decay": 0.1,
              "lowpass": 2800, "highpass": 280, "volume": 0.28}, [1.0, 1.1]),
    # soft landing (a hop off a step) and the heavy one (a real fall or the hero landing)
    "land": ({"wave": "noise", "freq": 110, "slide": -1.2, "sustain": 0.015, "decay": 0.11, "punch": 0.5,
              "lowpass": 1500, "highpass": 90, "volume": 0.38}, [1.0, 0.9]),
    "land_heavy": ({"wave": "noise", "freq": 70, "slide": -0.8, "sustain": 0.045, "decay": 0.36, "punch": 0.85,
                    "lowpass": 1150, "highpass": 50, "volume": 0.5}, [1.0]),
    # getting up after a tumble: cloth and gear rustle
    "standup": ({"wave": "noise", "freq": 760, "slide": -0.3, "attack": 0.05, "sustain": 0.13, "decay": 0.17,
                 "lowpass": 3200, "highpass": 420, "volume": 0.2}, [1.0, 0.93]),
    # weapon switch: the old gun goes away (a soft thump) and the new one comes up (a short rising shnk)
    "holster": ({"wave": "noise", "freq": 480, "slide": -1.1, "sustain": 0.02, "decay": 0.085, "punch": 0.6,
                 "lowpass": 2400, "highpass": 200, "volume": 0.3}, [1.0, 0.92]),
    "draw": ({"wave": "noise", "freq": 1100, "slide": 0.9, "attack": 0.012, "sustain": 0.035, "decay": 0.09,
              "lowpass": 5200, "highpass": 650, "volume": 0.26}, [1.0, 1.1]),
    # --- Gun details (A-0055) ---
    # a bullet hits the Yeet Shield: a short metal "tang"
    "shield_block": ({"wave": "square", "freq": 1250, "slide": -0.4, "duty": 0.18, "sustain": 0.01, "decay": 0.26,
                      "punch": 0.7, "lowpass": 6500, "highpass": 600, "volume": 0.24}, [1.0, 1.12, 0.9]),
    # Gatling Copter: the barrels wind up before the first burst and wind down after the last
    "spin_up": ({"wave": "saw", "freq": 90, "slide": 1.8, "vibrato_depth": 0.3, "vibrato_rate": 22, "attack": 0.05,
                 "sustain": 0.45, "decay": 0.1, "lowpass": 1800, "volume": 0.3}, [1.0]),
    "spin_down": ({"wave": "saw", "freq": 340, "slide": -1.5, "vibrato_depth": 0.3, "vibrato_rate": 20, "attack": 0.02,
                   "sustain": 0.5, "decay": 0.3, "lowpass": 1800, "volume": 0.28}, [1.0]),
    # a rocket leaves the tube: a rushing whoosh under the backblast
    "rocket_launch": ({"wave": "noise", "freq": 520, "slide": 0.6, "attack": 0.03, "sustain": 0.25, "decay": 0.3,
                       "lowpass": 3200, "highpass": 160, "volume": 0.38}, [1.0]),
    # grenade: the pin slides out
    "pin_pull": ({"wave": "square", "freq": 1900, "slide": -0.2, "duty": 0.15, "sustain": 0.012, "decay": 0.07,
                  "punch": 0.5, "lowpass": 6500, "highpass": 900, "volume": 0.26}, [1.0, 1.1, 0.92]),
    # a spent case bounces on the floor (pistol and Spin Doctor)
    "casing": ({"wave": "square", "freq": 3200, "slide": -0.15, "duty": 0.3, "arp_mult": 1.06, "arp_time": 0.045,
                "sustain": 0.006, "decay": 0.12, "lowpass": 8500, "highpass": 1800, "volume": 0.16}, [1.0, 1.15, 0.88]),
    # Boomstick: the forend racks a fresh shell (clack-clack)
    "pump": ({"wave": "noise", "freq": 700, "slide": -1.0, "repeat": 0.12, "sustain": 0.22, "decay": 0.08,
              "punch": 0.5, "lowpass": 4200, "highpass": 300, "volume": 0.34}, [1.0]),
    # reload starts: a mechanical clack (magazine out)
    "reload": ({"wave": "noise", "freq": 900, "slide": -1.0, "repeat": 0.09, "sustain": 0.16, "decay": 0.05,
                "punch": 0.5, "lowpass": 5000, "highpass": 400, "volume": 0.32}, [1.0]),
    # reload done: a two-tone "chk-chk"
    "loaded": ({"wave": "square", "freq": 700, "arp_mult": 1.6, "arp_time": 0.05, "duty": 0.25, "sustain": 0.06,
                "decay": 0.06, "punch": 0.5, "lowpass": 6000, "volume": 0.3}, [1.0]),
    # pulling the trigger on an empty gun: a dry click
    "dry": ({"wave": "noise", "freq": 1800, "sustain": 0.008, "decay": 0.03, "punch": 0.6, "highpass": 800,
             "volume": 0.3}, [1.0]),
    # gunblade slash: a whoosh through the air
    "swish": ({"wave": "noise", "freq": 1400, "slide": -1.2, "attack": 0.02, "sustain": 0.06, "decay": 0.1,
               "lowpass": 6000, "highpass": 700, "volume": 0.34}, [1.0, 1.1, 0.9]),
    # a blade connecting: a bright metal "shing"
    "shing": ({"wave": "saw", "freq": 1900, "slide": -0.6, "vibrato_depth": 0.3, "vibrato_rate": 30, "sustain": 0.05,
               "decay": 0.22, "punch": 0.6, "highpass": 900, "volume": 0.32}, [1.0, 1.06, 0.94]),
    # the Six-Shot Sakura's revolver: a short sharp bang
    "revolver": ({"wave": "noise", "freq": 420, "slide": -1.8, "sustain": 0.02, "decay": 0.18, "punch": 0.8,
                  "lowpass": 5000, "volume": 0.42}, [1.0, 1.08]),
    # dummy respawn: a soft pop-in
    "popin": ({"wave": "square", "freq": 420, "slide": 1.6, "duty": 0.35, "sustain": 0.05, "decay": 0.12,
               "lowpass": 6000, "volume": 0.3}, [1.0]),
    # yeetpowder burning: a bright crackling fizz layered on every shot (the pink propellant, design doc Lore)
    "fizz": ({"wave": "noise", "freq": 2600, "slide": -0.5, "vibrato_depth": 4, "vibrato_rate": 38, "attack": 0.004,
              "sustain": 0.05, "decay": 0.28, "highpass": 2200, "lowpass": 9000, "volume": 0.32}, [1.0, 1.1, 0.92]),
}


def render(name: str, recipe: dict, mults: list) -> list:
    files = []
    for i, m in enumerate(mults, start=1):
        r = dict(recipe)
        r["freq"] = round(r["freq"] * m, 2)
        stem = name if len(mults) == 1 else f"{name}_{i}"
        rpath = SRC / f"{stem}.sfx.json"
        wpath = OUT / f"{stem}.wav"
        # the synth reads its numbers from "params" (a flat file silently renders the defaults)
        rpath.write_text(json.dumps({"tool": "sfx_synth", "name": stem, "params": r}, indent=1) + "\n", encoding="utf-8")
        res = subprocess.run([sys.executable, str(SYNTH), "synth", "--from", str(rpath), "--out", str(wpath),
                              "--no-recipe", "--overwrite"], capture_output=True, text=True)
        if res.returncode != 0:
            sys.exit(f"[FAIL] {stem}: {res.stdout}{res.stderr}")
        files.append(f"sfx/{stem}.wav")
    return files


def main() -> int:
    only = set(sys.argv[1:])
    unknown = only - set(SOUNDS)
    if unknown:
        print(f"unknown sound(s): {', '.join(sorted(unknown))}; known: {', '.join(SOUNDS)}", file=sys.stderr)
        return 2
    SRC.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    for name, (recipe, mults) in SOUNDS.items():
        if only and name not in only:
            continue
        files = render(name, recipe, mults)
        print(f"[ OK ] {name}: {', '.join(files)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
