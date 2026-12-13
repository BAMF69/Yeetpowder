#!/usr/bin/env python3
# ---------------------------------------------------------------------------
# announcer_tts.py
# Purpose : Voices the announcer lines with ElevenLabs text-to-speech instead of a microphone. Writes one WAV per
#           line into assets_src/voice/announcer/<id>.wav, the folder announcer.py imports from, so the existing
#           import (trim, PA punch, events, subtitles) stays the single path into the game.
# Usage   : python tools/audio/announcer_tts.py --list            # lines, delivery, which are generated
#           python tools/audio/announcer_tts.py                   # generate missing lines (costs credits)
#           python tools/audio/announcer_tts.py --only knockout --force
#           python tools/audio/announcer.py --pa --echo           # then import them into the game
# Needs   : pip install elevenlabs (ADR 0011). ELEVENLABS_API_KEY in the environment or in .env at the repo root
#           (gitignored; made by `npx -y @elevenlabs/cli@latest onboard init`). The key never leaves this tool.
# Notes   : Line text comes from data/dialogue.json (what the game actually speaks); delivery comes from the tags in
#           docs/audio/ANNOUNCER_SCRIPT.md, mapped to Eleven v4 audio tags below. Voice and settings are recorded
#           in docs/BRIEFS.md Prompt Library once locked. Existing files are kept unless --force.
# Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
# ---------------------------------------------------------------------------
#
# Pseudocode
#   load .env into os.environ (only keys not already set) -> read announcer lines from dialogue.json
#   for each line (filtered by --only, skipping existing unless --force):
#     text = delivery tag + line text -> ElevenLabs convert (wav_44100) -> write assets_src/voice/announcer/<id>.wav
import argparse
import json
import os
import sys
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DIALOGUE = ROOT / "data" / "dialogue.json"
OUT = ROOT / "assets_src" / "voice" / "announcer"
ENV_FILE = ROOT / ".env"

# Tunables (BRIEFS.md: lock the voice once, reuse for every line)
VOICE_ID = "mtrellq69YZsNwzUSyXh"   # Rex Thunder - Deep N Tough (voice library; BAMF69's pick 2026-11-30)
MODEL_ID = "eleven_v4"
PCM_RATE = 24000                    # pcm_24000 works on Starter; pcm_44100 and wav_* need Pro
OUTPUT_FORMAT = f"pcm_{PCM_RATE}"
STABILITY = 0.3                     # low = wilder, more "unhinged arena host"
SIMILARITY = 0.75

