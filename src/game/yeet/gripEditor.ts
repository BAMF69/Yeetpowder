import { TUNING, type WeaponId } from "../../core/yeet/tuning";
import type { PoseInput, V3 } from "./operativePose";
import { setOperatorDetailOverride } from "./operatorArt";
import { setOffsetOverride, shippedOffsets, type OffsetDelta, type OperatorOffsets } from "./operatorGripOffsets";
import { baseOf, type OperatorId } from "../../net/profile";

export interface HandAdjustment {
  position: V3;
  rotation: V3;
  /** A pinned hand uses the torso in third person or the gun pivot in first person. */
  pinned?: boolean;
  /** Copied grips keep their wrist orientation relative to the weapon or pinned torso. */
  rotationSpace?: "weapon" | "torso";
}
export type GripConnections = Partial<Record<"right" | "left", HandAdjustment>>;

const TARGETS = {
  right: "Right hand",
  left: "Left hand",
  gun: "Gun",
  shield: "Shield",
  rightFoot: "Right foot",
  leftFoot: "Left foot",
  rightElbow: "Right elbow",
  leftElbow: "Left elbow",
  torso: "Torso",
  head: "Head",
};
type AdjustmentTarget = keyof typeof TARGETS;
export type GripAdjustment = Partial<Record<AdjustmentTarget, HandAdjustment>>;
type GripPresets = Partial<Record<WeaponId, GripAdjustment>>;
export type Stance = "ready" | "aimed";
type PosePresets = Record<Stance, GripPresets>;
export type EditorPresets = PosePresets & { special?: Record<string, PosePresets> };
const STORAGE_KEY = "yeetpowder.grip-editor.poses.v1";
const LEGACY_STORAGE_KEY = "yeetpowder.grip-editor.v1";
const OFFSETS_STORAGE_KEY = "yeetpowder.grip-offsets.v1";
const FIRST_PERSON_STORAGE_KEY = "yeetpowder.first-person-grips.v2";
const LEGACY_FIRST_PERSON_STORAGE_KEY = "yeetpowder.first-person-grips.v1";

export function isGripStorageKey(key: string | null): boolean {
  return key === null || [STORAGE_KEY, LEGACY_STORAGE_KEY, FIRST_PERSON_STORAGE_KEY, LEGACY_FIRST_PERSON_STORAGE_KEY].includes(key);
}
const axes = ["X", "Y", "Z"];
const GUNBLADE_STATES: Partial<Record<WeaponId, readonly [string, string][]>> = {
  reaper: [["slash", "Slash"], ["hook", "Hook hold"], ["reap", "Yeetreap tuck"]],
  sakura: [["slash", "Slash"], ["stance", "Reverse stance"], ["dash", "Dash stance"], ["ultra", "Ultraslash"]],
  axe: [["slash", "Slash"], ["raise", "Raised axe"], ["grenade", "Grenade slash"]],
};

interface OperatorControls {
  options: readonly { id: string; name: string; available: boolean }[];
  select(id: string): void;
}

function readGripPresets(value: unknown, state = ""): GripPresets {
  if (!value || typeof value !== "object") return {};
  const source = value as Record<string, unknown>;
  const validVector = (vector: unknown): vector is V3 => (
    Array.isArray(vector) && vector.length === 3 && vector.every((n) => typeof n === "number" && Number.isFinite(n))
  );
  const result: GripPresets = {};
  for (const id of TUNING.weaponOrder) {
    if (state && !GUNBLADE_STATES[id]?.some(([name]) => name === state)) continue;
    const preset = source[id];
    if (!preset || typeof preset !== "object") continue;
    for (const target of Object.keys(TARGETS) as AdjustmentTarget[]) {
      if (target === "shield" && id !== "shield") continue;
      const part = (preset as GripAdjustment)[target];
      if (!validVector(part?.position) || !validVector(part?.rotation)) continue;
      const entry = result[id] ??= {};
      entry[target] = {
        position: part.position, rotation: part.rotation,
        ...(part.pinned === true ? { pinned: true } : {}),
        ...(part.rotationSpace === "weapon" || part.rotationSpace === "torso" ? { rotationSpace: part.rotationSpace } : {}),
      };
    }
  }
  return result;
}

