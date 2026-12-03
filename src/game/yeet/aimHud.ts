import type { WeaponId } from "../../core/yeet/tuning";
import { DEFAULT_TRANSFORM, REAPER_LENS, defaultReticle, type Reticle, type ReticleLayer, type ScopeKind, type SightTransform, type WeaponSights } from "./reticleSettings";
import { reaperAnchorShift } from "./scopedAim";

/** Shared by the game HUD and the developer preview. Marks and optical frames have separate transforms. */
export const AIM_HUD_CSS = `
.yh-scope, .yh-dscope {
  position: absolute; inset: 0; display: none; pointer-events: none; overflow: hidden;
}
.yh-optic { position: absolute; overflow: hidden;
  left: calc(var(--optic-cx, 50%) + var(--offset-x, 0%)); top: calc(var(--optic-cy, 50%) + var(--offset-y, 0%));
  transform: translate(-50%, -50%) rotate(var(--turn, 0deg)); box-shadow: 0 0 0 200vmax #000;
}
.yh-scope { --diameter: min(88vh, 80vw); --aim-vw: 1vw; --aim-vh: 1vh; }
.yh-scope .yh-optic { width: calc(var(--diameter) * var(--size, 1)); height: calc(var(--diameter) * var(--size, 1)); border-radius: 50%; }
.yh-scope.reaper { --optic-cx: ${REAPER_LENS.center}%; --optic-cy: ${REAPER_LENS.center}%; --diameter: min(${REAPER_LENS.height}vh, ${REAPER_LENS.width}vw); --native-turn: 45deg; }
.yh-dscope .yh-optic { box-sizing: border-box; width: calc(min(78vw, 120vh) * var(--size, 1)); height: calc(min(62vh, 52vw) * var(--size, 1));
  border: 3px solid #1b2a1d; background: repeating-linear-gradient(0deg, rgba(120,255,160,.07) 0 1px, transparent 1px 3px), rgba(40,120,60,.18);
  font-family: "Saira Stencil One", monospace; color: #8dffb0; text-shadow: 0 0 4px rgba(120,255,160,.7); }
.yh-dscope .yh-optic > i { position: absolute; width: 9%; height: 12%; border: 3px solid currentColor; }
.yh-dscope .yh-optic > i:nth-child(1) { left: 3%; top: 4%; border-right: 0; border-bottom: 0; }
.yh-dscope .yh-optic > i:nth-child(2) { right: 3%; top: 4%; border-left: 0; border-bottom: 0; }
.yh-dscope .yh-optic > i:nth-child(3) { left: 3%; bottom: 4%; border-right: 0; border-top: 0; }
.yh-dscope .yh-optic > i:nth-child(4) { right: 3%; bottom: 4%; border-left: 0; border-top: 0; }
.yh-dscope .yh-rng, .yh-dscope .yh-zm { position: absolute; top: 7%; font-size: clamp(14px, 2.6vh, 22px); letter-spacing: .1em; }
.yh-dscope .yh-rng { right: 6%; } .yh-dscope .yh-zm { left: 6%; }
.yh-mark { position: absolute; pointer-events: none;
  left: calc(50% + var(--offset-x, 0%) + var(--anchor-x, 0px)); top: calc(50% + var(--offset-y, 0%) + var(--anchor-y, 0px));
  width: 22px; height: 22px; color: var(--ink-color, #e8dcc4); transform: translate(-50%, -50%) rotate(var(--turn, 0deg)) scale(var(--size, 1)); }
.yh-mark i { position: absolute; background: currentColor; }
.yh-cross[data-shape="classic"] i { box-shadow: 0 0 0 1px rgba(0,0,0,.55); }
.yh-cross[data-shape="classic"] i:nth-child(1) { left: 10px; top: 0; width: 2px; height: 7px; }
.yh-cross[data-shape="classic"] i:nth-child(2) { left: 10px; bottom: 0; width: 2px; height: 7px; }
.yh-cross[data-shape="classic"] i:nth-child(3) { top: 10px; left: 0; height: 2px; width: 7px; }
.yh-cross[data-shape="classic"] i:nth-child(4) { top: 10px; right: 0; height: 2px; width: 7px; }
.yh-scope .yh-mark { color: var(--ink-color, #000); }
.yh-scope .yh-mark[data-shape="classic"] { width: 100%; height: 100%;
  transform: translate(-50%, -50%) rotate(calc(var(--turn, 0deg) + var(--native-turn, 0deg))) scale(var(--size, 1));
  color: color-mix(in srgb, var(--ink-color, #000) 85%, transparent); }
.yh-dscope .yh-mark { color: var(--ink-color, #8dffb0); width: 46px; height: 46px; }
.yh-dscope .yh-mark[data-shape="classic"] { border-radius: 50%; outline: 2px solid color-mix(in srgb, currentColor 60%, transparent); outline-offset: 10px; }
.yh-mark[data-shape="cross"] i:nth-child(1), .yh-dscope .yh-mark[data-shape="classic"] i:nth-child(1),
.yh-scope .yh-mark[data-shape="classic"] i:nth-child(1) { top: 50%; left: 0; width: 100%; height: 2px; transform: translateY(-50%); }
.yh-mark[data-shape="cross"] i:nth-child(2), .yh-dscope .yh-mark[data-shape="classic"] i:nth-child(2),
.yh-scope .yh-mark[data-shape="classic"] i:nth-child(2) { left: 50%; top: 0; height: 100%; width: 2px; transform: translateX(-50%); }
.yh-scope .yh-mark[data-shape="classic"] i:nth-child(1) { height: 5px; }
.yh-scope .yh-mark[data-shape="classic"] i:nth-child(2) { width: 5px; }
/* The off-centre X needs arms long enough to reach the far edge. The lens clips the excess. */
.yh-scope.reaper .yh-mark[data-shape="classic"] i:nth-child(1) {
  left: 50%; width: calc(300% / var(--size, 1)); transform: translate(-50%, -50%); }
.yh-scope.reaper .yh-mark[data-shape="classic"] i:nth-child(2) {
  top: 50%; height: calc(300% / var(--size, 1)); transform: translate(-50%, -50%); }
.yh-mark[data-shape="dot"] i:first-child { left: 39%; top: 39%; width: 22%; height: 22%; border-radius: 50%; }
.yh-mark[data-shape="ring"] i:first-child, .yh-mark[data-shape="diamond"] i:first-child {
  inset: 12%; background: transparent; box-sizing: border-box; border: 2px solid currentColor; }
.yh-mark[data-shape="ring"] i:first-child { border-radius: 50%; }
.yh-mark[data-shape="diamond"] i:first-child { inset: 20%; transform: rotate(45deg); }
.yh-mark[data-shape="chevron"] i:first-child { inset: 25% 0; clip-path: polygon(50% 0, 100% 100%, 82% 100%, 50% 40%, 18% 100%, 0 100%); }
.yh-mark:not([data-shape="classic"]) { filter: drop-shadow(0 0 1px rgba(0,0,0,.8)); }
.yh.split .yh-scope, .sight-preview .yh-scope { --diameter: min(88cqh, 80cqw); --aim-vw: 1cqw; --aim-vh: 1cqh; }
.yh.split .yh-scope.reaper, .sight-preview .yh-scope.reaper { --diameter: min(${REAPER_LENS.height}cqh, ${REAPER_LENS.width}cqw); }
.yh.split .yh-dscope .yh-optic, .sight-preview .yh-dscope .yh-optic { width: calc(min(78cqw, 120cqh) * var(--size, 1)); height: calc(min(62cqh, 52cqw) * var(--size, 1)); }
.sight-preview .yh-dscope .yh-rng, .sight-preview .yh-dscope .yh-zm { font-size: clamp(14px, 2.6cqh, 22px); }
`;

