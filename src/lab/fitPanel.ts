// ---------------------------------------------------------------------------
// fitPanel.ts
// Purpose : Animation Lab: the "Weapon in hand" sliders (position and rotation of the gun in an imported clip's
//           right hand, weaponFit.ts), with reset, export and import.
// Usage   : const panel = new FitPanel(fits, (fit) => actor.fit = fit); panel.show(weapon)
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5) for the Animation Lab, 2026-11-27
// ---------------------------------------------------------------------------
import { TUNING, type WeaponId } from "../core/yeet/tuning";
import type { WeaponFit, WeaponFits } from "./weaponFit";

const ROWS = [
  { label: "Pos X", key: "position", i: 0, min: -0.3, max: 0.3, step: 0.005, unit: "m" },
  { label: "Pos Y", key: "position", i: 1, min: -0.3, max: 0.3, step: 0.005, unit: "m" },
  { label: "Pos Z", key: "position", i: 2, min: -0.3, max: 0.3, step: 0.005, unit: "m" },
  { label: "Rot X", key: "rotation", i: 0, min: -180, max: 180, step: 1, unit: "°" },
  { label: "Rot Y", key: "rotation", i: 1, min: -180, max: 180, step: 1, unit: "°" },
  { label: "Rot Z", key: "rotation", i: 2, min: -180, max: 180, step: 1, unit: "°" },
] as const;

export class FitPanel {
  private weapon: WeaponId | null = null;
  private fit: WeaponFit;
  private readonly inputs: { range: HTMLInputElement; num: HTMLInputElement }[] = [];

  constructor(private readonly fits: WeaponFits, private readonly changed: (fit: WeaponFit) => void) {
    this.fit = fits.get("pistol");
    const host = document.getElementById("fitSliders")!;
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
      range.setAttribute("aria-label", `${row.label} (${row.unit})`);
      num.setAttribute("aria-label", `${row.label} value (${row.unit})`);
      const apply = (v: number) => {
        if (!Number.isFinite(v) || !this.weapon) return;
        this.fit[row.key][row.i] = v;
        range.value = num.value = String(v);
        this.fits.set(this.weapon, this.fit);
        this.changed(this.fits.get(this.weapon));
      };
      range.addEventListener("input", () => apply(Number(range.value)));
      num.addEventListener("change", () => apply(Number(num.value)));
      wrap.append(span, range, num);
      host.append(wrap);
      this.inputs.push({ range, num });
    }
    document.getElementById("fitReset")!.addEventListener("click", () => {
      if (!this.weapon) return;
      this.fits.reset(this.weapon);
      this.show(this.weapon);
      this.changed(this.fit);
    });
    document.getElementById("fitExport")!.addEventListener("click", () => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([this.fits.exportJson()], { type: "application/json" }));
      a.download = "yeetpowder-animation-lab-weapon-fits.json";
      a.click();
      URL.revokeObjectURL(a.href);
    });
    const file = document.getElementById("fitFile") as HTMLInputElement;
    document.getElementById("fitImport")!.addEventListener("click", () => file.click());
    file.addEventListener("change", async () => {
      const f = file.files?.[0];
      file.value = "";
      if (!f) return;
      try {
        const n = this.fits.importJson(await f.text());
        document.getElementById("fitWeapon")!.textContent = `Imported ${n} fits.`;
        if (this.weapon) { this.show(this.weapon); this.changed(this.fit); }
      } catch (err) {
        document.getElementById("fitWeapon")!.textContent = `Import failed: ${String(err)}`;
      }
    });
  }

  /** Shows the fit for weapon (null: no gun held, sliders hidden). */
  show(weapon: WeaponId | null): void {
    this.weapon = weapon;
    document.getElementById("fitSliders")!.hidden = !weapon;
    document.getElementById("fitWeapon")!.textContent = weapon
      ? `${TUNING.weapons[weapon].name}: in the hand's T-pose frame (+X up the arm, +Y up, +Z forward). Saved in this browser.`
      : "No weapon held.";
    if (!weapon) return;
    this.fit = this.fits.get(weapon);
    ROWS.forEach((row, n) => {
      const v = String(this.fit[row.key][row.i]);
      this.inputs[n].range.value = this.inputs[n].num.value = v;
    });
  }

  current(): WeaponFit { return this.fit; }
}
