// ---------------------------------------------------------------------------
// scopeMount.test.ts
// Purpose : The scope mount file reader drops malformed entries, and applying a mount is an offset from the model's
//           own scope placement (applied twice it does not stack).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-30
// ---------------------------------------------------------------------------
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { applyScopeMount, readMount, readScopeMounts, SCOPE_MOUNTS } from "../src/game/yeet/scopeMount";

function gun() {
  const root = new THREE.Group();
  const scope = new THREE.Object3D();
  scope.name = "scope";
  scope.position.set(0.344, 0.043, 0);
  root.add(scope);
  return { root, scope };
}

describe("scope mounts", () => {
  it("reads well-formed mounts and drops the rest", () => {
    const m = readScopeMounts({ reaper: { position: [0, 0.1, 0], rotation: [45, 0, 0] }, bad: { position: [1, 2], rotation: [0, 0, 0] }, worse: 3 });
    expect(Object.keys(m)).toEqual(["reaper"]);
    expect(readScopeMounts(null)).toEqual({});
  });

  it("ships a mount for the reaper", () => {
    expect(SCOPE_MOUNTS.reaper).toBeDefined();
  });

  it("offsets from the model's placement without stacking", () => {
    const { root, scope } = gun();
    const mount = { position: [0.01, 0.02, 0.03] as [number, number, number], rotation: [45, 0, 0] as [number, number, number] };
    applyScopeMount(root, mount);
    applyScopeMount(root, mount);
    expect(scope.position.x).toBeCloseTo(0.354);
    expect(scope.position.y).toBeCloseTo(0.063);
    expect(scope.position.z).toBeCloseTo(0.03);
    expect(readMount(scope)).toEqual(mount);
  });

  it("is a no-op on a model without a scope node", () => {
    expect(applyScopeMount(new THREE.Group())).toBeNull();
  });
});