export function readEditorPresets(value: unknown): EditorPresets {
  const source = value as Partial<EditorPresets> | undefined;
  const result: EditorPresets = { ready: readGripPresets(source?.ready), aimed: readGripPresets(source?.aimed) };
  for (const [state, bucket] of Object.entries(source?.special ?? {})) {
    const ready = readGripPresets(bucket?.ready, state);
    const aimed = readGripPresets(bucket?.aimed, state);
    if (Object.keys(ready).length || Object.keys(aimed).length) (result.special ??= {})[state] = { ready, aimed };
  }
  return result;
}

/** Older first-person files used the gun field to position the shield. */
function migrateFirstPersonShield(poses: EditorPresets): EditorPresets {
  for (const bucket of [poses, ...Object.values(poses.special ?? {})]) {
    for (const stance of [bucket.ready, bucket.aimed]) {
      const grip = stance.shield;
      if (!grip?.gun) continue;
      grip.shield ??= grip.gun;
      delete grip.gun;
    }
  }
  return poses;
}

/** What one editor saved in this browser (or its shipped defaults), as that editor loads it. */
export function savedEditorPresets(firstPerson: boolean, defaults?: EditorPresets): EditorPresets {
  let poses: EditorPresets = defaults ? structuredClone(defaults) : { ready: {}, aimed: {} };
  try {
    const saved = localStorage.getItem(firstPerson ? FIRST_PERSON_STORAGE_KEY : STORAGE_KEY);
    if (saved) {
      poses = readEditorPresets(JSON.parse(saved));
    } else if (firstPerson) {
      const legacy = localStorage.getItem(LEGACY_FIRST_PERSON_STORAGE_KEY);
      if (legacy) poses = migrateFirstPersonShield(readEditorPresets(JSON.parse(legacy)));
    } else {
      const legacy: GripPresets = JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY) ?? "{}") ?? {};
      if (Object.keys(legacy).length) poses = readEditorPresets({ ready: legacy, aimed: legacy });
    }
  } catch { /* use defaults */ }
  return poses;
}

/** One weapon's grip in a stance and gunblade state ("" = normal): the state's edits over the normal pose. */
export function gripFor(poses: EditorPresets, weapon: WeaponId, stance: Stance, state: string): GripAdjustment {
  const normal = poses[stance][weapon] ?? {};
  const override = state ? poses.special?.[state]?.[stance]?.[weapon] : undefined;
  return override ? { ...normal, ...override } : normal;
}

/** Asks the world for the other view's hands on this gun, solved into this editor's offsets (or why it could not). */
export type CrossViewCopy = (want: { weapon: WeaponId; stance: Stance; state: string }) => Promise<GripConnections | string>;

