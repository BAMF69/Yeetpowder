// ---------------------------------------------------------------------------
// scenery.ts
// Purpose : The reviewed scenery models as data: where each file lives, its measured bounds, and the simple
//           gameplay colliders that stand in for its visual mesh. A placement (model, position, quarter turn,
//           uniform scale, optional vertical stack) expands into AABB boxes the sim, bots and renderer all share.
// Usage   : const boxes = sceneryBoxes(place("container", 4, 0, 10, 3.1, 1));   sceneryFor("junkyard-party")
// Notes   : No three import. Bounds and collider boxes are in the model's own units, measured from its vertices
//           (tools/prepare_scenery.py stages the files; docs/licenses/scenery-sources.json records provenance).
//           Colliders follow what you would stand on or hide behind, not every spike: crane jibs, palm crowns,
//           forklift forks and scaffold rails are drawn but not solid. Quarter turns only, so a collider stays an
//           exact AABB. Heights avoid the band a jump cannot clear but a bot would try to hop (layouts check it).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5); collider catalog for the 2026-11-26 level pass.
// ---------------------------------------------------------------------------
import { box, type Box, type ExplosiveKind } from "./arena";
import type { Vec3 } from "./vec";

/** One collider in model units: [minX, minY, minZ, maxX, maxY, maxZ]. */
export type ColliderSpec = readonly [number, number, number, number, number, number];
export interface SceneryArt {
  /** Under public/assets/models/scenery/, without .glb. */
  file: string;
  /** Model-space bounds (min corner, size), measured from the file's vertices. */
  min: readonly [number, number, number];
  size: readonly [number, number, number];
  /** Model-space colliders; none means the model is decoration only. */
  colliders: readonly ColliderSpec[];
  /** Idle animation clip that may play when the placement is not solid (wildlife). */
  idle?: string;
}

/** A collider covering a fraction of the bounds, centred in x/z and standing on the base. */
function fit(min: readonly number[], size: readonly number[], fx: number, fy: number, fz: number): ColliderSpec {
  const cx = min[0] + size[0] / 2, cz = min[2] + size[2] / 2;
  return [cx - size[0] * fx / 2, min[1], cz - size[2] * fz / 2, cx + size[0] * fx / 2, min[1] + size[1] * fy, cz + size[2] * fz / 2];
}
function art(file: string, min: [number, number, number], size: [number, number, number], colliders: "none" | [number, number, number] | ColliderSpec[], idle?: string): SceneryArt {
  const spec = colliders === "none" ? [] : typeof colliders[0] === "number" ? [fit(min, size, ...(colliders as [number, number, number]))] : colliders as ColliderSpec[];
  return { file, min, size, colliders: spec, idle };
}

/**
 * The gantry crane's top structure, which you can land on (BAMF69, 2026-12-12): two end girders along z over the legs and the
 * bridge between them (read off the mesh's vertices above y = 0.12). 19 m up at the scale the junkyard uses.
 */