function part(parent: HTMLElement, className: string, label = ""): HTMLDivElement {
  const node = document.createElement("div");
  node.className = className;
  node.textContent = label;
  parent.append(node);
  return node;
}

function marks(parent: HTMLElement, count: number): void {
  for (let i = 0; i < count; i++) parent.append(document.createElement("i"));
}

function setTransform(node: HTMLElement, value: SightTransform): void {
  node.style.setProperty("--offset-x", `${value.x}%`);
  node.style.setProperty("--offset-y", `${value.y}%`);
  node.style.setProperty("--turn", `${value.angle}deg`);
  node.style.setProperty("--size", String(value.size / 100));
}

function setMark(node: HTMLElement, value: Reticle): void {
  setTransform(node, value);
  node.dataset.shape = value.shape;
  node.style.setProperty("--ink-color", value.color);
}

function setReaperAnchor(mark: HTMLElement, kind: ScopeKind, sights?: WeaponSights): void {
  mark.style.removeProperty("--anchor-x");
  mark.style.removeProperty("--anchor-y");
  if (kind !== "reaper" || sights?.scope?.anchor !== "hip") return;
  const { x, y } = reaperAnchorShift(sights);
  // Undo the frame rotation to express a viewport-space translation in lens coordinates.
  const radians = (sights.overlay?.angle ?? 0) * Math.PI / 180;
  const cos = Math.cos(radians), sin = Math.sin(radians);
  mark.style.setProperty("--anchor-x", `calc(${x * cos} * var(--aim-vw) + ${y * sin} * var(--aim-vh))`);
  mark.style.setProperty("--anchor-y", `calc(${-x * sin} * var(--aim-vw) + ${y * cos} * var(--aim-vh))`);
}

