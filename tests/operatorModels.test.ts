// ---------------------------------------------------------------------------
// operatorModels.test.ts
// Purpose : The operator models stay free of "bridge" triangles joining a forearm or hand to the hips or legs (they
//           stretch into spikes when the arm lifts; tools/fix_skin_bridges.mjs removes them, prepare_operators.py
//           runs it).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-29
// ---------------------------------------------------------------------------
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("operator models", () => {
  it("have no arm-to-hip bridge triangles", () => {
    const files = readdirSync("public/assets/models/operators").filter((f) => f.endsWith(".glb")).map((f) => `public/assets/models/operators/${f}`);
    const r = spawnSync(process.execPath, ["tools/fix_skin_bridges.mjs", "--check", ...files], { encoding: "utf8" });
    expect(r.status, r.stdout + r.stderr).toBe(0);
  });
});