const GANTRY_TOP: ColliderSpec[] = [
  [-0.5, 0.12, -0.345, -0.4, 0.217, 0.346], [0.4, 0.12, -0.345, 0.5, 0.217, 0.346], [-0.4, 0.14, -0.15, 0.4, 0.2, 0.1],
];
/** The same at the fence: the girders stop at the wall's inner face (z = -0.179 when the hook is 8 m inside it) so no collider crosses the fence. */
const GANTRY_TOP_FENCE: ColliderSpec[] = [
  [-0.5, 0.12, -0.179, -0.4, 0.217, 0.346], [0.4, 0.12, -0.179, 0.5, 0.217, 0.346], [-0.4, 0.14, -0.15, 0.4, 0.2, 0.1],
];
export const SCENERY_ART = {
  // ---- vinish.dev originals (metres) ----
  mixer: art("vinish/industrial/industrial-mixer", [-0.745, 0, -0.843], [1.365, 2.75, 1.529], [0.85, 1, 0.85]),
  conveyor: art("vinish/industrial/belt-conveyor", [-0.375, 0, -1.52], [1.055, 1.124, 3.002], [0.95, 0.9, 1]),
  toilet: art("vinish/industrial/portable-toilet", [-0.62, 0, -0.62], [1.24, 2.795, 1.24], [1, 1, 1]),
  skip: art("vinish/industrial/skip", [-0.982, 0, -1.865], [1.965, 1.365, 3.73], [1, 1, 1]),
  crate: art("vinish/industrial/wooden-crate", [-0.478, 0, -0.478], [0.955, 0.946, 0.955], [1, 1, 1]),
  cementMixer: art("vinish/industrial/cement-mixer", [-0.49, 0, -0.56], [0.98, 1.661, 1.65], [0.8, 1, 0.75]),
  cyclone: art("vinish/industrial/cyclone-dust-collector", [-0.465, 0, -0.465], [1.565, 3.29, 0.945], [0.65, 1, 0.95]),
  fuelCan: art("vinish/industrial/fuel-can", [-0.177, 0, -0.087], [0.355, 0.51, 0.174], "none"),
  compressor: art("vinish/industrial/industrial-air-compressor", [-0.92, 0, -0.3], [1.84, 1.284, 0.6], [1, 0.85, 1]),
  // Lower deck at 2.0 m (a crate hop from the floor); the top deck at 4.0 m is a recoil roost. Ladder/rails open.
  scaffold: art("vinish/industrial/scaffold", [-1.36, 0, -0.975], [3.39, 5.024, 1.95],
    [[-1.33, 0, -0.7, 1.72, 2.02, 0.7], [-1.33, 3.85, -0.7, 1.42, 4.02, 0.7]]),
  siteFence: art("vinish/industrial/site-fence", [-2.085, 0, -0.11], [4.17, 2.1, 0.22], [1, 1, 1.6]),
  steelBeams: art("vinish/industrial/steel-beams", [-0.75, 0, -3], [1.5, 0.85, 6.001], [1, 1, 1]),
  supplyCrate: art("vinish/industrial/supply-crate", [-0.603, 0, -0.214], [1.206, 0.314, 0.437], "none"),
  // Only ever placed as stacks (seven make a 1 m step): a lone pallet would snag feet.
  pallet: art("vinish/industrial/wooden-pallet", [-0.6, 0, -0.4], [1.2, 0.145, 0.8], [1, 1, 1]),
  oilDrum: art("vinish/junkyard/oil-drum", [-0.292, 0, -0.292], [0.585, 0.887, 0.585], [0.95, 1, 0.95]),
  crab: art("vinish/island/crab", [-0.276, 0, -0.141], [0.553, 0.148, 0.472], "none", "Idle"),
  turtle: art("vinish/island/sea-turtle", [-0.938, 0, -0.589], [1.875, 0.29, 1.37], "none", "Swim"),
  // ---- community remeshes (normalised to ~2 units; placements give the real-world scale) ----
  boxTruck: art("community/box-truck", [-0.998, -0.55, -0.425], [1.996, 1.101, 0.851], [0.98, 0.97, 0.96]),
  burnedTruck: art("community/burned-out-truck", [-1, -0.441, -0.369], [1.999, 0.88, 0.749], [[-1, -0.441, -0.35, 1, -0.08, 0.36]]),
  charredCar: art("community/charred-car", [-0.987, -0.31, -0.407], [1.975, 0.609, 0.811], [0.95, 0.98, 0.9]),
  wreckedCar: art("community/wrecked-car", [-0.999, -0.322, -0.445], [1.998, 0.643, 0.895], [0.95, 0.98, 0.9]),
  van: art("community/rusty-van", [-0.992, -0.385, -0.445], [1.987, 0.764, 0.893], [0.97, 0.95, 0.92]),
  // Lower layer is a 0.89 m ledge at scale 2.4, the top layer a further hop: a two-step climb.
  carPile: art("community/rusty-car-stack", [-0.986, -0.419, -0.739], [1.967, 0.826, 1.533],
    [[-0.95, -0.419, -0.7, 0.92, -0.05, 0.76], [-0.6, -0.05, -0.44, 0.72, 0.35, 0.7]]),
  // Body and driver cage are solid; the forks lie flat at ground level and stay open.
  forklift: art("community/forklift-3000", [-0.999, -0.586, -0.414], [1.998, 1.169, 0.83],
    [[-0.38, -0.586, -0.4, 1, 0.06, 0.4], [-0.34, 0.06, -0.33, 0.71, 0.58, 0.33]]),
  fuelDrum: art("community/fuel-drum", [-0.633, -0.998, -0.637], [1.269, 1.995, 1.277], [0.95, 1, 0.95]),
  pressureTank: art("community/pressurized-tank", [-0.249, 0, -0.249], [0.498, 1, 0.498], [1, 1, 1]),
  container: art("community/shipping-container-2000", [-0.998, -0.42, -0.395], [1.978, 0.839, 0.79], [1, 1, 1]),
  // Tracks and cab only: the lattice mast and jib are drawn over the play space, high and see-through.
  crane: art("community/yellow-crane-6000", [-0.997, -0.725, -0.251], [1.997, 1.448, 0.503],
    [[0.16, -0.725, -0.25, 1, -0.51, 0.25], [0.47, -0.51, -0.15, 0.88, -0.3, 0.15]]),
  boulder: art("community/granite-boulder", [-0.988, -0.5, -0.915], [1.972, 0.988, 1.828], [0.82, 0.88, 0.8]),
  seaStack: art("community/sea-stack", [-0.992, -0.656, -0.907], [1.988, 1.313, 1.815], [0.62, 0.92, 0.6]),
  leaningPalm: art("community/leaning-palm", [-0.516, -0.995, -0.529], [1.014, 1.958, 1.036], "none"),
  stylizedPalm: art("community/stylized-palm", [-0.72, -0.999, -0.691], [1.415, 1.999, 1.393], [0.14, 0.62, 0.14]),
  // ---- 2026-12-06 community additions (CC0 Meshy community, remeshed): landmarks, distant scenery, locker rows ----
  brazier: art("community/stone-brazier", [-0.998, -0.587, -0.995], [1.988, 1.131, 1.979], "none"),
  aqueduct: art("community/roman-aqueduct", [-0.95, -0.172, -0.064], [1.898, 0.341, 0.122], "none"),
  // A full-height row against a wall: 1.9 m at scale 1, clearly a wall, never a hop.
  locker: art("community/metal-locker", [-0.455, -0.953, -0.197], [0.909, 1.905, 0.391], [1, 1, 1]),
  scrapPile: art("community/scrap-pile", [-0.986, -0.3, -0.931], [1.928, 0.621, 1.827], "none"),
  seagull: art("community/seagull", [-0.947, -0.252, -0.391], [1.893, 0.499, 0.784], "none"),
  chimneyFactory: art("community/chimney-factory", [-0.952, -0.879, -0.945], [1.902, 1.756, 1.889], "none"),
  // ---- 2026-12-13 Industrial Yard batch (BAMF69, A-0063): plants, furnaces, tanks and steel pieces; beyond the walls they are drawn only,
  //      the tank farms, kilns, roaster plant and walkway deck are solid where the yard and hall place them (sceneryIndustrial.ts) ----
  blastFurnace: art("community/blast-furnace", [-0.508, -0.952, -0.66], [1.006, 1.897, 1.323], "none"),
  brickKiln: art("community/brick-kiln-furnace", [-0.591, -0.946, -0.541], [1.176, 1.9, 1.048], [0.9, 1, 0.9]),
  breweryTanks: art("community/brewery-tanks", [-0.954, -0.616, -0.268], [1.901, 1.271, 0.53], [0.97, 1, 0.95]),
  acidRoaster: art("community/acid-roaster-plant", [-0.949, -0.524, -0.425], [1.901, 1.05, 0.85], [0.9, 1, 0.85]),
  industrialFactory: art("community/industrial-factory", [-0.944, -0.774, -0.931], [1.894, 1.477, 1.879], "none"),
  kilnPlant: art("community/kiln-plant", [-0.782, -0.484, -0.949], [1.569, 0.959, 1.898], "none"),
  rustboundHoist: art("community/rustbound-hoist", [-0.951, -0.443, -0.112], [1.902, 0.882, 0.224], "none"),
  foundryComplex: art("community/foundry-complex", [-0.952, -0.506, -0.85], [1.905, 0.99, 1.692], "none"),
  outpostPlatform: art("community/outpost-platform", [-0.953, -0.59, -0.75], [1.93, 1.205, 1.493], "none"),
  // the deck is the one solid part (read off the mesh: vertices at y 0.22-0.26); the legs and rails are drawn only, so you can land on it and walk under it
  industrialWalkway: art("community/industrial-walkway", [-0.938, -0.486, -0.231], [1.887, 0.978, 0.462], [[-0.935, 0.22, -0.213, 0.93, 0.26, 0.217]]),
  // The gateways' two legs are solid posts (read off the mesh: x beyond +-0.85, 0.23 deep); the beam and braces are drawn only. The end gateways of
  // a row keep only their outer leg solid, because the next gateway's leg stands against the inner one (sceneryLandmarks.ts).
  trussGateway: art("community/truss-gateway", [-0.951, -0.442, -0.116], [1.902, 0.885, 0.232], [[-0.951, -0.442, -0.116, -0.85, 0.443, 0.116], [0.85, -0.442, -0.116, 0.951, 0.443, 0.116]]),
  trussGatewayPlusLeg: art("community/truss-gateway", [-0.951, -0.442, -0.116], [1.902, 0.885, 0.232], [[0.85, -0.442, -0.116, 0.951, 0.443, 0.116]]),
  trussGatewayMinusLeg: art("community/truss-gateway", [-0.951, -0.442, -0.116], [1.902, 0.885, 0.232], [[-0.951, -0.442, -0.116, -0.85, 0.443, 0.116]]),
  rustyWatchtower: art("community/rusty-watchtower", [-0.341, -0.953, -0.272], [0.691, 1.902, 0.54], "none"),
  brickFactory: art("community/brick-factory", [-0.789, -0.953, -0.723], [1.566, 1.904, 1.454], "none"),
  // Visual replacement only (drawn over the cyclone dust collector's collider): see SceneryPlacement.look.
  mixedBedTank: art("community/mixed-bed-tank", [-0.258, -0.95, -0.26], [0.517, 1.9, 0.519], "none"),
  // Visual replacement for the exploding mixer tanks (same collider, blast and scrap): see SceneryPlacement.look.
  samovar: art("community/samovar", [-0.503, -0.95, -0.62], [1.006, 1.898, 1.236], "none"),
  fishingBoat: art("community/fishing-boat", [-0.952, -0.377, -0.315], [1.902, 0.753, 0.634], "none"),
  lighthouse: art("community/lighthouse", [-0.191, -0.475, -0.191], [0.381, 0.949, 0.383], "none"),
  // ---- 2026-12-12 junkyard batch (CC0 Meshy community; BAMF69 picked 15 of 20 staged models). Bounds are measured from
  // the staged files by tools/prepare_scenery.py's sources; scales in sceneryJunkyard.ts give the real-world size. ----
  // Landmarks, one per map: the trailer crusher's bed is solid, its two tall posts are drawn over the play space.
  carCrusher: art("community/car-crusher", [-0.951, -0.575, -0.401], [1.894, 1.144, 0.802], [0.95, 0.5, 0.85]),
  // A skyline piece: far too tall to stand under, so it is only ever decor.
  latticeTower: art("community/lattice-tower", [-0.274, -0.954, -0.144], [0.548, 1.904, 0.286], "none"),
  // The fenced yard is walk-through wire; the hut and transformer in it are the solid part.
  fencedSubstation: art("community/fenced-substation", [-0.952, -0.34, -0.534], [1.901, 0.607, 1.067], [0.8, 1, 0.6]),
  grinderStation: art("community/grinder-station", [-0.689, -0.564, -0.949], [1.372, 1.11, 1.899], [0.85, 0.55, 0.9]),
  rockCrusher: art("community/rock-crusher", [-0.95, -0.84, -0.644], [1.9, 1.681, 1.288], [0.85, 0.75, 0.85]),
  // Ready for 2-3 uses each.
  sunkenContainers: art("community/sunken-containers", [-0.478, -0.242, -0.471], [0.953, 0.487, 0.938], [0.85, 0.8, 0.85]),
  yellowContainer: art("community/yellow-container", [-1.0, -0.475, -0.42], [2.0, 0.952, 0.834], [1, 1, 1]),
  recyclingShredder: art("community/recycling-shredder", [-0.937, -0.615, -0.444], [1.873, 1.231, 0.885], [0.9, 0.95, 0.9]),
  transformerBox: art("community/transformer-box", [-0.908, -0.951, -0.721], [1.814, 1.898, 1.439], [0.9, 0.8, 0.9]),
  // BAMF69's remeshes for 2-3 uses (1,500-2,500 triangles each). The staircase and the debris are drawn only.
  junkContainer: art("community/junk-container", [-0.952, -0.285, -0.589], [1.9, 0.567, 1.19], [0.9, 0.8, 0.85]),
  dumpster: art("community/dumpster", [-0.95, -0.726, -0.632], [1.899, 1.445, 1.262], [1, 0.95, 0.95]),
  rustyStaircase: art("community/rusty-staircase", [-0.311, -0.762, -0.951], [0.624, 1.521, 1.902], "none"),
  rubbleHeap: art("community/rubble-heap", [-0.861, -0.616, -0.951], [1.723, 1.205, 1.897], [0.7, 0.5, 0.7]),
  metalDebris: art("community/metal-debris", [-0.945, -0.178, -0.95], [1.886, 0.335, 1.891], "none"),
  // Decimated to 5,000 triangles in Blender. Four corner legs are solid (you can run between them under the bridge);
  // the bridge, rails and hook are drawn over the play space.
  // ---- 2026-12-12 Coliseum batch (BAMF69's stone statues, banner, bronze torch and column): drawn only, never solid.
  // Every model faces +z (its front and the torch's open bowl), so a placement turned by yaw = azimuth + pi faces the arena. ----
  statueLegionaryA: art("community/statue-legionary-a", [-0.646, -0.951, -0.421], [1.286, 1.896, 0.85], "none"),
  statueLegionaryB: art("community/statue-legionary-b", [-0.906, -0.951, -0.514], [1.798, 1.893, 1.029], "none"),
  statueSpartan: art("community/statue-spartan", [-0.603, -0.952, -0.358], [1.217, 1.902, 0.716], "none"),
  statueGladiator: art("community/statue-gladiator", [-0.328, -0.95, -0.69], [0.654, 1.897, 1.388], "none"),
  bannerFlag: art("community/banner-flag", [-0.95, -0.871, -0.078], [1.902, 1.752, 0.126], "none"),
  bronzeTorch: art("community/bronze-torch", [-0.415, -0.949, -0.645], [0.81, 1.892, 1.278], "none"),
  marbleColumn: art("community/marble-column", [-0.16, -0.498, -0.156], [0.318, 0.996, 0.312], "none"),
  gantryCrane: art("community/gantry-crane", [-0.501, -0.216, -0.344], [1.009, 0.433, 0.689], [
    [-0.5, -0.216, -0.322, -0.414, 0.12, -0.225], [0.414, -0.216, -0.322, 0.5, 0.12, -0.225],
    [-0.5, -0.216, 0.225, -0.414, 0.12, 0.324], [0.414, -0.216, 0.225, 0.5, 0.12, 0.324], ...GANTRY_TOP]),
  // The same model straddling a fence at quarter 0: only the +z legs (inside the yard) are solid; the others stand beyond the wall.
  gantryCraneFence: art("community/gantry-crane", [-0.501, -0.216, -0.344], [1.009, 0.433, 0.689], [
    [-0.5, -0.216, 0.225, -0.414, 0.12, 0.324], [0.414, -0.216, 0.225, 0.5, 0.12, 0.324], ...GANTRY_TOP_FENCE]),
} as const satisfies Record<string, SceneryArt>;
export type SceneryId = keyof typeof SCENERY_ART;

