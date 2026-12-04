// ---------------------------------------------------------------------------
// cheapShading.ts
// Purpose : TV tier (core/quality.ts): every MeshStandardMaterial / MeshPhysicalMaterial shades with the Lambert
//           program instead of physically based lighting, roughly 2-3x cheaper per pixel on stick GPUs.
// Usage   : useCheapShading() once, before the first frame compiles any program.
// Notes   : the materials stay Standard objects, so code that tints, flashes or fades them keeps working; only the
//           GLSL three.js compiles for them changes. Roughness, metalness and env maps are ignored (Lambert has none).
// ---------------------------------------------------------------------------
import * as THREE from "three";

let applied = false;

export function useCheapShading(): void {
  if (applied) return;
  applied = true;
  const lambert = THREE.ShaderLib.lambert;
  for (const id of ["standard", "physical"] as const) {
    const lib = THREE.ShaderLib[id];
    // the materials still carry their STANDARD / PHYSICAL defines, which switch on PBR code in shared chunks
    // (and the physical feature flags, e.g. clearcoat on the industrial machines, which Lambert has no inputs for)
    const undef = ["STANDARD", "PHYSICAL", "USE_CLEARCOAT", "USE_IRIDESCENCE", "USE_SHEEN", "USE_ANISOTROPY",
      "USE_TRANSMISSION", "USE_DISPERSION", "USE_SPECULAR"].map((d) => `#undef ${d}\n`).join("");
    lib.vertexShader = undef + lambert.vertexShader;
    lib.fragmentShader = undef + lambert.fragmentShader;
    // Lambert's env-map chunk reads these; physical's uniform set lacks them
    lib.uniforms = THREE.UniformsUtils.merge([lambert.uniforms, lib.uniforms]);
  }
}

// ---------------------------------------------------------------------------
// End of cheapShading.ts
// ---------------------------------------------------------------------------
