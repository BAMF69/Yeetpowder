// ---------------------------------------------------------------------------
// animationGrid.test.ts
// Purpose : Keeps data/animation_grid.json honest: every weapon it names is a real WeaponId and every weapon has a
//           hold, every locomotion cell is filled and shares point somewhere real, every sound a clip uses is in the
//           sound table, and docs/ANIMATION_GRID.md + tools/mixamo/mixamo_download.js match the JSON (grid.py --check).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-29
// ---------------------------------------------------------------------------
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import grid from "../data/animation_grid.json";
import { TUNING } from "../src/core/yeet/tuning";

const weapons = Object.keys(TUNING.weapons);
const holds = grid.holds as Record<string, { weapons: string[] }>;
const cells = grid.locomotion.cells as Record<string, Record<string, string>>;

describe("animation grid", () => {
  it("names only real weapons, and gives every weapon exactly one hold", () => {
    const held = Object.values(holds).flatMap((h) => h.weapons);
    expect([...held].sort()).toEqual([...weapons].sort());
    for (const c of grid.clips) if (c.weapons !== "any") for (const w of c.weapons) expect(weapons).toContain(w);
  });

  it("fills every locomotion cell, and shares point at a hold with its own clip", () => {
    for (const hold of Object.keys(holds)) {
      for (const a of grid.locomotion.actions) for (const aim of grid.locomotion.aims) {
        const v = cells[hold]?.[`${a.id}.${aim.id}`];
        expect(v, `${hold} ${a.id}.${aim.id}`).toBeTruthy();
        if (v.startsWith("=")) expect(cells[v.slice(1)]?.[`${a.id}.${aim.id}`]?.startsWith("="), v).toBe(false);
      }
    }
  });

  it("has unique clip ids, clip shares that exist, and every clip sound in the sound table", () => {
    const ids = grid.clips.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    const events = new Set(grid.sfx.map((s) => s.event));
    for (const c of grid.clips) {
      for (const n of c.mixamo) if (n.startsWith("=")) expect(ids).toContain(n.slice(1));
      for (const s of c.sfx) expect(events.has(s), `${c.id}: ${s}`).toBe(true);
    }
  });

  it("matches its generated doc and download script", () => {
    const py = spawnSync(process.platform === "win32" ? "python" : "python3", ["tools/mixamo/grid.py", "--check"], { encoding: "utf8" });
    if (py.error) return; // no Python on this machine: dev.py itself needs it, so CI still runs this
    expect(py.status, py.stdout + py.stderr).toBe(0);
  });
});