/** Swivel and cable guide measured on the yellow crane's mesh. */
export const CRANE_SWIVEL = [0.73, -0.18, 0] as const;
export const CRANE_GUIDE = [-0.965, 0.66, 0] as const;

export interface SceneryPlacement {
  art: SceneryId;
  /** Where the model's base centre stands (bounds centre in x/z, lowest point in y). */
  pos: Vec3;
  scale: number;
  /** Quarter turns about +Y (0-3). */
  quarter: number;
  /** Adds the model's colliders to the arena. */
  solid: boolean;
  /** Copies stacked straight up (pallets, crates). */
  count?: number;
  /** An explosive's hazard kind: its first collider becomes the hazard box (hazards.ts). */
  prop?: ExplosiveKind;
  craneCargo?: boolean;
  /** Extra turn in radians about +Y on top of `quarter`, for decor only (renderer; colliders stay quarter-turned). */
  yaw?: number;
  /**
   * Draw this model instead of `art`, scaled uniformly to art's height and centred on its footprint: colliders,
   * hazards and yard behaviour all still come from `art` (a visual swap, e.g. the mixed-bed tank over the cyclone
   * dust collector). Renderer only.
   */
  look?: SceneryId;
}

export const place = (art: SceneryId, x: number, y: number, z: number, scale = 1, quarter = 0, solid = true, count = 1): SceneryPlacement =>
  ({ art, pos: { x, y, z }, scale, quarter, solid, ...(count > 1 ? { count } : {}) });
