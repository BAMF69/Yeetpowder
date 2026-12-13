#!/usr/bin/env python3
# ---------------------------------------------------------------------------
# soundboard.py
# Purpose : One soundboard for every sound in the game and every audition take on any branch (BAMF69 2026-12-12:
#           "multiple agents working on sound and I cannot keep track"). Each sound shows its status (in game,
#           approved for replacement, rejected, auditioning) and a note box. BAMF69's choices save to
#           <board>/decisions.json, the one file every sound agent reads before touching audio.
# Usage   : python tools/audio/soundboard.py              # build the board, then serve it at http://127.0.0.1:5197
#           python tools/audio/soundboard.py --no-serve   # build only
#           python tools/audio/soundboard.py --decisions  # print the saved decisions (for agents), no build
# Notes   : Sources are git refs listed in tools/audio/soundboard_sources.json, read with git cat-file and git lfs
#           smudge, so no branch is checked out and the board is the same from any worktree. The board lives outside
#           every checkout: <folder of the main checkout>/soundboard/ (Yeetpowder/soundboard) (files/, sounds.json, index.html, decisions.json). Rebuilding keeps
#           decisions.json. Default status: a shipped file an event plays = in game; a shipped file nothing plays =
#           rejected (replaced); a source's "approved" files = approved for replacement; any other take = auditioning.
# Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
# ---------------------------------------------------------------------------
import argparse
import http.server
import json
import os
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from soundboard_events import CATEGORIES, CO_EVENTS, SCENARIOS, info  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]


def _main_checkout_parent():
    """The folder holding the main checkout (git's common dir is <main checkout>/.git), so every worktree and agent
    shares one board and one decisions.json."""
    common = subprocess.run(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], cwd=ROOT,
                            capture_output=True, text=True).stdout.strip()
    return Path(common).parent.parent if common else ROOT.parent


BOARD = _main_checkout_parent() / "soundboard"
SOURCES = Path(__file__).with_name("soundboard_sources.json")
TEMPLATE = Path(__file__).with_name("soundboard.html")
PORT = 5197
AUDIO = (".wav", ".mp3", ".ogg")
STATUSES = ["in game", "would like replacement", "approved for replacement", "rejected", "auditioning"]

# Shopping-list slot (docs/audio/SOUND_SHOPPING_LIST.md, JAM_AUDIO_SCRIPT.md) -> the game event it would replace or add
SLOT_EVENT = {
    "S01": "krak", "S02": "brrt", "S03": "thud", "S04": "casing", "S05": "pin_pull", "S06": "spin_up", "S07": "spin_down",
    "S08": "shield_block", "S09": "step_metal", "S11": "fizz", "S12": "low_health", "G01": "pump", "G02": "standup",
    "G03": "jump", "G06": "wind_fall", "X01": "kaboom", "X02": "kaboom", "X03": "grenade_blast", "X04": "ko",
}
# Within a slot, a word in the file name picks the event (S10 crowd, S13 weapon switch, G04 landings, G05 steps, G07 water)
WORD_EVENT = {
    "cheer": "crowd_cheer", "ooh": "crowd_ooh", "aww": "crowd_aww", "holster": "holster", "stow": "holster", "draw": "draw",
    "land_heavy": "land_heavy", "sand": "step_sand", "scrap": "step_scrap", "splash": "splash", "shark": "shark_bite",
    "swim": "swim",
}


def git(*args, binary=False):
    r = subprocess.run(["git", *args], cwd=ROOT, capture_output=True)
    if r.returncode:
        raise RuntimeError(f"git {' '.join(args)}: {r.stderr.decode(errors='replace').strip()}")
    return r.stdout if binary else r.stdout.decode()


def extract(ref, path, dest):
    """Write the real bytes of ref:path (LFS pointers resolved) to dest, unless the same blob is already there."""
    blob = git("rev-parse", f"{ref}:{path}").strip()
    mark = dest.with_name(dest.name + ".blob")
    if dest.exists() and mark.exists() and mark.read_text() == blob:
        return
    data = git("cat-file", "blob", blob, binary=True)
    if data.startswith(b"version https://git-lfs"):
        data = subprocess.run(["git", "lfs", "smudge"], cwd=ROOT, input=data, capture_output=True, check=True).stdout
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(data)
    mark.write_text(blob)


