#!/usr/bin/env python3
# ---------------------------------------------------------------------------
# barks_import.py
# Purpose : Brings bark takes into the game: trims the silence, cuts jump grunts short, evens out the loudness and
#           writes MP3s. assets_src/voice/barks/<voice>/<line>.wav -> public/assets/audio/vo/barks/<voice>/<line>.mp3
#           A voice's "filter" and "takes_from" in data/operator_barks.json are applied first.
# Usage   : python tools/audio/barks_import.py tactical      # needs ffmpeg on PATH
# Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
# ---------------------------------------------------------------------------
import array
import json
import math
import subprocess
import sys
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data" / "operator_barks.json"
SRC = ROOT / "assets_src" / "voice" / "barks"
OUT = ROOT / "public" / "assets" / "audio" / "vo" / "barks"
SILENCE = 600            # sample level (of 32767) below which a take's start and end count as silent
TARGET_RMS_DB = -19.0    # every bark lands near this loudness
PEAK_DB = -1.5           # ...unless that would push its peak above this
MAX_SECONDS = {"jump": 0.45, "launched": 1.4, "tumble": 0.8}  # per bark kind; short, so they break up
FADE_S = 0.08


def prepare(samples, rate, kind):
    loud = [i for i, x in enumerate(samples) if abs(x) > SILENCE]
    if not loud:
        raise ValueError("take is silent")
    cut = samples[max(0, loud[0] - rate // 100): loud[-1] + rate // 20]
    if kind in MAX_SECONDS:
        cut = cut[: int(MAX_SECONDS[kind] * rate)]
    rms = math.sqrt(sum(x * x for x in cut) / len(cut)) / 32768
    peak = max(map(abs, cut)) / 32768
    gain = min(10 ** (TARGET_RMS_DB / 20) / rms, 10 ** (PEAK_DB / 20) / peak)
    fade = min(len(cut), int(FADE_S * rate))
    out = array.array("h", (int(x * gain) for x in cut))
    for i in range(fade):
        out[len(out) - fade + i] = int(out[len(out) - fade + i] * (1 - (i + 1) / fade))
    return out


def read_take(take, voice_filter):
    """The take's samples and rate, run through the voice's filter if it has one."""
    with wave.open(str(take)) as w:
        rate = w.getframerate()
        raw = w.readframes(w.getnframes())
    if voice_filter:
        ratio = voice_filter.get("pitch", 1.0)  # shifts the pitch, keeps the length
        chain = f"asetrate={rate}*{ratio},aresample={rate},atempo={1 / ratio:.5f},{voice_filter['chain']}"
        pcm = ["-f", "s16le", "-ar", str(rate), "-ac", "1"]
        raw = subprocess.run(["ffmpeg", "-loglevel", "error", *pcm, "-i", "-", "-af", chain, *pcm, "-"],
                             input=raw, capture_output=True, check=True).stdout
    return array.array("h", raw), rate


def main():
    if len(sys.argv) != 2:
        sys.exit("usage: barks_import.py <voice>")
    voice = sys.argv[1]
    voices = json.loads(DATA.read_text(encoding="utf-8"))["voices"]
    if voice not in voices:
        sys.exit(f"[FAIL] unknown voice {voice}: one of {', '.join(voices)}")
    source = SRC / voices[voice].get("takes_from", voice)
    takes = sorted(source.glob("*.wav"))
    if not takes:
        sys.exit(f"[FAIL] no takes in {source}")
    (OUT / voice).mkdir(parents=True, exist_ok=True)
    for take in takes:
        samples, rate = read_take(take, voices[voice].get("filter"))
        out = prepare(samples, rate, take.stem.rsplit("_", 1)[0])
        dest = OUT / voice / f"{take.stem}.mp3"
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "s16le", "-ar", str(rate), "-ac", "1",
                        "-i", "-", "-b:a", "64k", str(dest)], input=out.tobytes(), check=True)
        print(f"[ OK ] {dest.name}: {len(out) / rate:.2f} s")


if __name__ == "__main__":
    main()
