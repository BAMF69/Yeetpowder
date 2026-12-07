import type * as THREE from "three";
import { sharedModelLoader as modelLoader } from "../modelLoader";
import { OPERATOR_MODELS, type OperatorId } from "../../net/profile";
import { Log } from "../../core/log";

let enabled = false;
const pending = new Map<string, Promise<THREE.Object3D | null>>();
/** Set at world load, including subsequent worlds opened with ?noart. */
export function enableOperatorArt(value: boolean): void { enabled = value; }
export function operatorArtEnabled(): boolean { return enabled; }

/**
 * HD remeshes on the same donor skeleton (tools/hd_rig_transfer.py, docs/HD_OPERATOR_HANDOFF.md). Only operators
 * whose transfer passed review are listed; the rest stay low-res at every distance. The four legacy colours share
 * the original Tactical (operative.glb), so they share its HD file too.
 */
export const HD_OPERATOR_FILES: Partial<Record<OperatorId, string>> = {
  navy: "operative.glb", ember: "operative.glb", mint: "operative.glb", violet: "operative.glb",
  "alien-t-pose": "alien-t-pose.glb",
  ninja: "ninja.glb",
  "samurai-warrior": "samurai-warrior.glb",
  "shadow-vanguard": "shadow-vanguard.glb",
  "tactical-operator": "tactical-operator.glb",
  "tactical-shadow-4000": "tactical-shadow-4000.glb",
};
export function hasHdOperator(id: OperatorId): boolean { return HD_OPERATOR_FILES[id] !== undefined; }

function fileFor(id: OperatorId, hd: boolean): string {
  if (hd && HD_OPERATOR_FILES[id]) return `assets/models/operators-hd/${HD_OPERATOR_FILES[id]}`;
  return OPERATOR_MODELS[id] ? `assets/models/operators/${OPERATOR_MODELS[id]}` : "assets/models/meshy/operative.glb";
}

/** One download per chosen model, shared by every clone. Failures resolve null: the caller keeps what it wears. */
export function loadOperatorArt(id: OperatorId, hd = false): Promise<THREE.Object3D | null> {
  if (!enabled) return Promise.resolve(null);
  const file = fileFor(id, hd);
  let request = pending.get(file);
  if (!request) {
    request = modelLoader().loadAsync(file).then(gltf => gltf.scene).catch(error => {
      Log.warn("art", `Operator ${id}${hd ? " (HD)" : ""} unavailable; fallback stays (${String(error)})`);
      return null;
    });
    pending.set(file, request);
  }
  return request;
}

/** Whether HD may load right now; main.ts wires it to the Display setting and the render tier (core/operatorDetail). */
let hdSource: () => boolean = () => false;
export function setOperatorHdSource(fn: () => boolean): void { hdSource = fn; }
export function operatorHdAllowed(): boolean {
  const o = editorDetail();
  return enabled && (o ? o === "hd" : hdSource());
}

/**
 * Dev tools only (grip editors, Animation Lab): force HD or standard operator models over the game setting, saved in
 * this browser so every workspace tab agrees. "" follows the game setting. The game's own menus never write it.
 */
export type EditorDetail = "" | "hd" | "standard";
const EDITOR_DETAIL_KEY = "yeetpowder.editor.operatorDetail";
export function editorDetail(): EditorDetail {
  try { const v = localStorage.getItem(EDITOR_DETAIL_KEY); return v === "hd" || v === "standard" ? v : ""; } catch { return ""; }
}
export function setEditorDetail(v: EditorDetail): void {
  try { if (v) localStorage.setItem(EDITOR_DETAIL_KEY, v); else localStorage.removeItem(EDITOR_DETAIL_KEY); } catch { /* storage off */ }
}
