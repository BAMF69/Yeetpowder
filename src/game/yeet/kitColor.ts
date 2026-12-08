// ---------------------------------------------------------------------------
// kitColor.ts
// Purpose : Dyes an operator model in a kit colour (net/profile.ts KITS) while faces, hands and hair keep their own,
//           so teams read at a glance. (BAMF69, 2026-12-08: Vanguard in its own skin tone, colours for everyone.)
// Usage   : applyKit(material, "ninja~orange")  // on a figure's own material copy; "ninja" restores its colours
// Notes   : One shader patch on the colour map, switched by uniforms, so changing kit recompiles nothing and the
//           hit flash (which tints material.color) still works. A model has one texture and no skin mask, so skin
//           is picked out by hue and brightness; operators with no bare skin are dyed all over. The dye follows the
//           texel's brightness, with a floor so black suits (Ninja, Black Ops) still show their colour.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-08
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { baseOf, KITS, kitOf, type BaseOperatorId, type OperatorId } from "../../net/profile";

/** Operators who show a face or bare arms; the rest are armour, a mask, a shell or (Alien) one green skin. */
export const BARE_SKIN: ReadonlySet<BaseOperatorId> = new Set<BaseOperatorId>([
  "navy", "camo-soldier", "field-survivor-4000", "ninja", "samurai-titan", "samurai-warrior", "soldier", "tactical-shadow-4000",
]);

interface KitUniforms {
  kitOn: { value: number };
  kitSkin: { value: number };
  /** sRGB values, not three's linear ones: the shader dyes in sRGB. */
  kitDark: { value: THREE.Vector3 };
  kitLight: { value: THREE.Vector3 };
}

const srgb = (hex: string, out: THREE.Vector3) => {
  const n = parseInt(hex.slice(1), 16);
  return out.set((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

const DECLARE = `
uniform float kitOn;
uniform float kitSkin;
uniform vec3 kitDark;
uniform vec3 kitLight;
vec3 kitDye(vec3 linearColor) {
  if (kitOn < 0.5) return linearColor;
  vec3 c = pow(max(linearColor, vec3(0.0)), vec3(1.0 / 2.2));
  float hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b));
  float sat = hi > 0.0 ? (hi - lo) / hi : 0.0;
  // warm hues only (red leads, blue trails): degrees from red toward yellow
  float hue = (c.r >= c.g && c.g >= c.b && hi > lo) ? 60.0 * (c.g - c.b) / (hi - lo) : -1.0;
  float skin = step(7.0, hue) * step(hue, 34.0) * smoothstep(0.42, 0.54, hi) * step(0.14, sat) * step(sat, 0.7);
  float hair = step(7.0, hue) * step(hue, 42.0) * step(0.45, sat) * step(hi, 0.36);
  float light = dot(c, vec3(0.299, 0.587, 0.114));
  vec3 dyed = mix(kitDark, kitLight, smoothstep(0.3, 0.75, light)) * (0.42 + light * 0.95);
  return mix(pow(clamp(dyed, 0.0, 1.0), vec3(2.2)), linearColor, kitSkin * max(skin, hair));
}
`;

const MAP_FRAGMENT = `
#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D( map, vMapUv );
  sampledDiffuseColor.rgb = kitDye( sampledDiffuseColor.rgb );
  diffuseColor *= sampledDiffuseColor;
#endif
`;

/** The patched materials. Not userData: clone() copies that but not the shader patch, so a clone needs its own. */
const patched = new WeakMap<THREE.Material, KitUniforms>();

/** Wear this operator's kit colour on a material that belongs to one figure (its own clone). */
export function applyKit(material: THREE.Material, id: OperatorId): void {
  const kit = kitOf(id);
  let u = patched.get(material);
  if (!u) {
    if (!kit) return; // its own colours: leave the material untouched
    const uniforms: KitUniforms = u = {
      kitOn: { value: 0 }, kitSkin: { value: 0 }, kitDark: { value: new THREE.Vector3() }, kitLight: { value: new THREE.Vector3() },
    };
    patched.set(material, uniforms);
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${DECLARE}`)
        .replace("#include <map_fragment>", MAP_FRAGMENT);
    };
    material.customProgramCacheKey = () => "yeet-kit-v1";
    material.needsUpdate = true;
  }
  u.kitOn.value = kit ? 1 : 0;
  u.kitSkin.value = BARE_SKIN.has(baseOf(id)) ? 1 : 0;
  if (kit) {
    srgb(KITS[kit].color, u.kitDark.value);
    srgb(KITS[kit].light, u.kitLight.value);
  }
}

/** Whether the material is dyed now (tests). */
export const kitWorn = (material: THREE.Material): boolean => patched.get(material)?.kitOn.value === 1;

// ---------------------------------------------------------------------------
// End of kitColor.ts
// ---------------------------------------------------------------------------