export class AimHud {
  readonly hip: HTMLElement;
  private readonly lens: HTMLElement;
  private readonly screen: HTMLElement;
  private readonly roundFrame: HTMLElement;
  private readonly digitalFrame: HTMLElement;
  private readonly roundMark: HTMLElement;
  private readonly digitalMark: HTMLElement;
  private readonly range: HTMLElement;
  private lastWeapon?: WeaponId;
  private lastKind?: ScopeKind;
  private lastSettings?: WeaponSights;
  private wasVisible = false;

  constructor(host: HTMLElement) {
    this.lens = part(host, "yh-scope");
    this.roundFrame = part(this.lens, "yh-optic");
    this.roundMark = part(this.roundFrame, "yh-mark");
    marks(this.roundMark, 2);
    this.screen = part(host, "yh-dscope");
    this.digitalFrame = part(this.screen, "yh-optic");
    marks(this.digitalFrame, 4);
    this.digitalMark = part(this.digitalFrame, "yh-mark yh-chev");
    marks(this.digitalMark, 2);
    part(this.digitalFrame, "yh-zm", "AT-2X · 3.1×");
    this.range = part(this.digitalFrame, "yh-rng");
    this.hip = part(host, "yh-mark yh-cross");
    marks(this.hip, 4);
    for (const node of [this.lens, this.screen, this.hip]) node.setAttribute("aria-hidden", "true");
  }

  update(weapon: WeaponId, kind: ScopeKind | undefined, settings?: WeaponSights, range?: number, visible = true): void {
    if (this.lastWeapon !== weapon || this.lastKind !== kind || this.lastSettings !== settings || this.wasVisible !== visible) {
      this.lastWeapon = weapon;
      this.lastKind = kind;
      this.lastSettings = settings;
      this.wasVisible = visible;
      this.hip.style.display = visible && !kind ? "block" : "none";
      this.lens.style.display = visible && kind && kind !== "digital" ? "block" : "none";
      this.screen.style.display = visible && kind === "digital" ? "block" : "none";
      this.lens.classList.toggle("reaper", kind === "reaper");
      if (!kind) {
        setMark(this.hip, settings?.hip ?? defaultReticle(weapon, "hip"));
      } else {
        const optic = kind === "digital" ? this.digitalFrame : this.roundFrame;
        const mark = kind === "digital" ? this.digitalMark : this.roundMark;
        setTransform(optic, settings?.overlay ?? DEFAULT_TRANSFORM);
        setMark(mark, settings?.scope ?? defaultReticle(weapon, "scope"));
        setReaperAnchor(mark, kind, settings);
      }
    }
    if (kind === "digital" && visible) {
      const label = range === undefined ? "RNG --- m" : `RNG ${String(Math.round(range)).padStart(3, "0")} m`;
      if (this.range.textContent !== label) this.range.textContent = label;
    }
  }

  elementFor(layer: ReticleLayer, kind: ScopeKind | undefined): HTMLElement {
    if (layer === "hip") return this.hip;
    if (layer === "scope") return kind === "digital" ? this.digitalMark : this.roundMark;
    return kind === "digital" ? this.digitalFrame : this.roundFrame;
  }
}
