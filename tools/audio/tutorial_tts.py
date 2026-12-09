#!/usr/bin/env python3
# ---------------------------------------------------------------------------
# tutorial_tts.py
# Purpose : Voices Rex's tutorial lines with ElevenLabs (the announcer's voice and settings) and encodes them for the
#           game: assets_src/voice/tutorial/<id>.wav -> public/assets/audio/vo/tutorial/<id>.mp3.
# Usage   : python tools/audio/tutorial_tts.py --list            # missing lines and their size; no API calls
#           python tools/audio/tutorial_tts.py [--only id ...]   # generate missing lines (costs credits)
# Needs   : pip install elevenlabs, ffmpeg on PATH. ELEVENLABS_API_KEY in the environment or in .env at the root of
#           the main checkout (worktrees have no .env of their own). The key never leaves this tool.
# Notes   : Text and delivery tag come from assets_src/voice/tutorial/rex-lines.json. Existing WAVs are never
#           regenerated: delete a take to redo it. Ids ending .kbm/.pad/.ps/.touch are per-device wording
#           (src/core/yeet/tutorialVoice.ts). Ask BAMF69 before spending credits.
# Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
# ---------------------------------------------------------------------------
import argparse
import json
import os
import subprocess
import sys
import wave
from pathlib import Path

from announcer_tts import MODEL_ID, OUTPUT_FORMAT, PCM_RATE, SIMILARITY, STABILITY, VOICE_ID, load_env

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "assets_src" / "voice" / "tutorial"
OUT = ROOT / "public" / "assets" / "audio" / "vo" / "tutorial"


def main_checkout():
    common = subprocess.run(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"],
                            cwd=ROOT, capture_output=True, text=True, check=True).stdout.strip()
    return Path(common).parent


def encode(wav, mp3):
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav), "-ac", "1", "-b:a", "64k", str(mp3)],
                   check=True)


def main():
    ap = argparse.ArgumentParser(description="Generate Rex's tutorial lines with ElevenLabs.")
    ap.add_argument("--list", action="store_true", help="show missing lines; no API calls")
    ap.add_argument("--only", nargs="+", metavar="ID", help="just these line ids")
    args = ap.parse_args()

    lines = json.loads((SOURCE / "rex-lines.json").read_text(encoding="utf-8"))
    if args.only and set(args.only) - set(lines):
        sys.exit(f"[FAIL] unknown ids: {', '.join(sorted(set(args.only) - set(lines)))}")
    todo = {k: v for k, v in lines.items()
            if (not args.only or k in args.only) and not (SOURCE / f"{k}.wav").exists()}
    print(f"{len(todo)} missing, {sum(map(len, todo.values()))} characters")
    if args.list or not todo:
        for lid, text in todo.items():
            print(f"  {lid:28} {text}")
        return 0

    load_env(main_checkout() / ".env")
    if not os.environ.get("ELEVENLABS_API_KEY"):
        sys.exit("[FAIL] ELEVENLABS_API_KEY not set and no .env in the main checkout")
    from elevenlabs import ElevenLabs, VoiceSettings

    client = ElevenLabs()
    spent, failed = 0, []
    for lid, text in todo.items():
        try:
            with client.text_to_speech.with_raw_response.convert(
                    text=text, voice_id=VOICE_ID, model_id=MODEL_ID, output_format=OUTPUT_FORMAT,
                    voice_settings=VoiceSettings(stability=STABILITY, similarity_boost=SIMILARITY)) as response:
                pcm = b"".join(response.data)  # whole clip first: a failed request leaves no empty file behind
                cost = response.headers.get("character-cost")
        except Exception as exc:  # API errors are reported without stopping the batch
            failed.append(f"{lid}: {getattr(exc, 'body', None) or type(exc).__name__}")
            continue
        wav = SOURCE / f"{lid}.wav"
        with wave.open(str(wav), "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(PCM_RATE)
            w.writeframes(pcm)
        encode(wav, OUT / f"{lid}.mp3")
        spent += int(cost or 0)
        print(f"[ OK ] {lid}: {len(pcm) / 2 / PCM_RATE:.1f} s, {len(text)} chars, cost {cost or 'not reported'}")
    for f in failed:
        print(f"[FAIL] {f}")
    print(f"reported credits this run: {spent}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
