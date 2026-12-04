#!/usr/bin/env python3
# ---------------------------------------------------------------------------
# cheat_report.py
# Purpose : Reads the duel server's anti-cheat evidence (cheat-watch.jsonl, src/net/cheatWatch.ts) and lists the
#           players worth a human look: hard flags first (modified-client signs), then statistical outliers measured
#           against everyone else and against the bots (an honest, never-cheating baseline).
# Usage   : python tools/cheat_report.py [cheat-watch.jsonl ...] [--min-seconds 120] [--z 3] [--json]
#           python tools/cheat_report.py -h
# Notes   : Evidence for review, never a verdict: a strong player is an outlier too. Act on players flagged across
#           several matches, and watch a replay before any ban. Ids are salted address hashes (YEET_LOG_SALT keeps
#           them stable across server restarts). A player is an address hash plus a name: housemates stay apart, but
#           a renamed cheater shows up as a new row under the same hash (look for repeated hashes). Standard library only.
# Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
# ---------------------------------------------------------------------------
import argparse
import json
import statistics
import sys
from collections import defaultdict
from pathlib import Path

# Hard flags: the real client never produces these, so one is worth a look on its own.
HARD = {"look-over-cap", "input-rate"}
# Per-player totals compared against the population (higher is more suspicious).
METRICS = ("accuracy", "headRatio", "snapRatio", "hiddenShare")


def load(paths):
    rows = []
    for p in paths:
        path = Path(p)
        if not path.exists():
            print(f"[warn] no file {path}", file=sys.stderr)
            continue
        for n, line in enumerate(path.read_text(encoding="utf8").splitlines(), 1):
            if not line.strip():
                continue
            try:
                rows.append(json.loads(line))
            except json.JSONDecodeError:
                print(f"[warn] {path}:{n} is not JSON, skipped", file=sys.stderr)
    return rows


def totals(rows):
    """Sums match and leave rows per player key (id, or name for rows without one) and per bot skill."""
    acc = defaultdict(lambda: {"seconds": 0.0, "shots": 0, "hits": 0, "heads": 0.0, "snapHits": 0,
                               "hidden": 0.0, "hiddenSamples": 0, "kos": 0, "matches": 0, "names": set(),
                               "flags": defaultdict(int), "who": "player"})
    for r in rows:
        # address hash AND name: players behind one router share the hash, so the hash alone would merge them
        key = ("bot:" + r.get("name", "")) if r.get("who") == "bot" else f"{r.get('id') or 'no-id'}/{r.get('name', '?')}"
        a = acc[key]
        a["who"] = r.get("who", "player")
        a["names"].add(r.get("name", ""))
        for f in r.get("flags", []):
            a["flags"][f] += 1
        if r.get("kind") == "window":
            continue  # windows repeat what the match row totals; they only add flags
        hits = sum(r.get("hits", {}).values())
        a["matches"] += 1
        a["seconds"] += r.get("seconds", 0)
        a["shots"] += sum(r.get("shots", {}).values())
        a["hits"] += hits
        a["heads"] += (r.get("headRatio") or 0) * hits
        a["snapHits"] += r.get("snapHits", 0)
        a["hidden"] += (r.get("hiddenShare") or 0) * r.get("hiddenSamples", 0)
        a["hiddenSamples"] += r.get("hiddenSamples", 0)
        a["kos"] += r.get("kos", 0)
    out = {}
    for key, a in acc.items():
        out[key] = dict(a, names=sorted(a["names"]), flags=dict(a["flags"]),
                        accuracy=a["hits"] / a["shots"] if a["shots"] else None,
                        headRatio=a["heads"] / a["hits"] if a["hits"] else None,
                        snapRatio=a["snapHits"] / a["hits"] if a["hits"] else None,
                        hiddenShare=a["hidden"] / a["hiddenSamples"] if a["hiddenSamples"] else None)
    return out


def zscores(players, min_seconds):
    """Each metric's z-score per player, against all players and bots with enough play time."""
    pool = [p for p in players.values() if p["seconds"] >= min_seconds]
    z = defaultdict(dict)
    for m in METRICS:
        vals = [p[m] for p in pool if p[m] is not None]
        if len(vals) < 5:
            continue  # too few to say what normal is
        mean, sd = statistics.fmean(vals), statistics.pstdev(vals) or 1e-9
        for key, p in players.items():
            if p[m] is not None and p["seconds"] >= min_seconds:
                z[key][m] = (p[m] - mean) / sd
    return z


def bot_ceiling(players):
    """The best each metric reached by any bot: a human well above every bot deserves a look."""
    bots = [p for p in players.values() if p["who"] == "bot"]
    return {m: max((b[m] for b in bots if b[m] is not None), default=None) for m in METRICS}


def main():
    ap = argparse.ArgumentParser(description="Rank players in the anti-cheat log for human review (never a verdict).")
    ap.add_argument("logs", nargs="*", default=["cheat-watch.jsonl"], help="cheat-watch JSONL files (rotated .1 too)")
    ap.add_argument("--min-seconds", type=float, default=120, help="play time before statistics count (default 120)")
    ap.add_argument("--z", type=float, default=3.0, help="z-score that counts as an outlier (default 3)")
    ap.add_argument("--json", action="store_true", help="print the review list as JSON")
    args = ap.parse_args()

    players = totals(load(args.logs))
    if not players:
        print("nothing to review: no rows (is the server writing cheat-watch.jsonl?)")
        return 0
    z = zscores(players, args.min_seconds)
    ceiling = bot_ceiling(players)
    review = []
    for key, p in players.items():
        if p["who"] == "bot":
            continue
        reasons = [f"{f} x{n}" for f, n in p["flags"].items() if f in HARD]
        reasons += [f"{f} x{n}" for f, n in p["flags"].items() if f not in HARD]
        reasons += [f"{m} z={v:.1f}" for m, v in z.get(key, {}).items() if v >= args.z]
        reasons += [f"{m} {p[m]:.2f} above every bot ({ceiling[m]:.2f})" for m in METRICS
                    if p["seconds"] >= args.min_seconds and p[m] is not None and ceiling[m] is not None
                    and p[m] > ceiling[m] * 1.25]
        if reasons:
            hard = any(f in HARD for f in p["flags"])
            review.append({"id": key, "names": p["names"], "matches": p["matches"], "minutes": round(p["seconds"] / 60, 1),
                           "hard": hard, "reasons": reasons})
    review.sort(key=lambda r: (not r["hard"], -len(r["reasons"])))
    if args.json:
        print(json.dumps(review, indent=2))
        return 0
    humans = sum(1 for p in players.values() if p["who"] != "bot")
    print(f"{humans} players and {len(players) - humans} bots in the log; {len(review)} worth a look.")
    for r in review:
        tag = "HARD " if r["hard"] else "stat "
        print(f"{tag}{r['id']}  {', '.join(r['names'])}  ({r['matches']} matches, {r['minutes']} min)")
        for why in r["reasons"]:
            print(f"      - {why}")
    if review:
        print("Evidence for review only: watch the player before acting, and prefer patterns across several matches.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

# ---------------------------------------------------------------------------
# end of cheat_report.py
# ---------------------------------------------------------------------------