def game_events(ref):
    """file (relative to public/assets/audio) -> event ids that play it, from data/audio_events.json at ref."""
    d = json.loads(git("show", f"{ref}:data/audio_events.json"))
    ev = d.get("events", d)
    items = ev.items() if isinstance(ev, dict) else [(e["id"], e) for e in ev]
    out = {}
    for eid, e in items:
        for f in e.get("files") or []:
            out.setdefault(f, []).append(eid)
    return out


def game_layers(ref):
    """event -> events that play under it, from data/audio_layers.json plus CO_EVENTS."""
    try:
        layers = json.loads(git("show", f"{ref}:data/audio_layers.json")).get("layers", {})
    except RuntimeError:
        layers = {}
    out = {k: list(v) for k, v in layers.items()}
    for k, v in CO_EVENTS.items():
        out.setdefault(k, []).extend(v)
    return out


def describe(event, layers, files_of):
    """category, usage text and what plays at the same moment, for one event."""
    cat, usage = info(event)
    with_ = []
    for other in layers.get(event, []):
        names = ", ".join(Path(f).name for f in files_of.get(other, []))
        with_.append(f"{other} ({names})" if names else other)
    parents = [base for base, subs in layers.items() if event in subs]
    if parents:
        usage = (usage + " " if usage else "") + "Plays together with: " + ", ".join(parents) + "."
    return cat, usage, with_


def game_group(rel, events):
    if rel.startswith("music/"):
        return "Music", "music"
    if rel.startswith("vo/barks/"):
        return f"Operator barks: {rel.split('/')[2]}", rel.split("/")[2]
    if rel.startswith("vo/tutorial/"):
        return "Tutorial narration", "tutorial"
    if rel.startswith("vo/"):
        return "Announcer", "announcer"
    ev = events.get(rel)
    return ("Sound effects", ev[0]) if ev else ("Not played by any event (old or replaced files)", Path(rel).stem)


def candidate_group(name):
    stem = Path(name).stem.lower()
    if stem.startswith("amb_"):
        return "New sounds (no event in the game yet)", re.sub(r"-\d+$", "", stem)
    if re.match(r"(map|mode|yotm)_", stem):
        return "Announcer", "new lines"
    m = re.match(r"([sgx]\d\d)", stem)
    event = SLOT_EVENT.get(m.group(1).upper()) if m else None
    for word, ev in WORD_EVENT.items():
        if word in stem:
            event = ev
            break
    if m and m.group(1).upper() == "G04":
        event = "land_heavy" if "heavy" in stem or "hard" in stem else "land"
    return "Sound effects", event or stem


