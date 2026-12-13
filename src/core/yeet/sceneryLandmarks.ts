// ---------------------------------------------------------------------------
// sceneryLandmarks.ts
// Purpose : The 2026-12-06 scenery additions that are not part of a map's play space: locker rows against the
//           indoor rooms' walls (Sandbox, Fight Back, Duel), braziers on the Coliseum's outer wall and its distant
//           aqueduct, and the far-off backdrops (factories, scrap piles, the lighthouse headland, a seagull flock)
//           that the outdoor maps append to their own dressing.
// Usage   : roomScenery("duel"), coliseumScenery(), industrialBackdrop(isParty), junkyardBackdrop(isParty),
//           islandBackdrop(isParty); levels.ts and the per-map scenery files call them.
// Notes   : No three import. Everything beyond a fence, wall or shore is decor (never solid): distant scenery is
//           visual only. Lockers are the one solid addition: 1.9 m tall, 0.39 m deep, flush with a wall and clear of
//           spawns, pickups and cover (tests/levelDesign.test.ts, tests/scenery.test.ts).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5); 2026-12-06 scenic additions.
// ---------------------------------------------------------------------------
import { ISLAND_WATER } from "./levelsOutdoor";
import { SCENERY_ART, decor, place, sceneryTop, type SceneryId, type SceneryPlacement } from "./scenery";

/** Real-world scales (metres per model unit) for the additions. */
export const LANDMARK = {
  locker: 1, brazier: 1.6, aqueduct: 70, brickFactory: 15, chimneyFactory: 19, scrapPile: 26, seaHead: 16, boat: 4, lighthouse: 22, gull: 0.8,
  statue: 3.6, column: 5, banner: 3, torch: 1.5,
  // Industrial batch: model units to metres (models are ~1.9 across)
  blastFurnace: 22, brickKiln: 14, breweryTanks: 20, acidRoaster: 24, industrialFactory: 24, kilnPlant: 22, foundry: 26, outpost: 18,
  watchtower: 24, walkway: 14, hoist: 7.4, gateway: 5.5,
} as const;
const LOCKER_W = SCENERY_ART.locker.size[0] * LANDMARK.locker, LOCKER_D = SCENERY_ART.locker.size[2] * LANDMARK.locker;

/**
 * A row of `n` lockers with its back against a wall. `wall` is the wall's inner face coordinate; `along` the
 * row's first locker centre on the other axis. `facing` is the quarter turn that points the doors into the room
 * (the doors face +z at quarter 0: 0 faces +z, 1 faces +x, 2 faces -z, 3 faces -x).
 */
function lockerRow(n: number, facing: 0 | 1 | 2 | 3, wall: number, along: number): SceneryPlacement[] {
  const out: SceneryPlacement[] = [];
  for (let i = 0; i < n; i++) {
    const t = along + i * LOCKER_W;
    // against a z wall the row runs along x; against an x wall it runs along z
    if (facing === 0) out.push(place("locker", t, 0, wall + LOCKER_D / 2, LANDMARK.locker, 0));
    if (facing === 2) out.push(place("locker", t, 0, wall - LOCKER_D / 2, LANDMARK.locker, 2));
    if (facing === 1) out.push(place("locker", wall + LOCKER_D / 2, 0, t, LANDMARK.locker, 1));
    if (facing === 3) out.push(place("locker", wall - LOCKER_D / 2, 0, t, LANDMARK.locker, 3));
  }
  return out;
}

/** Indoor rooms: one or two locker rows each, in corners nobody spawns in or crosses to a pickup. */
export function roomScenery(id: string): SceneryPlacement[] {
  switch (id) {
    // behind the start (south wall, z = 20), west of the spawn lane; the room's other walls carry its targets
    case "sandbox": return [...lockerRow(5, 2, 20, -17.5), ...lockerRow(4, 3, 20, 10)];
    // south-east corner behind the start crates and the west wall between the low cover and the crate stack
    case "fight": return [...lockerRow(4, 2, 25, 16), ...lockerRow(4, 1, -25, 10.5)];
    // point-symmetric: one row on each side wall, in the half without a corner ledge
    case "duel": return [...lockerRow(4, 3, 15, -14), ...lockerRow(4, 1, -15, 14 - 3 * LOCKER_W)];
    default: return [];
  }
}

/** Drawn only, turned by `yaw` radians (azimuths that are not quarter turns). */
const turned = (art: SceneryId, x: number, y: number, z: number, scale: number, yaw: number): SceneryPlacement =>
  ({ ...decor(art, x, y, z, scale), yaw });
