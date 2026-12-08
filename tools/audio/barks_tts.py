#!/usr/bin/env python3
# ---------------------------------------------------------------------------
# barks_tts.py
# Purpose : Voices the operator barks in data/operator_barks.json with ElevenLabs. One WAV per voice and line, in
#           assets_src/voice/barks/<voice>/<line>.wav.
# Usage   : python tools/audio/barks_tts.py --voice gruff --list           # lines; no API calls
#           python tools/audio/barks_tts.py --find "gruff soldier"         # search voices; free
#           python tools/audio/barks_tts.py --voice gruff                  # generate missing takes (costs credits)
#           ... --voice-id <id> --out <dir> --only ko_a jump_a             # audition a voice
# Needs   : pip install elevenlabs (ADR 0011). ELEVENLABS_API_KEY in the environment or in .env, as for
#           announcer_tts.py (--env names another .env, e.g. the main checkout's when run from a worktree).
# Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
# ---------------------------------------------------------------------------
import argparse
import json
import os
import sys
import wave
from pathlib import Path

from announcer_tts import ENV_FILE, OUTPUT_FORMAT, PCM_RATE, SIMILARITY, load_env

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data" / "operator_barks.json"
OUT = ROOT / "assets_src" / "voice" / "barks"
STABILITY = 0.3  # low = bigger, wilder efforts


def lines_for(data, voice):
    """The shared lines, with this voice's own lines added or replacing them."""
    return {**data["shared"], **data["voices"][voice]["lines"]}


def connect(env_file):
    load_env(env_file)
    if not os.environ.get("ELEVENLABS_API_KEY"):
        sys.exit(f"[FAIL] ELEVENLABS_API_KEY not set and not found in {env_file}")
    from elevenlabs import ElevenLabs
    return ElevenLabs()


def find(client, query):
    """Account voices and the shared library; listing costs no credits."""
    for v in client.voices.search(page_size=100).voices:
        labels = " ".join((v.labels or {}).values())
        print(f"[account] {v.voice_id}  {v.name}  | {labels}")
    for v in client.voices.get_shared(search=query, page_size=12).voices:
        print(f"[library] {v.voice_id}  {v.name}  | {v.gender} {v.age} {v.accent} | {v.preview_url}")


def generate(client, text, voice_id, model, dest):
    from elevenlabs import VoiceSettings
    audio = client.text_to_speech.convert(
        text=text, voice_id=voice_id, model_id=model, output_format=OUTPUT_FORMAT,
        voice_settings=VoiceSettings(stability=STABILITY, similarity_boost=SIMILARITY))
    pcm = b"".join(audio)  # whole clip first: a failed request leaves no empty file behind
    with wave.open(str(dest), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(PCM_RATE)
        w.writeframes(pcm)


def main():
    data = json.loads(DATA.read_text(encoding="utf-8"))
    ap = argparse.ArgumentParser(description="Generate operator barks with ElevenLabs.")
    ap.add_argument("--voice", choices=list(data["voices"]), help="which voice group")
    ap.add_argument("--voice-id", help="ElevenLabs voice id (default: the one in the data file)")
    ap.add_argument("--only", nargs="+", metavar="ID", help="just these line ids")
    ap.add_argument("--out", type=Path, help="output folder (default assets_src/voice/barks/<voice>)")
    ap.add_argument("--list", action="store_true", help="show the lines; no API calls")
    ap.add_argument("--force", action="store_true", help="regenerate takes that already exist")
    ap.add_argument("--find", metavar="QUERY", help="search voices and exit")
    ap.add_argument("--env", type=Path, default=ENV_FILE, help=".env holding the key")
    args = ap.parse_args()

    if args.find:
        find(connect(args.env), args.find)
        return 0
    if not args.voice:
        ap.error("--voice is required")
    source = data["voices"][args.voice].get("takes_from")
    if source:
        sys.exit(f"[FAIL] {args.voice} has no takes of its own: generate {source}, then run barks_import.py {args.voice}")
    lines = lines_for(data, args.voice)
    if args.only:
        unknown = set(args.only) - set(lines)
        if unknown:
            sys.exit(f"[FAIL] unknown line ids: {', '.join(sorted(unknown))}")
        lines = {k: v for k, v in lines.items() if k in args.only}
    if args.list:
        for lid, text in lines.items():
            print(f"  {lid:12} {text}")
        print(f"{len(lines)} lines, {sum(map(len, lines.values()))} characters")
        return 0

    voice_id = args.voice_id or data["voices"][args.voice]["voice_id"]
    if not voice_id:
        sys.exit(f"[FAIL] no voice id for {args.voice}: pass --voice-id or set it in {DATA.name}")
    out = args.out or OUT / args.voice
    out.mkdir(parents=True, exist_ok=True)
    client = connect(args.env)
    failed = []
    for lid, text in lines.items():
        dest = out / f"{lid}.wav"
        if dest.exists() and not args.force:
            print(f"[keep] {lid}")
            continue
        try:
            generate(client, text, voice_id, data["model"], dest)
            print(f"[ OK ] {lid}: {dest}")
        except Exception as exc:  # API errors (key, plan, rate) are reported, the rest still run
            failed.append(f"{lid}: {getattr(exc, 'body', None) or exc}")
    for f in failed:
        print(f"[FAIL] {f}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