# ANNOUNCER_SCRIPT.md delivery tags -> v4 audio tags
DELIVERY_TAGS = {
    "HYPE": "[shouting] [excited]",
    "PUNCH": "[shouting]",
    "SMUG": "[sarcastic]",
    "DRAWL": "[drawn out]",
    "DEADPAN": "[deadpan]",
    "OVERYEATED": "[deadpan] Over... [shouting]",   # the script: DEADPAN then PUNCH
    "STATEMENT": "[confident] [quickly]",
    "PLAIN": "[excited]",                   # tags come mid-line from SPOKEN
    "DRY": "[deadpan] [flat]",              # dry, unimpressed, quiet   # flat, fast, a fact not a question (the "!" becomes ".")
    "BORED": "[bored] [flat]",
    "IRRITATED": "[irritated] [clipped]",
    "ANNOYED": "[annoyed] [exasperated]",
    "URGENT": "[urgent] [shouting]",
}
# Delivery per dialogue.json id (from the script's tables; ids not listed get HYPE)
DELIVERY = {
    "big_air": "HYPE", "hero_landing": "STATEMENT",  # BAMF69 2026-11-30: faster, a statement
    "bonked": "DRY",                                  # BAMF69 2026-11-30: a flat, dry "bonk."
    "bonked_a": "HYPE", "bonked_b": "IRRITATED", "bonked_c": "ANNOYED", "bonked_d": "URGENT",
    "headshot": "HYPE", "headshot_a": "BORED", "headshot_b": "DEADPAN",
    "bashed": "HYPE", "bashed_a": "PUNCH",
    "yeetreap": "HYPE", "finisher": "HYPE", "knockout": "HYPE", "gatling_copter": "HYPE",
    "overyeated": "HYPE",
    # section 1: title and menus
    "welcome": "HYPE", "title_alt": "HYPE", "menu_play_a": "HYPE", "menu_play_b": "HYPE",
    "loading_a": "SMUG", "loading_b": "SMUG",
    # section 3: match flow
    "fight_a": "HYPE", "fight_b": "HYPE", "respawn_ready_a": "PUNCH", "respawn_ready_b": "PUNCH",
    "one_minute": "HYPE", "ten_seconds": "HYPE", "last_life": "SMUG", "match_point": "HYPE", "time": "PUNCH",
    # section 4: results and yeet of the match
    "you_win_a": "HYPE", "you_win_b": "HYPE", "you_lose_a": "DEADPAN", "you_lose_b": "SMUG", "draw": "DEADPAN",
    "flawless": "HYPE", "yotm": "HYPE", "yotm_alt": "DRAWL", "yotm_outro_a": "SMUG", "yotm_outro_b": "SMUG",
    "loading_c": "SMUG", "loading_d": "DEADPAN", "loading_e": "DEADPAN", "loading_f": "SMUG", "loading_g": "SMUG",
    "loading_h": "DEADPAN",
    "respawn_ready_c": "HYPE", "respawn_ready_d": "PUNCH", "respawn_ready_e": "HYPE", "respawn_ready_f": "HYPE",
    "respawn_ready_g": "PUNCH", "respawn_ready_h": "SMUG",
    "got_ko_b": "PUNCH", "got_ko_c": "PUNCH", "got_ko_d": "HYPE", "got_ko_e": "SMUG",
    "got_ko_g": "HYPE", "got_ko_h": "SMUG",
    "rematch_a": "HYPE", "rematch_b": "HYPE", "new_map": "PUNCH",
    # section 4b: couch party, the shared screen (BAMF69 2026-12-04)
    "lead_1": "HYPE", "lead_2": "HYPE", "lead_3": "HYPE", "lead_4": "HYPE", "lead_5": "HYPE",
    "lead_6": "HYPE", "lead_7": "HYPE", "lead_8": "HYPE", "comeback_a": "HYPE", "comeback_b": "HYPE",
    "bot_lead_a": "SMUG", "bot_lead_b": "SMUG", "bot_lead_c": "SMUG", "bot_lead_d": "SMUG", "bot_lead_e": "HYPE",
    "last_life_1": "SMUG", "last_life_2": "SMUG", "last_life_3": "SMUG", "last_life_4": "SMUG", "last_life_5": "SMUG",
    "last_life_6": "SMUG", "last_life_7": "SMUG", "last_life_8": "SMUG", "player_joined_a": "HYPE", "player_joined_b": "HYPE",
    "player_left_a": "SMUG", "player_left_b": "SMUG",
    # jam batch (docs/audio/JAM_AUDIO_SCRIPT.md part 3, 2026-12-12): arena intros, mode intros, Yeet of the Match calls
    "map_coliseum_a": "HYPE", "map_coliseum_b": "HYPE", "map_island_a": "HYPE", "map_island_b": "SMUG", "map_industrial_a": "HYPE", "map_industrial_b": "HYPE", "map_junkyard_a": "SMUG", "map_junkyard_b": "HYPE", "mode_kills": "HYPE", "mode_lives": "HYPE", "mode_timed": "HYPE", "mode_ringout": "HYPE", "yotm_far_a": "HYPE", "yotm_far_b": "HYPE", "yotm_high_a": "HYPE", "yotm_blast_a": "HYPE", "yotm_blast_b": "SMUG", "yotm_shark_a": "SMUG", "yotm_bot_a": "SMUG", "yotm_any_a": "HYPE", "yotm_any_b": "SMUG", "yotm_any_c": "HYPE",
}
# What the voice is given instead of the subtitle text: spelling for pronunciation, or tags mid-line
SPOKEN = {
    "yeetreap": "YEET... REAP!",   # BAMF69 2026-11-30: "yeet-reap", not "yee-treep"
    "overyeated": "OVER-YEETED!",   # BAMF69 2026-11-30: no pause, loud, "yeet" not "yate"
    "title_alt": "Yeet-POWDER!",
    # two takes of one call (BAMF69 2026-12-08): in capitals the voice read the U as "you"
    "streak_7_a": "Unstoppable!", "streak_7_a_b": "Un-STOPPABLE!",
    "yotm_alt": "And now... [shouting] [excited] the YEET of the MATCH!",
    # BAMF69 2026-12-12: "Lives" was read with a short i, like the verb; respelled "Lye-vz" (plain "Lyvz" was still read as livs)
    "mode_lives": "Lye-vz on the line! Last one standing takes it all!",
}