export function makeGripEditor(
  host: HTMLElement,
  canvas: HTMLElement,
  selectWeapon: (id: WeaponId) => void,
  handPosition: (side: "right" | "left", pinned: boolean) => V3 | null,
  captureHand: (side: "right" | "left", pinned: boolean) => HandAdjustment | undefined,
  startWeapon: WeaponId,
  startAngle: number,
  operators: OperatorControls,
  defaults?: EditorPresets,
  firstPerson = false,
  crossView?: CrossViewCopy,
  /** Which operator and model detail the previewed skin is (what per-operator offsets are keyed by). */
  offsetContext?: () => { operator: OperatorId; detail: "hd" | "low" } | null,
) {
  const editorTitle = firstPerson ? "First-person grip editor" : "Third-person grip editor";
  const storageKey = firstPerson ? FIRST_PERSON_STORAGE_KEY : STORAGE_KEY;
  const adjustable: AdjustmentTarget[] = firstPerson ? ["right", "left", "gun", "shield"] : Object.keys(TARGETS) as AdjustmentTarget[];
  let poses = savedEditorPresets(firstPerson, defaults);
  let weapon = startWeapon;
  let target: AdjustmentTarget = "right";
  const history: { poses: EditorPresets; offsets: OperatorOffsets }[] = [];
  // Per-operator offsets on top of the shared grips (operatorGripOffsets.ts): third person only. Saved in this browser.
  let offsets: OperatorOffsets = shippedOffsets();
  if (!firstPerson) {
    try { const saved = localStorage.getItem(OFFSETS_STORAGE_KEY); if (saved) offsets = JSON.parse(saved)?.operators ?? offsets; } catch { /* shipped table */ }
    setOffsetOverride(offsets);
  }
  let offsetMode = false;
  let activeEdit: HTMLInputElement | null = null;
  const panel = document.createElement("section");
  panel.setAttribute("aria-label", editorTitle);
  Object.assign(panel.style, {
    position: "absolute", left: "12px", top: "85px", zIndex: "8", maxHeight: "calc(100% - 165px)", overflow: "auto",
    padding: "12px", borderRadius: "10px", color: "#fff", background: "#131925ee", width: "260px",
    maxWidth: "calc(100vw - 24px)", font: "14px system-ui",
  });
  panel.addEventListener("keydown", (event) => event.stopPropagation());
  panel.addEventListener("keyup", (event) => event.stopPropagation());
  const title = document.createElement("strong");
  title.textContent = editorTitle;
  panel.append(title);
  const hint = document.createElement("div");
  hint.textContent = firstPerson ? "Animation previews recoil and reload." : "Drag to orbit. Scroll to zoom.";
  hint.style.marginTop = "4px";
  panel.append(hint);

  function field(name: string, input: HTMLElement): HTMLLabelElement {
    const label = document.createElement("label");
    Object.assign(label.style, { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px", marginTop: "6px" });
    label.append(name, input);
    panel.append(label);
    return label;
  }
  const select = <T extends string>(name: string, options: readonly T[], describe: (value: T) => string) => {
    const input = document.createElement("select");
    for (const value of options) input.add(new Option(describe(value), value));
    field(name, input);
    return input;
  };
  const weapons = select("Weapon", TUNING.weaponOrder, (id) => TUNING.weapons[id].name);
  const operator = document.createElement("select");
  for (const { id, name, available } of operators.options) {
    const option = new Option(name, id);
    option.disabled = !available;
    operator.add(option);
  }
  field("Operator", operator);
  operator.onchange = () => operators.select(operator.value);
  // Which model the figure wears: the Display setting (Auto), or forced HD / Standard to tune each.
  const detail = document.createElement("select");
  detail.add(new Option("Auto (setting)", "auto")); detail.add(new Option("HD", "hd")); detail.add(new Option("Standard", "standard"));
  const urlDetail = new URLSearchParams(location.search).get("operator-detail");
  detail.value = urlDetail === "hd" || urlDetail === "standard" ? urlDetail : "auto";
  detail.onchange = () => { setOperatorDetailOverride(detail.value === "auto" ? null : detail.value as "hd" | "standard"); };
  if (!firstPerson) field("Model detail", detail);
  const offsetToggle = document.createElement("input");
  offsetToggle.type = "checkbox";
  offsetToggle.title = "Edit a nudge for this operator, weapon and model detail, on top of the shared grip. The sliders then show the nudge, not the grip.";
  const offsetField = field("Edit this operator's offset", offsetToggle);
  offsetField.hidden = firstPerson || !offsetContext;
  const offsetNote = document.createElement("div");
  Object.assign(offsetNote.style, { marginTop: "4px", fontSize: "12px", opacity: "0.8" });
  if (!firstPerson && offsetContext) panel.append(offsetNote);
  const animation = document.createElement("input");
  animation.type = "checkbox";
  field("Animation", animation);
  const special = document.createElement("select");
  const specialField = field("Gunblade state", special);
  let specialWeapon: WeaponId | undefined;
  let specialStart: number | null = null;
  special.onchange = () => { specialStart = null; refresh(); };
  const targets = select("Adjust", adjustable, (id) => TARGETS[id]);
  const angles = document.createElement("input");
  angles.type = "range";
  angles.min = "-180";
  angles.max = "180";
  angles.step = "any";
  angles.value = String(Math.atan2(Math.sin(startAngle), Math.cos(startAngle)) * 180 / Math.PI);
  field("Camera orbit", angles).hidden = firstPerson;
  const distance = document.createElement("input");
  distance.type = "range";
  distance.min = "0.45";
  distance.max = "2.4";
  distance.step = "0.01";
  distance.value = "1";
  field("Camera distance", distance).hidden = firstPerson;
  if (firstPerson) {
    angles.parentElement!.style.display = "none";
    distance.parentElement!.style.display = "none";
  }
  let elevation = 0;
  let drag: { id: number; x: number; y: number } | null = null;
  const touchAction = canvas.style.touchAction;
  const cursor = canvas.style.cursor;
  const pointerEvents = new AbortController();
  const options = { signal: pointerEvents.signal };
  if (!firstPerson) {
  canvas.style.touchAction = "none";
  canvas.style.cursor = "grab";
  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || drag) return;
    event.preventDefault();
    if (document.activeElement instanceof HTMLElement && panel.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    canvas.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.style.cursor = "grabbing";
  }, options);
  canvas.addEventListener("pointermove", (event) => {
    if (drag?.id !== event.pointerId) return;
    const next = angles.valueAsNumber - (event.clientX - drag.x) * 0.45;
    angles.value = String(((next + 180) % 360 + 360) % 360 - 180);
    elevation = Math.max(-65, Math.min(65, elevation + (event.clientY - drag.y) * 0.35));
    drag.x = event.clientX;
    drag.y = event.clientY;
  }, options);
  canvas.addEventListener("lostpointercapture", (event) => {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    canvas.style.cursor = "grab";
  }, options);
  canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? canvas.clientHeight : 1;
    const next = distance.valueAsNumber * Math.exp(event.deltaY * unit * 0.0015);
    distance.value = String(Math.max(Number(distance.min), Math.min(Number(distance.max), next)));
  }, { ...options, passive: false });
  }
  const aim = document.createElement("input");
  aim.type = "checkbox";
  field("Aimed pose", aim);
  const pin = document.createElement("input");
  pin.type = "checkbox";
  const pinField = field("Pin hand to gun", pin);
  if (!firstPerson) pin.title = "Uncheck to attach the hand to the body.";

  const poseName = (): Stance => aim.checked ? "aimed" : "ready";
  const entries = (stance: Stance, state: string, create = false): GripPresets => {
    if (!state) return poses[stance];
    if (!create) return poses.special?.[state]?.[stance] ?? {};
    const states = poses.special ??= {};
    return (states[state] ??= { ready: {}, aimed: {} })[stance];
  };
  const presets = () => entries(poseName(), special.value, true);
  const adjustment = (id: WeaponId) => {
    const normal = poses[poseName()][id];
    const override = special.value ? entries(poseName(), special.value)[id] : undefined;
    return override ? { ...normal, ...override } : normal;
  };
  const current = () => adjustment(weapon)?.[target];
  /** The offsets entry being edited: this operator's, for this weapon, model detail and part (undefined when none yet). */
  const offsetKeys = () => { const c = offsetContext?.(); return c ? { base: baseOf(c.operator), detail: c.detail } : null; };
  const offsetEntry = (create = false): OffsetDelta | undefined => {
    const k = offsetKeys();
    if (!k) return undefined;
    if (!create) return (offsets[k.base]?.[weapon]?.[k.detail] as Record<string, OffsetDelta> | undefined)?.[target];
    const details = ((offsets[k.base] ??= {})[weapon] ??= {});
    const parts = (details[k.detail] ??= {}) as Record<string, OffsetDelta>;
    return parts[target] ??= { position: [0, 0, 0], rotation: [0, 0, 0] };
  };
  /** An offset's position in the stance being shown (the aimed stance has its own, falling back to the ready one). */
  const stancePosition = (e: OffsetDelta | undefined): V3 => (poseName() === "aimed" ? e?.aimed ?? e?.position : e?.position) ?? [0, 0, 0];
  /** What the sliders show: the shared grip's part, or in offset mode this operator's nudge of it. */
  const shown = (): { position: V3; rotation: V3 } | undefined => offsetMode
    ? { position: stancePosition(offsetEntry()), rotation: offsetEntry()?.rotation ?? [0, 0, 0] } : current();
  const save = () => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(poses));
      if (!firstPerson) localStorage.setItem(OFFSETS_STORAGE_KEY, JSON.stringify({ version: 1, operators: offsets }));
    } catch { /* export still works */ }
  };
  const remember = (control: HTMLInputElement | null = null) => {
    if (control && activeEdit === control) return;
    history.push({ poses: structuredClone(poses), offsets: structuredClone(offsets) });
    if (history.length > 100) history.shift();
    activeEdit = control;
    undoButton.disabled = false;
  };
  const controls = (["position", "rotation"] as const).flatMap((kind) => axes.map((axis, index) => {
    const input = document.createElement("input");
    const slider = document.createElement("input");
    const position = kind === "position";
    input.type = "number";
    slider.type = "range";
    input.step = "any";
    slider.step = position ? "0.001" : "1";
    input.min = slider.min = position ? "-0.5" : "-180";
    input.max = slider.max = position ? "0.5" : "180";
    input.style.width = "68px";
    slider.style.width = "100%";
    const row = document.createElement("div");
    Object.assign(row.style, {
      display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", columnGap: "8px",
      alignItems: "center", marginTop: "8px",
    });
    const caption = document.createElement("span");
    caption.style.gridColumn = "1 / -1";
    row.append(caption, slider, input);
    panel.append(row);
    const apply = (value: number, control: HTMLInputElement) => {
      if (value === (shown()?.[kind][index] ?? 0)) return;
      if (offsetMode) {
        if (!offsetKeys()) return;
        remember(control);
        const entry = offsetEntry(true)!;
        if (kind === "position" && poseName() === "aimed") (entry.aimed ??= [...(entry.position ?? [0, 0, 0])] as V3)[index] = value;
        else entry[kind]![index] = value;
        setOffsetOverride(offsets);
        save();
        return;
      }
      remember(control);
      const entry = presets()[weapon] ??= {};
      const values = entry[target] ??= structuredClone(current() ?? { position: [0, 0, 0], rotation: [0, 0, 0] });
      values[kind][index] = value;
      save();
    };
    slider.addEventListener("input", () => {
      input.value = slider.value;
      apply(slider.valueAsNumber, slider);
    });
    slider.addEventListener("change", () => { activeEdit = null; });
    input.addEventListener("input", () => {
      if (!input.validity.valid || !Number.isFinite(input.valueAsNumber)) return;
      slider.value = input.value;
      apply(input.valueAsNumber, input);
    });
    input.addEventListener("blur", () => {
      activeEdit = null;
      input.value = String(shown()?.[kind][index] ?? 0);
    });
    return { input, slider, caption, row, axis, kind, index };
  }));
  const refresh = () => {
    activeEdit = null;
    weapons.value = weapon;
    if (target === "shield" && weapon !== "shield") target = "gun";
    for (const option of targets.options) {
      if (option.value === "gun") option.text = weapon === "shield" ? "Pistol" : TARGETS.gun;
      if (option.value === "shield") option.hidden = option.disabled = weapon !== "shield";
    }
    targets.value = target;
    if (weapon !== specialWeapon) {
      const states = GUNBLADE_STATES[weapon];
      special.replaceChildren(new Option("Normal", ""), ...(states ?? []).map(([id, title]) => new Option(title, id)));
      specialField.style.display = states ? "flex" : "none";
      specialStart = null;
      specialWeapon = weapon;
    }
    const otherPose = aim.checked ? "unaimed" : "aimed";
    copyHands.textContent = `Copy hands to ${otherPose}`;
    copyHandsAndGun.textContent = `Copy hands + ${weapon === "shield" ? "pistol and shield" : "gun"} to ${otherPose}`;
    const preset = shown();
    const hand = target === "left" || target === "right";
    const elbow = target === "leftElbow" || target === "rightElbow";
    pinField.style.display = hand && !offsetMode ? "flex" : "none";
    // Third-person presets store the body attachment as the explicit override.
    const pinned = Boolean(current()?.pinned);
    pin.checked = hand && (firstPerson ? pinned : !pinned);
    for (const { input, slider, caption, row, axis, kind, index } of controls) {
      row.hidden = offsetMode ? false : elbow ? kind !== "rotation" || index > 1 : kind === "position" && !hand && target !== "gun" && target !== "shield";
      row.style.display = row.hidden ? "none" : "grid";
      const label = offsetMode ? `${kind === "position" ? "Offset" : "Wrist"} change ${axis} (${kind === "position" ? "m" : "°"})` : elbow ? (index === 0 ? "Elbow swivel (°)" : "Elbow bend (°)") : kind === "position"
        ? `${pinned ? (firstPerson ? "Gun" : "Body") : "Offset"} ${axis} (m)`
        : `${hand ? "Wrist" : "Rotation"} ${axis} (°)`;
      if (kind === "position") {
        const limit = offsetMode ? 0.3 : hand ? 1.25 : 0.5;
        input.min = slider.min = String(-limit);
        input.max = slider.max = String(limit);
      }
      caption.textContent = label;
      input.setAttribute("aria-label", label);
      slider.setAttribute("aria-label", `${label} slider`);
      input.value = slider.value = String(preset?.[kind][index] ?? 0);
    }
    for (const option of destination.options) {
      option.disabled = option.value === weapon || (option.value !== "all" && !!special.value
        && !GUNBLADE_STATES[option.value as WeaponId]?.some(([state]) => state === special.value));
    }
    if (destination.selectedOptions[0]?.disabled) destination.value = "all";
  };
  offsetToggle.onchange = () => { offsetMode = offsetToggle.checked; refresh(); };
  weapons.onchange = () => { weapon = weapons.value as WeaponId; selectWeapon(weapon); refresh(); };
  targets.onchange = () => { target = targets.value as AdjustmentTarget; refresh(); };
  aim.onchange = refresh;
  pin.onchange = () => {
    if (target !== "left" && target !== "right") return;
    if (firstPerson) {
      const connection = captureHand(target, pin.checked);
      if (connection) {
        remember();
        (presets()[weapon] ??= {})[target] = connection;
        save();
      }
      refresh();
      return;
    }
    const pinToBody = !pin.checked;
    const position = handPosition(target, pinToBody);
    if (position) {
      const prior = current();
      remember();
      const entry = presets()[weapon] ??= {};
      const connection = prior?.rotationSpace && captureHand(target, pinToBody);
      entry[target] = connection || { position, rotation: prior?.rotation ?? [0, 0, 0], ...(pinToBody ? { pinned: true } : {}) };
      save();
    }
    refresh();
  };

  const button = (label: string, click: () => void) => {
    const el = document.createElement("button");
    el.type = "button";
    el.textContent = label;
    el.style.margin = "8px 6px 0 0";
    el.onclick = click;
    panel.append(el);
    return el;
  };
  const undo = () => {
    const previous = history.pop();
    if (!previous) return;
    poses = previous.poses;
    offsets = previous.offsets;
    if (!firstPerson) setOffsetOverride(offsets);
    undoButton.disabled = history.length === 0;
    save();
    refresh();
    status.textContent = "Undid the last adjustment.";
  };
  const undoButton = button("Undo", undo);
  undoButton.disabled = true;
  window.addEventListener("keydown", (event) => {
    if ((!event.ctrlKey && !event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== "z") return;
    event.preventDefault();
    event.stopPropagation();
    undo();
  }, { capture: true, signal: pointerEvents.signal });
  button("Reset adjustment", () => {
    if (offsetMode) {
      const k = offsetKeys();
      const parts = k ? offsets[k.base]?.[weapon]?.[k.detail] as Record<string, OffsetDelta> | undefined : undefined;
      if (!k || !parts?.[target]) return;
      remember();
      delete parts[target];
      setOffsetOverride(offsets);
      save();
      refresh();
      return;
    }
    if (!entries(poseName(), special.value)[weapon]?.[target]) return;
    remember();
    const active = presets();
    delete active[weapon]?.[target];
    if (!Object.keys(active[weapon] ?? {}).length) delete active[weapon];
    save();
    refresh();
  });
  button("Export grips", () => {
    const file = new Blob([JSON.stringify({ version: 5, ...(firstPerson ? { view: "first-person" } : {}), poses }, null, 2) + "\n"], { type: "application/json" });
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = firstPerson ? "yeetpowder-first-person-grips.json" : "yeetpowder-third-person-grips.json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  if (!firstPerson) button("Export offsets", () => {
    const file = new Blob([JSON.stringify({ version: 1, operators: offsets }, null, 1) + "\n"], { type: "application/json" });
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = "operator-grip-offsets.json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  const copyScope = select("Copy", firstPerson ? ["selected", "all"] as const : ["selected", "feet", "stance", "all"] as const, (scope) => ({
    selected: "Selected adjustment",
    feet: "Both feet",
    stance: "Feet, torso and head",
    all: "All edited parts",
  })[scope]);
  const destination = select("Copy to", ["all", ...TUNING.weaponOrder], (id) => (
    id === "all" ? "All other weapons" : TUNING.weapons[id].name
  ));
  const status = document.createElement("div");
  status.setAttribute("role", "status");
  status.style.marginTop = "6px";
  const copyToOtherPose = (includeGun: boolean) => {
    const source = adjustment(weapon);
    const connections: GripConnections = {
      right: firstPerson ? structuredClone(source?.right ?? { position: [0, 0, 0], rotation: [0, 0, 0] }) : captureHand("right", false),
      left: firstPerson ? structuredClone(source?.left ?? { position: [0, 0, 0], rotation: [0, 0, 0] }) : captureHand("left", false),
    };
    if (!connections.right && !connections.left) {
      status.textContent = "No hands are gripping this weapon in the preview.";
      return;
    }
    remember();
    const other = entries(aim.checked ? "ready" : "aimed", special.value, true);
    const pose = other[weapon] ??= {};
    if (connections.right) pose.right = connections.right;
    if (connections.left) pose.left = connections.left;
    if (includeGun) {
      for (const part of ["gun", "shield"] as const) {
        const edit = source?.[part];
        if (edit) pose[part] = structuredClone(edit);
        else delete pose[part];
      }
    }
    save();
    status.textContent = `Copied grip connections to the ${aim.checked ? "unaimed" : "aimed"} pose.`;
  };
  const copyHands = button("Copy hands to aimed", () => copyToOtherPose(false));
  const copyHandsAndGun = button("Copy hands + gun to aimed", () => copyToOtherPose(true));
  // The other view's hands on this gun, in this stance and gunblade state, measured on the gun model and solved into
  // this view's offsets (gripTransfer.ts): a starting point to touch up, not an exact copy.
  const otherView = firstPerson ? "third person" : "first person";
  const crossButton = crossView && button(`Copy hands from ${otherView}`, () => {
    const want = { weapon, stance: poseName(), state: special.value };
    crossButton!.disabled = true;
    status.textContent = `Measuring the ${otherView} hands...`;
    void crossView(want).then((result) => {
      crossButton!.disabled = false;
      if (typeof result === "string") { status.textContent = result; return; }
      if (want.weapon !== weapon || want.stance !== poseName() || want.state !== special.value) {
        status.textContent = "The weapon or pose changed while measuring: try again.";
        return;
      }
      remember();
      const pose = presets()[weapon] ??= {};
      if (result.right) pose.right = result.right;
      if (result.left) pose.left = result.left;
      save();
      refresh();
      status.textContent = `Copied the ${otherView} hands${result.left ? "" : " (right hand only: no left hand on this gun)"}.`;
    });
  });
  button("Copy adjustments", () => {
    const parts: AdjustmentTarget[] = copyScope.value === "feet" ? ["leftFoot", "rightFoot"]
      : copyScope.value === "stance" ? ["leftFoot", "rightFoot", "torso", "head"]
      : copyScope.value === "all" ? adjustable : [target];
    if (parts.length === 1 && parts[0] === "shield") {
      status.textContent = "Only Yeet Shield has a shield adjustment.";
      return;
    }
    const active = entries(poseName(), special.value);
    const source = active[weapon];
    const edits = parts.flatMap((part) => part !== "shield" && source?.[part] ? [[part, source[part]] as const] : []);
    if (!edits.length) {
      status.textContent = "No saved adjustments to copy.";
      return;
    }
    const selected = destination.value;
    const recipients = TUNING.weaponOrder.filter((id) => id !== weapon && (selected === "all" || selected === id)
      && (!special.value || GUNBLADE_STATES[id]?.some(([state]) => state === special.value)));
    const changed = recipients.filter((id) => edits.some(([part, edit]) => (
      JSON.stringify(active[id]?.[part]) !== JSON.stringify(edit)
    )));
    if (changed.length) {
      remember();
      for (const id of changed) {
        const preset = active[id] ??= {};
        for (const [part, edit] of edits) preset[part] = structuredClone(edit);
      }
      save();
    }
    status.textContent = changed.length ? `Copied to ${changed.length} ${changed.length === 1 ? "weapon" : "weapons"}.` : "The selected weapons already match.";
  });
  const importFile = document.createElement("input");
  importFile.type = "file";
  importFile.accept = ".json,application/json";
  importFile.style.maxWidth = "100%";
  importFile.style.minWidth = "0";
  field("Import JSON", importFile);
  const importPoses = async (selectedOnly: boolean) => {
    const file = importFile.files?.[0];
    if (!file) {
      status.textContent = "Choose a grip JSON file first.";
      return;
    }
    const selectedWeapon = weapon;
    const selectedPose = poseName();
    const selectedState = special.value;
    try {
      const data = JSON.parse(await file.text());
      if (firstPerson !== (data?.view === "first-person")) {
        status.textContent = "Choose a grip file for this view.";
        return;
      }
      const shared = readGripPresets(data?.weapons);
      const incoming: EditorPresets = data?.version === 4 || data?.version === 5
        ? readEditorPresets(data.poses)
        : { ready: shared, aimed: structuredClone(shared) };
      if (firstPerson && data?.version !== 5) migrateFirstPersonShield(incoming);
      const selected = (selectedState ? incoming.special?.[selectedState] : incoming)?.[selectedPose][selectedWeapon];
      const count = [incoming, ...Object.values(incoming.special ?? {})].reduce(
        (sum, bucket) => sum + Object.keys(bucket.ready).length + Object.keys(bucket.aimed).length, 0,
      );
      if (selectedOnly ? !selected : !count) {
        status.textContent = selectedOnly ? "This file has no adjustments for the selected weapon and pose." : "This file has no recognized grip adjustments.";
        return;
      }
      remember();
      if (selectedOnly && selected) {
        const bucket = entries(selectedPose, selectedState, true);
        bucket[selectedWeapon] = { ...bucket[selectedWeapon], ...selected };
      } else {
        poses = incoming;
      }
      save();
      refresh();
      status.textContent = selectedOnly
        ? `Loaded ${TUNING.weapons[selectedWeapon].name} (${selectedPose}).`
        : `Loaded ${count} weapon poses.`;
    } catch {
      status.textContent = "Could not read that grip JSON file.";
    }
  };
  button("Load base file", () => { void importPoses(false); });
  button("Load selected pose", () => { void importPoses(true); });
  panel.append(status);
  // The skin arrives after the operator is picked (and changes with the model detail): keep the note and sliders on it.
  let contextKey = "";
  const syncContext = () => {
    if (firstPerson || !offsetContext) return;
    const c = offsetContext();
    const key = c ? `${c.operator}|${c.detail}` : "";
    if (key === contextKey) return;
    contextKey = key;
    offsetNote.textContent = c ? `Offsets are for ${c.operator} · ${c.detail === "hd" ? "HD" : "Standard"} · ${TUNING.weapons[weapon].name}.` : "Waiting for the operator's skin...";
    if (offsetMode) refresh();
  };
  refresh();
  host.append(panel);
  return {
    setWeapon(id: WeaponId) { if (weapon !== id) { weapon = id; refresh(); } },
    adjustment(id: WeaponId) { syncContext(); return adjustment(id) ?? null; },
    angle: () => angles.valueAsNumber * Math.PI / 180,
    elevation: () => elevation * Math.PI / 180,
    distance: () => distance.valueAsNumber,
    aiming: () => aim.checked,
    adjustingShieldPistol: () => weapon === "shield" && target === "gun",
    animating: () => animation.checked,
    /** The gunblade state being edited ("" = normal), for views that pose it themselves (the first-person viewmodel). */
    specialState: () => special.value,
    specialPose(time: number): Partial<PoseInput> {
      const start = specialStart ??= time;
      const phase = (duration: number) => animation.checked
        ? Math.min(0.999, ((time - start) % (duration + 0.25)) / duration) : 0.4;
      switch (special.value) {
        case "hook": return { hook: true };
        case "reap": return { hook: true, flip: phase(0.7), onGround: false };
        case "stance": return { stance: true };
        case "dash": return { stance: true, speed: animation.checked ? 6 : 0 };
        case "raise": return { aim: 1 };
        case "slash": return { slash: phase(0.4) };
        case "ultra": return { slash: phase(0.2) };
        case "grenade": return { slash: phase(0.4), aim: 1 };
        default: return {};
      }
    },
    dispose() {
      pointerEvents.abort();
      if (drag && canvas.hasPointerCapture(drag.id)) canvas.releasePointerCapture(drag.id);
      canvas.style.touchAction = touchAction;
      canvas.style.cursor = cursor;
      panel.remove();
    },
  };
}
