#!/usr/bin/env python3
# ---------------------------------------------------------------------------
# sfx_gen.py
# Purpose : Generates sound effects and ambience loops with ElevenLabs text-to-sound-effects from a briefs file
#           (assets_src/audio/sfx/elevenlabs-jam/prompts.json, assets_src/audio/ambience/prompts.json). Writes every
#           take to an audition folder next to the briefs (takes/<slot>-<n>.mp3); nothing goes into public/ until
#           BAMF69 picks by ear.
# Usage   : python tools/audio/sfx_gen.py <prompts.json> --cost          # seconds and credits, no API calls
#           python tools/audio/sfx_gen.py <prompts.json>                 # generate missing takes (costs credits)
#           python tools/audio/sfx_gen.py <prompts.json> --only S01-krak --force
# Needs   : ELEVENLABS_API_KEY in the environment or .env at the repo root (gitignored). The key never leaves this tool.
# Notes   : 40 credits per second when duration_seconds is set (ElevenLabs docs, checked 2026-12-12). Model
#           eleven_text_to_sound_v3; mp3_44100_128 (the best MP3 the Starter plan allows). Existing takes are kept.
# Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
# ---------------------------------------------------------------------------
import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
URL = "https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128"
MODEL_ID = "eleven_text_to_sound_v3"
CREDITS_PER_SECOND = 40
PROMPT_INFLUENCE = 0.5   # follow the brief more closely than the 0.3 default (the briefs are specific)


def load_env():
    env = ROOT / ".env"
    if env.exists():
        for line in env.read_text(encoding="utf-8").splitlines():
            k, _, v = line.partition("=")
            if k.strip() and not k.startswith("#") and k.strip() not in os.environ:
                os.environ[k.strip()] = v.strip().strip('"')


def generate(key, brief):
    body = json.dumps({"text": brief["prompt"], "duration_seconds": max(0.5, brief["seconds"]), "loop": bool(brief["loop"]),
                       "prompt_influence": PROMPT_INFLUENCE, "model_id": MODEL_ID}).encode()
    req = urllib.request.Request(URL, data=body, headers={"xi-api-key": key, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=180) as r:
        return r.read()


def main():
    ap = argparse.ArgumentParser(description="Generate ElevenLabs sound effects from a briefs file.")
    ap.add_argument("prompts", type=Path)
    ap.add_argument("--only", nargs="+", metavar="SLOT")
    ap.add_argument("--force", action="store_true", help="regenerate takes that already exist")
    ap.add_argument("--cost", action="store_true", help="print the seconds and credits it would spend; no API calls")
    a = ap.parse_args()
    briefs = {k: v for k, v in json.loads(a.prompts.read_text(encoding="utf-8")).items() if not k.startswith("_")}
    out = a.prompts.parent / "takes"
    jobs = []
    for slot, b in briefs.items():
        if a.only and slot not in a.only:
            continue
        for n in range(1, b["takes"] + 1):
            path = out / f"{slot}-{n}.mp3"
            if a.force or not path.exists():
                jobs.append((slot, n, b, path))
    seconds = sum(max(0.5, b["seconds"]) for _, _, b, _ in jobs)
    print(f"[info] {len(jobs)} take(s), {seconds:.1f} s, about {seconds * CREDITS_PER_SECOND:.0f} credits")
    if a.cost or not jobs:
        return 0
    load_env()
    key = os.environ.get("ELEVENLABS_API_KEY")
    if not key:
        print("[error] ELEVENLABS_API_KEY not set", file=sys.stderr)
        return 2
    out.mkdir(parents=True, exist_ok=True)
    failed = 0
    for slot, n, b, path in jobs:
        for attempt in range(3):
            try:
                path.write_bytes(generate(key, b))
                print(f"[ OK ] {path.name}")
                break
            except urllib.error.HTTPError as e:
                msg = e.read().decode(errors="replace")[:200]
                if e.code in (429, 500, 502, 503) and attempt < 2:
                    time.sleep(5 * (attempt + 1))
                    continue
                print(f"[FAIL] {path.name}: HTTP {e.code} {msg}")
                failed += 1
                if e.code in (401, 402):   # bad key or out of credits: stop spending
                    return 1
                break
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
