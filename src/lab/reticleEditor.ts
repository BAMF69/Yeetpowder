import { TUNING, type WeaponId } from "../core/yeet/tuning";
import { AIM_HUD_CSS, AimHud } from "../game/yeet/aimHud";
import {
  DEFAULT_TRANSFORM, RETICLE_SHAPES, RETICLE_STORAGE, TRANSFORM_LIMITS, defaultReticle,
  parseReticleSettings, readReticleSettings, resolveWeaponSights, scopeKindFor,
  type Reticle, type ReticleLayer, type ReticleShape, type SightTransform,
} from "../game/yeet/reticleSettings";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const style = document.createElement("style");
style.textContent = AIM_HUD_CSS;
document.head.append(style);

const preview = $("preview");
const hud = new AimHud($("aimLayer"));
const weaponInput = $<HTMLSelectElement>("weapon");
const shapeInput = $<HTMLSelectElement>("shape");
const colorInput = $<HTMLInputElement>("color");
const anchorInput = $<HTMLSelectElement>("anchor");
const status = $("status");
const fields = [
  ["size", "Size", "%"], ["x", "Offset X", "%"], ["y", "Offset Y", "%"], ["angle", "Rotation", "°"],
] as const;
type Field = keyof SightTransform;

let settings = readReticleSettings();
let weapon: WeaponId = "pistol";
let layer: ReticleLayer = "hip";
let gesture: "move" | "rotate" = "move";
let drag: {
  pointer: number; rotate: boolean; x: number; y: number; cx: number; cy: number;
  width: number; height: number; frameAngle: number; start: SightTransform;
} | null = null;

for (const id of TUNING.weaponOrder) weaponInput.add(new Option(TUNING.weapons[id].name, id));
for (const [id, label] of Object.entries(RETICLE_SHAPES)) shapeInput.add(new Option(label, id));

const controls = fields.map(([key, label, unit]) => {
  const row = document.createElement("div");
  row.className = "field";
  const name = document.createElement("label");
  name.textContent = `${label} (${unit})`;
  name.htmlFor = `reticle-${key}`;
  const slider = document.createElement("input");
  slider.type = "range";
  slider.id = name.htmlFor;
  const value = document.createElement("input");
  value.type = "number";
  value.setAttribute("aria-label", `${label} value (${unit})`);
  for (const input of [slider, value]) {
    input.min = String(TRANSFORM_LIMITS[key][0]);
    input.max = String(TRANSFORM_LIMITS[key][1]);
    input.step = "0.1";
  }
  const from = (input: HTMLInputElement) => {
    if (Number.isFinite(input.valueAsNumber)) edit({ [key]: limit(key, input.valueAsNumber) });
    else render();
  };
  slider.addEventListener("input", () => from(slider));
  value.addEventListener("change", () => from(value));
  row.append(name, slider, value);
  $("transform").append(row);
  return { key, slider, value };
});

const scoped = () => layer !== "hip" ? scopeKindFor(weapon) : undefined;
const markValue = (): Reticle => {
  const mark = layer === "hip" ? "hip" : "scope";
  return resolveWeaponSights(weapon, settings.weapons[weapon])?.[mark] ?? defaultReticle(weapon, mark);
};
const transformValue = (): SightTransform => layer === "overlay"
  ? resolveWeaponSights(weapon, settings.weapons[weapon])?.overlay ?? DEFAULT_TRANSFORM
  : markValue();

function limit(key: Field, value: number): number {
  const [min, max] = TRANSFORM_LIMITS[key];
  return Math.round(Math.max(min, Math.min(max, value)) * 10) / 10;
}

function pressed(id: string, value: boolean): void {
  $(id).setAttribute("aria-pressed", String(value));
}

function render(): void {
  const kind = scoped();
  const overlay = layer === "overlay";
  pressed("hip", !kind);
  pressed("scoped", !!kind);
  pressed("markLayer", !overlay);
  pressed("frameLayer", overlay);
  pressed("moveGesture", gesture === "move");
  pressed("rotateGesture", gesture === "rotate");
  preview.dataset.gesture = gesture;
  $<HTMLButtonElement>("scoped").disabled = !scopeKindFor(weapon);
  $("layers").hidden = !kind;
  $("appearance").hidden = overlay;
  $("anchorField").hidden = kind !== "reaper" || layer !== "scope";
  $("transformTitle").textContent = overlay ? "Overlay transform" : "Reticle";
  const value = transformValue();
  for (const { key, slider, value: input } of controls) slider.value = input.value = String(value[key]);
  if (!overlay) {
    const mark = markValue();
    shapeInput.value = mark.shape;
    colorInput.value = mark.color;
    anchorInput.value = mark.anchor ?? "";
  }
  hud.update(weapon, kind, resolveWeaponSights(weapon, settings.weapons[weapon]), 128);
}