def build():
    cfg = json.loads(SOURCES.read_text(encoding="utf-8"))
    git("fetch", "-q", "origin")
    sounds = []
    events, layers, files_of = {}, {}, {}
    for src in cfg["sources"]:
        ref, base = src["ref"], src["path"].rstrip("/")
        try:
            git("rev-parse", "--verify", "-q", ref)
        except RuntimeError:
            print(f"[warn] {ref} not found: skipped ({src['label']})")
            continue
        subprocess.run(["git", "lfs", "fetch", "origin", ref], cwd=ROOT, capture_output=True)
        if src["kind"] == "game":
            events = game_events(ref)
            layers = game_layers(ref)
            ev_doc = json.loads(git("show", f"{ref}:data/audio_events.json"))
            game_local = f"files/{re.sub(r'[^a-z0-9]+', '-', f'{ref}-{base}'.lower()).strip('-')}/"
            files_of = {}
            for f_, evs in events.items():
                for e_ in evs:
                    files_of.setdefault(e_, []).append(f_)
        files = [f for f in git("ls-tree", "-r", "--name-only", ref, "--", base).splitlines() if f.lower().endswith(AUDIO)]
        if src.get("only"):
            files = [f for f in files if any(Path(f).name.startswith(p) for p in src["only"])]
        slug = re.sub(r"[^a-z0-9]+", "-", f"{ref}-{base}".lower()).strip("-")
        for f in files:
            rel = f[len(base) + 1:]
            local = Path("files") / slug / rel
            extract(ref, f, BOARD / local)
            if src["kind"] == "game":
                group, slot = game_group(rel, events)
                status = "rejected" if group.startswith("Not played") else "in game"
                note = "no event plays this file (old or replaced)" if status == "rejected" else ""
            else:
                group, slot = candidate_group(Path(rel).name)
                status = "approved for replacement" if Path(rel).name in src.get("approved", []) else "auditioning"
                note = ""
            sounds.append({"id": f"{ref}:{f}", "file": local.as_posix(), "name": rel, "source": src["label"], "kind": src["kind"],
                           "group": group, "slot": slot, "status": status, "auto_note": note,
                           "events": events.get(rel, []) if src["kind"] == "game" else []})
            s_ = sounds[-1]
            if group.startswith("Not played"):
                s_["category"], s_["usage"], s_["plays_with"] = "Unused files", "No event plays this file (an old or replaced version).", []
            elif group.startswith("Operator barks"):
                s_["category"], s_["usage"], s_["plays_with"] = "Operator barks", f"{slot}: voice line ({Path(rel).stem.replace('_', ' ')}).", []
            elif group in ("Music", "Tutorial narration"):
                s_["category"], s_["usage"], s_["plays_with"] = group, "", []
            elif group == "Announcer" and src["kind"] != "game":
                s_["category"], s_["usage"], s_["plays_with"] = "Announcer", "New announcer line (not in the game yet).", []
            else:
                ev_ = (s_["events"] or [slot])[0]
                s_["category"], s_["usage"], s_["plays_with"] = describe(ev_, layers, files_of)
                if src["kind"] != "game":
                    s_["usage"] = ("Candidate for " + ev_ + ". " + s_["usage"]).strip()
        print(f"[ OK ] {len(files):4d} from {src['label']}")
    known = {e for evs in events.values() for e in evs}
    for snd in sounds:   # a take for an event the game does not have yet goes with the other new sounds
        if snd["kind"] == "candidate" and snd["group"] == "Sound effects" and snd["slot"] not in known:
            snd["group"] = "New sounds (no event in the game yet)"
    mix = {}
    if events:
        evs = ev_doc.get("events", {})
        mix = {"layers": layers, "scenarios": {k: {"label": v[0], "steps": v[1]} for k, v in SCENARIOS.items()},
               "buses": {k: b.get("volume_db", 0) for k, b in ev_doc.get("buses", {}).items()},
               "events": {k: {"files": [game_local + f for f in e.get("files", [])], "bus": e.get("bus", "sfx"),
                              "pitch": e.get("pitch_semitones", [0, 0]), "db": e.get("volume_db", [0, 0]),
                              "cooldown_ms": e.get("cooldown_ms", 0), "max_voices": e.get("max_voices", 8)}
                          for k, e in evs.items() if not k.startswith("vo_")}}
    (BOARD / "sounds.json").write_text(json.dumps({"statuses": STATUSES, "categories": CATEGORIES + ["Unused files"], "mix": mix, "sounds": sounds}, indent=1), encoding="utf-8")
    (BOARD / "index.html").write_text(TEMPLATE.read_text(encoding="utf-8"), encoding="utf-8")
    dec = BOARD / "decisions.json"
    if not dec.exists():
        dec.write_text(json.dumps({"_about": "BAMF69's soundboard decisions: status and note per sound id. Written by the board; agents read it.", "sounds": {}}, indent=1), encoding="utf-8")
    print(f"[ OK ] {len(sounds)} sounds -> {BOARD}")


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(BOARD), **k)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_POST(self):
        if self.path != "/decisions":
            self.send_error(404)
            return
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        data = json.loads(body)
        tmp = BOARD / "decisions.json.tmp"
        tmp.write_text(json.dumps(data, indent=1, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, BOARD / "decisions.json")
        self.send_response(204)
        self.end_headers()

    def log_message(self, *a):
        pass


def main():
    ap = argparse.ArgumentParser(description="Build and serve the one soundboard.")
    ap.add_argument("--no-serve", action="store_true")
    ap.add_argument("--decisions", action="store_true", help="print decisions.json and exit")
    ap.add_argument("--port", type=int, default=int(os.environ.get("PORT", PORT)))
    a = ap.parse_args()
    if a.decisions:
        print((BOARD / "decisions.json").read_text(encoding="utf-8") if (BOARD / "decisions.json").exists() else "{}")
        return 0
    build()
    if a.no_serve:
        return 0
    print(f"[info] soundboard at http://127.0.0.1:{a.port}/  (Ctrl+C stops it)")
    http.server.ThreadingHTTPServer(("127.0.0.1", a.port), Handler).serve_forever()


if __name__ == "__main__":
    sys.exit(main())
