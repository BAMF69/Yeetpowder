// ---------------------------------------------------------------------------
// kitColor.ts
// Purpose : Dyes an operator model in a kit colour (net/profile.ts KITS) while faces, hands and hair keep their own,
//           so teams read at a glance. (BAMF69, 2026-12-08: Vanguard in its own skin tone, colours for everyone.)
// Usage   : applyKit(material, "ninja~orange")  // on a figure's own material copy; "ninja" restores it
// Notes   : One shader patch on the colour map, switched by uniforms, so changing kit recompiles nothing and the
//           hit flash (which tints material.color) still works. A model has one texture and no skin mask, so skin
//           is picked out by hue and brightness; operators with no bare skin are tinted all over. The kit colour is
//           multiplied over the texture, as the old Vanguard colourways were, so darks stay dark and each piece
//           keeps its own tone (BAMF69: "more tonality, not just an all-over color"). Own hues are greyed first, or
//           green camo under orange turns to mud, and dark suits are brightened to show it. The Viking also dyes
//           beard, hair and tattoos: its model carries a mask for them in the occlusion slot at strength 0 (red hair,
//           green tattoo, blue skin that keeps its colour), written by tools/art/viking_paint.mjs.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-08
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { baseOf, KITS, kitOf, type BaseOperatorId, type OperatorId } from "../../net/profile";

/** Operators who show a face or bare arms; the rest are armour, a mask, a shell or (Alien) one green skin. */
export const BARE_SKIN: ReadonlySet<BaseOperatorId> = new Set<BaseOperatorId>([
  "navy", "camo-soldier", "field-survivor-4000", "ninja", "samurai-titan", "samurai-warrior", "soldier", "tactical-shadow-4000",
]);

/**
 * How much of a model's own hue is greyed before the tint, and how much it is brightened. Vanguard keeps more of its
 * own (a purple-grey suit under a neutral vest: that difference is its tonality).
 */
const GREY = 0.75;
const GREY_BY: Partial<Record<BaseOperatorId, number>> = { navy: 0.4 };
const LIFT: Partial<Record<BaseOperatorId, number>> = { navy: 6.5, ninja: 2.2, "shadow-vanguard": 2.4, "tactical-shadow-4000": 2.2 };

interface KitUniforms {
  kitOn: { value: number };
  kitSkin: { value: number };
  kitGrey: { value: number };
  kitLift: { value: number };
  kitTint: { value: THREE.Color };
  /** The Viking's beard, hair and tattoos, read from its mask. */
  kitInk: { value: number };
}

const DECLARE = `
uniform float kitOn;
uniform float kitSkin;
uniform float kitGrey;
uniform float kitLift;
uniform vec3 kitTint;
uniform float kitInk;
vec3 kitDye(vec3 linearColor) {
  if (kitOn < 0.5) return linearColor;
  vec3 c = pow(max(linearColor, vec3(0.0)), vec3(1.0 / 2.2));
  float hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b));
  float sat = hi > 0.0 ? (hi - lo) / hi : 0.0;
  // warm hues only (red leads, blue trails): degrees from red toward yellow
  float hue = (c.r >= c.g && c.g >= c.b && hi > lo) ? 60.0 * (c.g - c.b) / (hi - lo) : -1.0;
  float skin = step(7.0, hue) * step(hue, 34.0) * smoothstep(0.42, 0.54, hi) * step(0.14, sat) * step(sat, 0.7);
  float hair = step(7.0, hue) * step(hue, 42.0) * step(0.45, sat) * step(hi, 0.36);
  float luma = dot(linearColor, vec3(0.2126, 0.7152, 0.0722));
  vec3 dyed = mix(linearColor, vec3(luma), kitGrey) * kitTint * kitLift;
#ifdef USE_AOMAP
  if (kitInk > 0.5) {
    vec3 part = texture2D(aoMap, vAoMapUv).rgb; // hair, tattoo, skin
    vec3 paint = pow(kitTint, vec3(1.5 / 2.2)); // a stronger shade than the cloth tint: hair is bright
    float tone = dot(c, vec3(0.299, 0.587, 0.114));
    vec3 hairDye = pow(clamp(paint * (tone / 0.46), 0.0, 1.0), vec3(2.2));
    vec3 inkDye = pow(clamp(paint * (0.35 + tone * 1.7), 0.0, 1.0), vec3(2.2));
    float rest = max(0.0, 1.0 - part.r - part.g - part.b);
    return hairDye * part.r + inkDye * part.g + linearColor * part.b + min(dyed, vec3(1.0)) * rest;
  }
#endif
  return mix(min(dyed, vec3(1.0)), linearColor, kitSkin * max(skin, hair));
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

/**
 * Wear this operator's kit colour on a material that belongs to one figure (its own clone).
 */
export function applyKit(material: THREE.Material, id: OperatorId): void {
  const kit = kitOf(id);
  let u = patched.get(material);
  if (!u) {
    if (!kit) return; // its own colours: leave the material untouched
    const uniforms: KitUniforms = u = {
      kitOn: { value: 0 }, kitSkin: { value: 0 }, kitGrey: { value: 0 }, kitLift: { value: 1 }, kitTint: { value: new THREE.Color() },
      kitInk: { value: 0 },
    };
    patched.set(material, uniforms);
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader = shader.fragmentShader
        // not after <common>: the Viking's mask sampler is only declared by this later chunk
        .replace("#include <aomap_pars_fragment>", `#include <aomap_pars_fragment>\n${DECLARE}`)
        .replace("#include <map_fragment>", MAP_FRAGMENT);
    };
    material.customProgramCacheKey = () => "yeet-kit-v3";
    material.needsUpdate = true;
  }
  u.kitOn.value = kit ? 1 : 0;
  const base = baseOf(id);
  u.kitSkin.value = BARE_SKIN.has(base) ? 1 : 0;
  u.kitGrey.value = GREY_BY[base] ?? GREY;
  u.kitInk.value = base === "samurai-titan" ? 1 : 0;
  u.kitLift.value = LIFT[base] ?? 1;
  if (kit) u.kitTint.value.set(KITS[kit].color); // three converts the hex to linear, as the texture is
}

/** Whether the material is dyed now (tests). */
export const kitWorn = (material: THREE.Material): boolean => patched.get(material)?.kitOn.value === 1;

// ---------------------------------------------------------------------------
// End of kitColor.ts
// ---------------------------------------------------------------------------