/** Drawn only: never collides (wildlife, palms over the water, floor clutter). */
export const decor = (art: SceneryId, x: number, y: number, z: number, scale = 1, quarter = 0): SceneryPlacement =>
  place(art, x, y, z, scale, quarter, false);

/** Model-space point -> world, for a placement (base-centred, scaled, quarter-turned). */
function toWorld(p: SceneryPlacement, x: number, y: number, z: number, layer = 0): Vec3 {
  const a = SCENERY_ART[p.art];
  const lx = (x - (a.min[0] + a.size[0] / 2)) * p.scale, ly = (y - a.min[1] + layer * a.size[1]) * p.scale, lz = (z - (a.min[2] + a.size[2] / 2)) * p.scale;
  const q = ((p.quarter % 4) + 4) % 4;
  // +Y rotation by q * 90 deg (three.js convention: x' = x cos + z sin, z' = -x sin + z cos)
  const [rx, rz] = q === 0 ? [lx, lz] : q === 1 ? [lz, -lx] : q === 2 ? [-lx, -lz] : [-lz, lx];
  return { x: p.pos.x + rx, y: p.pos.y + ly, z: p.pos.z + rz };
}

export const craneSwivel = (p: SceneryPlacement): Vec3 => toWorld(p, ...CRANE_SWIVEL);