/** A point on the Coliseum wall at azimuth `a` (radians from +z toward +x) and radius `r`, facing the arena (every model's front is +z). */
const onWall = (art: SceneryId, a: number, r: number, y: number, scale: number): SceneryPlacement =>
  turned(art, Math.sin(a) * r, y, Math.cos(a) * r, scale, a + Math.PI);
const deg = (d: number) => d * Math.PI / 180;
const WALL_TOP = 12, WALL_IN = 50, WALL_MID = 51; // m: the outer wall is the annulus r 50-52, 12 m high (levelColiseum.ts)
const STATUES: SceneryId[] = ["statueLegionaryA", "statueSpartan", "statueLegionaryB", "statueGladiator"];

/**
 * The Coliseum's dressing (BAMF69, 2026-12-12): braziers on the outer wall's top (12 m) at the four diagonals, eight stone statues
 * on the wall top between the stairs and the braziers, a pair of columns flanking each stairway's top, a banner hanging under
 * each brazier and bronze torches on the inner face. All drawn only: the wall top is a 2 m ring you can land on, and these stay clear of it.
 */
export function coliseumScenery(): SceneryPlacement[] {
  const out: SceneryPlacement[] = [];
  for (let k = 0; k < 8; k++) out.push(onWall(STATUES[k % 4], deg(22.5 + 45 * k), WALL_MID, WALL_TOP, LANDMARK.statue));
  for (let k = 0; k < 4; k++) for (const s of [-1, 1]) {
    out.push(onWall("marbleColumn", deg(90 * k + 6 * s), WALL_MID, WALL_TOP, LANDMARK.column));
    out.push(onWall("bronzeTorch", deg(90 * k + 14 * s), WALL_IN - SCENERY_ART.bronzeTorch.size[2] * LANDMARK.torch / 2 - 0.02, 8, LANDMARK.torch));
  }
  // the banner's top edge is the wall top. The drawn wall's inner face is stepped (1 m chords), up to ~1 m inside r = 50 on the
  // diagonals, so the banner hangs 1.2 m out from r = 50 there to stay in front of every step.
  const bannerY = WALL_TOP - SCENERY_ART.bannerFlag.size[1] * LANDMARK.banner;
  for (let k = 0; k < 4; k++) out.push(onWall("bannerFlag", deg(45 + 90 * k), WALL_IN - 1.2, bannerY, LANDMARK.banner));
  for (let i = 0; i < 4; i++) {
    const a = (i + 0.5) * Math.PI / 2;
    out.push(decor("brazier", Math.sin(a) * 51, 12, Math.cos(a) * 51, LANDMARK.brazier, i));
  }
  // the aqueduct: a long ruined arcade well outside the wall, north and east, half lost in the haze
  out.push(decor("aqueduct", 0, 0, -112, LANDMARK.aqueduct, 0), decor("aqueduct", 118, 0, 26, LANDMARK.aqueduct * 0.8, 1));
  return out;
}