def load_env(path):
    """Minimal .env reader: KEY=VALUE lines into os.environ, never overriding what is already set."""
    if not path.exists():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def lines():
    d = json.loads(DIALOGUE.read_text(encoding="utf-8"))
    return [(l["id"].split(".", 1)[1], l["text"]) for l in d["lines"] if l["id"].startswith("announcer.")]


def prompt(lid, text):
    style = DELIVERY.get(lid, "HYPE")
    text = SPOKEN.get(lid, text)
    if style == "OVERYEATED":
        return f"{DELIVERY_TAGS[style]} YEATED!"
    if style == "STATEMENT":
        text = text.rstrip("!") + "."
    return f"{DELIVERY_TAGS[style]} {text}"


def main():
    ap = argparse.ArgumentParser(description="Generate announcer lines with ElevenLabs TTS.")
    ap.add_argument("--list", action="store_true", help="show lines and which are generated; no API calls")
    ap.add_argument("--only", nargs="+", metavar="ID", help="generate just these line ids")
    ap.add_argument("--force", action="store_true", help="regenerate lines that already have a file")
    ap.add_argument("--voice", default=VOICE_ID, help=f"ElevenLabs voice id (default {VOICE_ID})")
    ap.add_argument("--out", type=Path, default=OUT, help="output folder (e.g. scratch/voices/<name> to audition)")
    args = ap.parse_args()
    out = args.out

    todo = lines()
    if args.only:
        unknown = set(args.only) - {lid for lid, _ in todo}
        if unknown:
            sys.exit(f"[FAIL] not announcer ids in dialogue.json: {', '.join(sorted(unknown))}")
        todo = [(lid, t) for lid, t in todo if lid in args.only]

    if args.list:
        for lid, text in todo:
            mark = "[x]" if (out / f"{lid}.wav").exists() else "[ ]"
            print(f"  {mark} {lid:14} {prompt(lid, text)}")
        return 0

    load_env(ENV_FILE)
    if not os.environ.get("ELEVENLABS_API_KEY"):
        sys.exit("[FAIL] ELEVENLABS_API_KEY not set and no .env at the repo root "
                 "(run: npx -y @elevenlabs/cli@latest onboard init)")
    try:
        from elevenlabs import ElevenLabs, VoiceSettings
    except ImportError:
        sys.exit("[FAIL] the ElevenLabs SDK is missing: pip install elevenlabs")

    client = ElevenLabs()
    out.mkdir(parents=True, exist_ok=True)
    made, failed = 0, []
    for lid, text in todo:
        dest = out / f"{lid}.wav"
        if dest.exists() and not args.force:
            print(f"[keep] {lid}: {dest.name} exists (--force to redo)")
            continue
        try:
            audio = client.text_to_speech.convert(
                text=prompt(lid, text), voice_id=args.voice, model_id=MODEL_ID, output_format=OUTPUT_FORMAT,
                voice_settings=VoiceSettings(stability=STABILITY, similarity_boost=SIMILARITY))
            pcm = b"".join(audio)  # whole clip first: a failed request leaves no empty file behind
        except Exception as exc:  # API errors (401 key, 402/403 plan, 429 rate) are reported, the rest still run
            failed.append(f"{lid}: {getattr(exc, 'body', None) or exc}")
            continue
        with wave.open(str(dest), "wb") as w:  # raw 16-bit mono PCM -> WAV (wav_* formats need the Pro tier)
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(PCM_RATE)
            w.writeframes(pcm)
        made += 1
        print(f"[ OK ] {lid}: {dest}")
    for f in failed:
        print(f"[FAIL] {f}")
    print(f"{made} generated. Next: python tools/audio/announcer.py --pa --echo")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
