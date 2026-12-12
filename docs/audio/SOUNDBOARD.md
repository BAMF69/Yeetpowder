# The soundboard: one place for every sound

BAMF69 auditions and decides on **every** game sound and audition take in one page, because several agents work on
sound at once. Agents: **read the decisions before changing any audio**, and **register your takes** so they show up.

- **Open it:** `python tools/audio/soundboard.py`, then http://127.0.0.1:5197/ (builds from git, then serves).
- **Where it lives:** `Yeetpowder/soundboard/` next to the main checkout (shared by every worktree): `sounds.json`
  (what is on the board), `decisions.json` (BAMF69's choices), `files/` (the audio, extracted from git).
- **Statuses:** `in game`, `approved for replacement`, `rejected`, `auditioning`. A note box per sound says what else
  it could be used for.

## For agents

1. **Before touching audio:** `python tools/audio/soundboard.py --decisions` prints BAMF69's statuses and notes. An
   `approved for replacement` take goes into the game for its slot; a `rejected` one is never wired; a note naming
   another use is a request.
2. **When you make audition takes:** push them on your branch, then add one entry to
   `tools/audio/soundboard_sources.json` (`ref`, `path`, `kind: "candidate"`, `label`) and rebuild the board. Name files
   with the slot id from `SOUND_SHOPPING_LIST.md` / `JAM_AUDIO_SCRIPT.md` (`S01_...`, `G04_...`) so they land next to the
   sound they would replace.
3. **When a take ships:** it shows as `in game` on the next rebuild, from `data/audio_events.json` on main.
