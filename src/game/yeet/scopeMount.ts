// ---------------------------------------------------------------------------
// scopeMount.ts
// Purpose : Where a weapon's separate "scope" node sits: an offset from where the model has it, from
//           data/yeet/scope-mounts.json (written by the Scope Editor, scope-editor.html, dev server only).
// Usage   : applyScopeMount(scene, SCOPE_MOUNTS.reaper)  once on the loaded glTF scene (clones inherit it)
// Notes   : Meshy model space, before the game turns and fits the gun (meshyArt.ts): +x toward the stock (the muzzle is
//           -x), +y up, +z the gun's LEFT side. Position in model units (the scythe is 1.9 long), rotation in degrees,
//           Euler XYZ about the scope's own origin (the rail-block top under its middle): x = cant/roll, y = yaw,
//           z = pitch. A zero mount is the scope where Meshy made it. Only reaper_scythe.glb has a scope node so far
//           (tools/reaper_scythe_edit_2026-11-30.py splits it off).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-30
// ---------------------------------------------------------------------------
import * as THREE from "three";
import source from "../../../data/yeet/scope-mounts.json";

export type V3 = [number, number, number];
export interface ScopeMount { position: V3; rotation: V3 }

export const SCOPE_NODE = "scope";
export const ZERO_MOUNT: ScopeMount = { position: [0, 0, 0], rotation: [0, 0, 0] };

const isV3 = (a: unknown): a is V3 => Array.isArray(a) && a.length === 3 && a.every((n) => typeof n === "number" && Number.isFinite(n));

/** The file's mounts by weapon id; anything malformed is dropped (the scope then stays where the model has it). */
export function readScopeMounts(value: unknown): Record<string, ScopeMount> {
  const out: Record<string, ScopeMount> = {};
  if (!value || typeof value !== "object") return out;
  for (const [id, m] of Object.entries(value as Record<string, unknown>)) {
    const v = m as Partial<ScopeMount> | null;
    if (v && isV3(v.position) && isV3(v.rotation)) out[id] = { position: [...v.position], rotation: [...v.rotation] };
  }
  return out;
}

export const SCOPE_MOUNTS = readScopeMounts(source);

/** The model's own scope placement, remembered the first time so a mount is always an offset from it. */
function base(node: THREE.Object3D): THREE.Vector3 {
  const b = node.userData.scopeBase as [number, number, number] | undefined;
  if (b) return new THREE.Vector3(...b);
  node.userData.scopeBase = node.position.toArray();
  return node.position.clone();
}

/** Places the scope node under `root` (no-op without one). Returns the node, or null. */
export function applyScopeMount(root: THREE.Object3D, mount: ScopeMount = ZERO_MOUNT): THREE.Object3D | null {
  const node = root.getObjectByName(SCOPE_NODE);
  if (!node) return null;
  node.position.copy(base(node)).add(new THREE.Vector3(...mount.position));
  node.rotation.set(...(mount.rotation.map(THREE.MathUtils.degToRad) as V3), "XYZ");
  return node;
}

/** The node's current offset as a mount (for the editor after dragging a gizmo). */
export function readMount(node: THREE.Object3D): ScopeMount {
  const r = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d + 0; // + 0 turns -0 into 0 for the file
  const p = node.position.clone().sub(base(node));
  const e = new THREE.Euler().setFromQuaternion(node.quaternion, "XYZ");
  return {
    position: [r(p.x, 4), r(p.y, 4), r(p.z, 4)],
    rotation: [e.x, e.y, e.z].map((a) => r(THREE.MathUtils.radToDeg(a), 2)) as V3,
  };
}
