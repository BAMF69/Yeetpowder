import type * as THREE from "three";
import { sharedModelLoader as modelLoader } from "../modelLoader";
import { baseOf, OPERATOR_MODELS, type BaseOperatorId, type OperatorId } from "../../net/profile";
import { OPENGAME } from "../../core/buildTarget";
import { Log } from "../../core/log";

let enabled = false;
const pending = new Map<string, Promise<THREE.Object3D | null>>();
/** Set at world load, including subsequent worlds opened with ?noart. */
export function enableOperatorArt(value: boolean): void { enabled = value; }
export function operatorArtEnabled(): boolean { return enabled; }

/**
 * HD remeshes on the same donor skeleton (tools/hd_rig_transfer.py, docs/HD_OPERATOR_HANDOFF.md). Only operators
 * whose transfer passed review are listed; the rest stay low-res at every distance. Vanguard ("navy") is the
 * original Tactical (operative.glb). Every kit of an operator shares its files.
 */
export const HD_OPERATOR_FILES: Partial<Record<BaseOperatorId, string>> = {
  navy: "operative.glb",
  "alien-t-pose": "alien-t-pose.glb",
  ninja: "ninja.glb",
  "samurai-titan": "samurai-titan.glb",
  "samurai-warrior": "samurai-warrior.glb",
  "shadow-vanguard": "shadow-vanguard.glb",
  "tactical-operator": "tactical-operator.glb",
  "tactical-shadow-4000": "tactical-shadow-4000.glb",
};
/** Modelled with straight fingers and no finger bones: first person curls their support hand (fingerCurl.ts). */
export const FLAT_HANDS: ReadonlySet<BaseOperatorId> = new Set<BaseOperatorId>(["alien-t-pose", "ninja", "samurai-titan", "tactical-shadow-4000"]);
export function hasHdOperator(id: OperatorId): boolean { return HD_OPERATOR_FILES[baseOf(id)] !== undefined; }

function fileFor(id: OperatorId, hd: boolean): string {
  let base = baseOf(id);
  if (OPENGAME) {
    // The OpenGame build ships only the HD models where an operator has one (BAMF69, 2026-12-13: HD is what the Meshy
    // track judges, and the build must stay under 50 MB), so every tier and distance wears HD there.
    // tools/optimize_assets.mjs DROP_FOR_TARGET drops the standard files.
    hd = true;
  }
  if (hd && HD_OPERATOR_FILES[base]) return `assets/models/operators-hd/${HD_OPERATOR_FILES[base]}`;
  return OPERATOR_MODELS[base] ? `assets/models/operators/${OPERATOR_MODELS[base]}` : "assets/models/meshy/operative.glb";
}

/** The file loadOperatorArt(id) fetches first (prefetch.ts warms it during the title intro). */
export function operatorArtUrl(id: OperatorId): string { return fileFor(id, false); }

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
/** Dev tools (the grip editor): force HD or standard whatever the setting says; null leaves it to the setting. */
let detailOverride: "hd" | "standard" | null = null;
export function setOperatorDetailOverride(value: "hd" | "standard" | null): void { detailOverride = value; }
export function operatorHdAllowed(): boolean { return enabled && (detailOverride ? detailOverride === "hd" : hdSource()); }