/** Factories beyond the east fence (and one north of the hall) suggest an industrial district. */
export function industrialBackdrop(isParty: boolean): SceneryPlacement[] {
  const L = LANDMARK, HALL_ROOF = 12; // the hall's roof slab starts at 12 m (levelsOutdoor.ts)
  // Steel truss gateways frame the hall doors from the yard side (door width / 1.9 = scale); hoists hang under the roof, rail along x
  const gateway = (z: number, width: number) => decor("trussGateway", 2.5, 0, z, width / 1.9, 1);
  const hoist = (x: number, scale: number) => decor("rustboundHoist", x, HALL_ROOF - 0.15 - SCENERY_ART.rustboundHoist.size[1] * scale, 0, scale, 0);
  return isParty
    // Party: yard x 0..64, z +-40; hall x -65..0. Everything stands clear of the fences; the tall ones show over them.
    ? [decor("industrialFactory", 108, 0, -6, L.industrialFactory, 3), decor("chimneyFactory", 92, 0, -72, LANDMARK.chimneyFactory * 1.1, 2),
      decor("brickFactory", 88, 0, 66, LANDMARK.brickFactory, 2),
      decor("blastFurnace", 52, 0, -68, L.blastFurnace, 0), decor("foundryComplex", -25, 0, -80, L.foundry, 0),
      decor("kilnPlant", -25, 0, 76, L.kilnPlant, 2), decor("acidRoaster", 35, 0, 74, L.acidRoaster, 2),
      decor("outpostPlatform", -95, 0, 0, L.outpost, 1), decor("rustyWatchtower", 78, 0, 50, L.watchtower, 2),
      decor("brickKiln", 78, 0, -30, L.brickKiln, 3), decor("brickKiln", 78, 0, 30, L.brickKiln, 3), decor("brickKiln", -82, 0, 42, L.brickKiln, 1),
      decor("breweryTanks", 28, 0, -54, L.breweryTanks, 0), decor("breweryTanks", -38, 0, -52, L.breweryTanks, 0), decor("breweryTanks", 42, 0, 54, L.breweryTanks, 2),
      decor("industrialWalkway", 72, 0, -2, L.walkway, 1),
      gateway(-22, 10.4), gateway(0, 10.4), gateway(22, 10.4), hoist(-16, L.hoist), hoist(-48, L.hoist)]
    // Duel: yard x 0..32, z +-20; hall x -33..0, doorway 8 m wide.
    : [decor("brickFactory", 68, 0, 4, LANDMARK.brickFactory, 3), decor("chimneyFactory", 58, 0, -52, LANDMARK.chimneyFactory, 2),
      decor("blastFurnace", 46, 0, -36, L.blastFurnace * 0.75, 0), decor("foundryComplex", -10, 0, -62, L.foundry * 0.75, 0),
      decor("kilnPlant", -10, 0, 62, L.kilnPlant * 0.8, 2), decor("acidRoaster", 28, 0, 56, L.acidRoaster * 0.75, 2),
      decor("outpostPlatform", -60, 0, 0, L.outpost * 0.8, 1), decor("rustyWatchtower", 46, 0, 36, L.watchtower * 0.8, 2),
      decor("brickKiln", 52, 0, 18, L.brickKiln * 0.8, 3), decor("breweryTanks", 14, 0, -40, L.breweryTanks * 0.7, 0),
      decor("industrialWalkway", 42, 0, 0, L.walkway * 0.7, 1),
      gateway(0, 8.2), hoist(-16, L.hoist * 0.7)];
}

/** Scrap mountains on the distant perimeter, beyond the corrugated fence. */
export function junkyardBackdrop(isParty: boolean): SceneryPlacement[] {
  // Beyond the fence only what rises above it shows: two lattice pylons (28 m), a gantry crane and a crusher drawn
  // oversize (BAMF69's 2026-12-12 junkyard batch).
  return isParty
    ? [decor("scrapPile", -88, 0, -72, LANDMARK.scrapPile * 1.15, 1), decor("scrapPile", 92, 0, 38, LANDMARK.scrapPile, 0),
      decor("scrapPile", 12, 0, 98, LANDMARK.scrapPile * 1.25, 2),
      decor("latticeTower", -104, 0, 24, 16), decor("latticeTower", 84, 0, -96, 15)]
    : [decor("scrapPile", -58, 0, -44, LANDMARK.scrapPile, 1), decor("scrapPile", 56, 0, 48, LANDMARK.scrapPile * 0.9, 2),
      decor("latticeTower", -64, 0, 20, 16), decor("latticeTower", 62, 0, -30, 14), decor("gantryCrane", 0, 0, -64, 26),
      decor("carCrusher", 66, 0, 8, 7, 3), decor("rockCrusher", -34, 0, 60, 6, 2)];
}

/** A lighthouse on a far headland rock, and a small seagull flock circling offshore, high above every sightline. */
export function islandBackdrop(isParty: boolean): SceneryPlacement[] {
  const [hx, hz] = isParty ? [-128, -96] : [-100, -74];
  const head = decor("seaStack", hx, ISLAND_WATER - 1.5, hz, LANDMARK.seaHead, 1);
  const top = sceneryTop(head) - 0.6; // sunk into the rock's crown, which is not quite flat
  const [gx, gz, gy] = isParty ? [58, -30, 22] : [40, -22, 17];
  const gulls = [[0, 0, 0], [5, 3, 1.5], [-4, 5, -1], [3, -5, 2.2], [-6, -2, 0.8]]
    .map(([dx, dz, dy]) => decor("seagull", gx + dx, gy + dy, gz + dz, LANDMARK.gull));
  // a fishing boat moored offshore, clear of the launch platforms (on the axes) and the sea-stack perches; decor,
  // so a knock-off still ends in the sea. Sat 0.5 m into the water so the hull reads as afloat.
  const [bx, bz, bq] = isParty ? [44, 40, 1] : [30, 30, 1];
  return [head, decor("lighthouse", hx, top, hz, LANDMARK.lighthouse), decor("fishingBoat", bx, ISLAND_WATER - 0.5, bz, LANDMARK.boat, bq), ...gulls];
}
