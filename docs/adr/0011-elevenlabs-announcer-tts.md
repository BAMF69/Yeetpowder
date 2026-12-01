# ADR 0011: ElevenLabs text-to-speech for announcer lines

- **Status:** Accepted (BAMF69, 2026-11-30: asked to add ElevenLabs for the announcer script). Not yet run.

## Context
`docs/audio/ANNOUNCER_SCRIPT.md` lists the announcer lines; `tools/audio/announcer.py` imports recordings from
`assets_src/voice/announcer/<id>.wav` into the game. Nobody has recorded them yet.

## Decision
- `tools/audio/announcer_tts.py` generates those WAVs with ElevenLabs (`eleven_v4`, pre-made voice George until a
  voice is locked in `docs/BRIEFS.md`). The script's delivery tags map to v4 audio tags. `announcer.py` stays the
  only route into the game, so generated and recorded lines are handled the same way.
- Dependency: the `elevenlabs` Python SDK (2.80.0), **dev tool only**. It never ships to players, and the key
  (`ELEVENLABS_API_KEY`, in the gitignored `.env` at the repo root) never reaches `src/` or `public/`.

## Consequences
- Generating costs ElevenLabs credits; files are kept unless `--force`.
- Generated lines need an ASSET_LOG entry (origin: ElevenLabs TTS, per its terms) when they are imported.