/** The world size of a placement's whole model (after its quarter turn), for spacing checks and fallbacks. */
export function sceneryExtent(p: SceneryPlacement): Box {
  const a = SCENERY_ART[p.art];
  const c0 = toWorld(p, a.min[0], a.min[1], a.min[2]), c1 = toWorld(p, a.min[0] + a.size[0], a.min[1] + a.size[1], a.min[2] + a.size[2], (p.count ?? 1) - 1);
  return { ...box(c0.x, c0.y, c0.z, c1.x, c1.y, c1.z), prop: "scenery" };
}

/** A placement's gameplay colliders as arena boxes (empty when decorative). A stack shares one column. */
export function sceneryBoxes(p: SceneryPlacement): Box[] {
  if (!p.solid) return [];
  const a = SCENERY_ART[p.art], count = p.count ?? 1;
  return a.colliders.map(([x0, y0, z0, x1, y1, z1], i) => {
    const lo = toWorld(p, x0, y0, z0), hi = toWorld(p, x1, y1, z1, count - 1);
    const b: Box = { ...box(lo.x, lo.y, lo.z, hi.x, hi.y, hi.z), prop: i === 0 && p.prop ? p.prop : "scenery" };
    return b;
  });
}

/** Top of the highest collider (where a pickup or spawn on it stands). */
export function sceneryTop(p: SceneryPlacement): number {
  return Math.max(...sceneryBoxes({ ...p, solid: true }).map((b) => b.max.y));
}
