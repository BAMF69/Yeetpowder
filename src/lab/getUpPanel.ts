// ---------------------------------------------------------------------------
// getUpPanel.ts
// Purpose : Animation Lab: tuning the get-ups (data/operator_moves.json): where each starts and ends in its clip, how
//           fast it plays and how often a landed tumble picks it (weight 0 = never). Edits the live GET_UPS objects,
//           so the lab entry and its length follow at once; kept in this browser; "Copy" gives the whole file to
//           paste over data/operator_moves.json (then bake: node tools/bake_operator_moves.mjs).
// Usage   : const panel = new GetUpPanel(() => changed()); panel.show(index | -1)
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-29
// ---------------------------------------------------------------------------
import moves from "../../data/operator_moves.json";
import { GET_UPS, getUpSeconds, type GetUp } from "../core/yeet/operatorMoves";

const KEY = "yeetpowder.animation-lab.getups.v1";
type Field = "start" | "end" | "speed" | "weight";
const ROWS: { label: string; key: Field; min: number; max: number; step: number }[] = [
  { label: "Start", key: "start", min: 0, max: 12, step: 0.05 },
  { label: "End", key: "end", min: 0, max: 12, step: 0.05 },
  { label: "Speed", key: "speed", min: 0.25, max: 4, step: 0.05 },
  { label: "Weight", key: "weight", min: 0, max: 5, step: 1 },
];
const ORIGINAL: GetUp[] = GET_UPS.map((g) => ({ ...g }));
const live = GET_UPS as GetUp[];

export class GetUpPanel {
  private index = -1;
  private readonly inputs: { range: HTMLInputElement; num: HTMLInputElement }[] = [];

  constructor(private readonly changed: () => void) {
    this.restore();
    const host = document.getElementById("getUpSliders")!;
    for (const row of ROWS) {
      const wrap = document.createElement("div");
      wrap.className = "slider";
      const span = document.createElement("span");
      span.textContent = row.label;
      const range = document.createElement("input");
      range.type = "range";
      const num = document.createElement("input");
      num.type = "number";
      for (const el of [range, num]) { el.min = String(row.min); el.max = String(row.max); el.step = String(row.step); }
      range.setAttribute("aria-label", row.label);
      num.setAttribute("aria-label", `${row.label} value`);
      const apply = (v: number) => {
        const g = live[this.index];
        if (!g || !Number.isFinite(v)) return;
        g[row.key] = v;
        if (g.end < g.start + 0.1) { if (row.key === "end") g.start = Math.max(0, g.end - 0.1); else g.end = g.start + 0.1; }
        this.save();
        this.show(this.index);
        this.changed();
      };
      range.addEventListener("input", () => apply(Number(range.value)));
      num.addEventListener("change", () => apply(Number(num.value)));
      wrap.append(span, range, num);
      host.append(wrap);
      this.inputs.push({ range, num });
    }
    document.getElementById("getUpCopy")!.addEventListener("click", () => {
      const out = { ...moves, getUps: live.map((g) => ({ ...g })) };
      void navigator.clipboard.writeText(JSON.stringify(out, null, 2) + "\n").then(
        () => (document.getElementById("getUpNote")!.textContent = "Copied: paste it over data/operator_moves.json, then run node tools/bake_operator_moves.mjs."),
        () => (document.getElementById("getUpNote")!.textContent = "The browser refused the clipboard: try again after clicking the page."));
    });
    document.getElementById("getUpReset")!.addEventListener("click", () => {
      ORIGINAL.forEach((g, i) => Object.assign(live[i], g));
      try { localStorage.removeItem(KEY); } catch { /* fine */ }
      this.show(this.index);
      this.changed();
    });
  }

  /** Shows get-up i's sliders (-1 hides the panel). */
  show(i: number): void {
    this.index = i;
    const panel = document.getElementById("getUpPanel")!;
    panel.hidden = i < 0 || !live[i];
    const g = live[i];
    if (!g) return;
    const total = live.reduce((s, x) => s + (x.for === g.for ? Math.max(0, x.weight) : 0), 0);
    const chance = total > 0 ? Math.round((Math.max(0, g.weight) / total) * 100) : 0;
    const target = g.for === "hit" ? "aim for 1-1.5 s" : "aim for about 0.5 s";
    document.getElementById("getUpInfo")!.textContent =
      `${g.clip}, from ${g.from}. Keeps you down ${getUpSeconds(i).toFixed(2)} s (${target}); picked by ${chance}% of ${g.for === "hit" ? "knock-downs by others" : "your own tumbles"}.`;
    ROWS.forEach((row, n) => { this.inputs[n].range.value = this.inputs[n].num.value = String(g[row.key]); });
  }

  private save(): void {
    try { localStorage.setItem(KEY, JSON.stringify(live.map(({ id, start, end, speed, weight }) => ({ id, start, end, speed, weight })))); } catch { /* fine */ }
  }

  private restore(): void {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "[]") as Partial<GetUp>[];
      for (const s of saved) { const g = live.find((x) => x.id === s.id); if (g) Object.assign(g, s); }
    } catch { /* fine */ }
  }
}