function say(message: string, error = false): void {
  status.textContent = message;
  status.classList.toggle("error", error);
}

function persist(message = "Saved in this browser."): void {
  try {
    localStorage.setItem(RETICLE_STORAGE, JSON.stringify(settings));
    say(message);
  } catch {
    say("Browser storage is unavailable. Export JSON to keep your edits.", true);
  }
  render();
}

function edit(change: Partial<Reticle>): void {
  const previous = settings.weapons[weapon];
  const value = layer === "overlay" ? transformValue() : markValue();
  settings.weapons[weapon] = { ...previous, [layer]: { ...value, ...change } };
  persist();
}

function selectLayer(next: ReticleLayer): void {
  drag = null;
  preview.classList.remove("dragging");
  layer = next;
  render();
}

weaponInput.addEventListener("change", () => {
  weapon = weaponInput.value as WeaponId;
  selectLayer(scopeKindFor(weapon) ? layer : "hip");
});
$("hip").addEventListener("click", () => selectLayer("hip"));
$("scoped").addEventListener("click", () => selectLayer("scope"));
$("markLayer").addEventListener("click", () => selectLayer("scope"));
$("frameLayer").addEventListener("click", () => selectLayer("overlay"));
$("moveGesture").addEventListener("click", () => { gesture = "move"; render(); });
$("rotateGesture").addEventListener("click", () => { gesture = "rotate"; render(); });
shapeInput.addEventListener("change", () => edit({ shape: shapeInput.value as ReticleShape }));
colorInput.addEventListener("input", () => edit({ color: colorInput.value }));
anchorInput.addEventListener("change", () => edit({ anchor: anchorInput.value === "hip" ? "hip" : undefined }));

preview.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || drag) return;
  const kind = scoped();
  const bounds = hud.elementFor(layer, kind).getBoundingClientRect();
  const optic = kind && hud.elementFor("overlay", kind);
  const reference = layer === "scope" && optic ? optic : preview;
  drag = {
    pointer: event.pointerId, rotate: event.shiftKey || gesture === "rotate",
    x: event.clientX, y: event.clientY, cx: bounds.left + bounds.width / 2, cy: bounds.top + bounds.height / 2,
    width: reference.clientWidth, height: reference.clientHeight,
    frameAngle: layer === "scope" ? (resolveWeaponSights(weapon, settings.weapons[weapon])?.overlay?.angle ?? 0) : 0,
    start: { ...transformValue() },
  };
  preview.setPointerCapture(event.pointerId);
  preview.classList.add("dragging");
});

preview.addEventListener("pointermove", (event) => {
  if (!drag || event.pointerId !== drag.pointer) return;
  if (drag.rotate) {
    const from = Math.atan2(drag.y - drag.cy, drag.x - drag.cx);
    const to = Math.atan2(event.clientY - drag.cy, event.clientX - drag.cx);
    const degrees = drag.start.angle + (to - from) * 180 / Math.PI;
    edit({ angle: limit("angle", ((degrees + 180) % 360 + 360) % 360 - 180) });
  } else {
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    const radians = -drag.frameAngle * Math.PI / 180;
    const x = dx * Math.cos(radians) - dy * Math.sin(radians);
    const y = dx * Math.sin(radians) + dy * Math.cos(radians);
    edit({ x: limit("x", drag.start.x + 100 * x / drag.width), y: limit("y", drag.start.y + 100 * y / drag.height) });
  }
});

preview.addEventListener("lostpointercapture", () => {
  drag = null;
  preview.classList.remove("dragging");
});

$("reset").addEventListener("click", () => {
  const next = { ...settings.weapons[weapon] };
  delete next[layer];
  if (Object.keys(next).length) settings.weapons[weapon] = next;
  else delete settings.weapons[weapon];
  persist("Selected layer reset to its game default.");
});

$("export").addEventListener("click", () => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(settings, null, 2) + "\n"], { type: "application/json" }));
  link.download = "yeetpowder-reticles.json";
  link.click();
  URL.revokeObjectURL(link.href);
});

const fileInput = $<HTMLInputElement>("file");
$("import").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", async () => {
  const file = fileInput.files?.[0];
  fileInput.value = "";
  if (!file) return;
  try {
    const imported = parseReticleSettings(await file.text());
    if (!imported) { say("Invalid reticle settings file. Your edits are still active.", true); return; }
    settings = imported;
    persist("Reticle settings imported.");
  } catch {
    say("The file could not be read.", true);
  }
});

addEventListener("storage", (event) => {
  if (event.key === RETICLE_STORAGE || event.key === null) {
    settings = readReticleSettings();
    render();
  }
});

render();
