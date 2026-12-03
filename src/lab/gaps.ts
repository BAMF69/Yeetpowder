import grid from "../../data/animation_grid.json";
import type { WeaponId } from "../core/yeet/tuning";

export interface AnimationGap {
  kind: "gap";
  id: string;
  name: string;
  group: string;
  blurb: string;
  weapons?: readonly WeaponId[];
  fallback?: string;
}

export interface GapCandidate {
  clip: string;
  weapon: WeaponId | null;
  note: string;
  reference?: boolean;
}

export const GAP_CANDIDATES: Readonly<Record<string, GapCandidate>> = {
  "gap:tumble_roll": { clip: "Roll", weapon: null, note: "Forward shoulder roll into a crouch. Start the blend as the tumble touches down. Hands are free for ground contact." },
  "gap:death_back": { clip: "Death", weapon: null, note: "Backward collapse into a still, face-up pose. Play once, release the weapon at the transition, and hold the last pose." },
  "gap:hit_front": { clip: "HitRecieve_2", weapon: "pistol", note: "Brief backward chest recoil. Reviewed with the pistol lowered in the right hand. Preserve the current armed upper-body hold for long guns." },
  "gap:hit_back": { clip: "HitRecieve", weapon: "pistol", note: "Brief forward hunch. Reviewed with the pistol lowered in the right hand. Preserve the current armed upper-body hold for long guns." },
  "gap:taunt": { clip: "Wave", weapon: null, reference: true, note: "Left-hand wave works as a simple taunt. The match-win celebration still needs its own motion." },
  "gap:walk_back": { clip: "Run_Back", weapon: null, reference: true, note: "Backward run for footwork reference. The speed and free arm swing leave an armed backward walk to author." },
  "gap:strafe_left": { clip: "Run_Left", weapon: null, reference: true, note: "Left cross-step run for footwork reference. An armed walking strafe needs slower steps and a stable upper-body hold." },
  "gap:strafe_right": { clip: "Run_Right", weapon: null, reference: true, note: "Right cross-step run for footwork reference. An armed walking strafe needs slower steps and a stable upper-body hold." },
};

// The grid supplies scenario names and groups. Coverage comes from the current game, since the
// grid's historical "now" column predates the baked get-ups and several weapon moves.
const missing: Record<string, { name?: string; blurb: string; fallback?: string }> = {
  jump: { blurb: "Needs a take-off pose. The game uses the shared airborne tuck.", fallback: "air" },
  fall: { blurb: "Needs a falling loop. The game holds the shared airborne tuck.", fallback: "air" },
  land: { blurb: "Needs a soft-landing body motion. The current body goes from airborne to its grounded pose." },
  tumble_roll: { blurb: "Planned ground roll out of a tumble. The current recovery uses get-ups." },
  knockdown: { blurb: "Needs a distinct impact-to-ground motion. The shared tumble plays after a heavy hit.", fallback: "tumble" },
  kipup: { blurb: "Planned showy recovery. The game picks from its other get-up clips." },
  death_back: { blurb: "Needs a backward collapse. The body uses the shared knockout pose.", fallback: "ko" },
  death_front: { blurb: "Needs a forward collapse. The body uses the shared knockout pose.", fallback: "ko" },
  death_blown: { blurb: "Needs a blast-specific knockout motion. The body uses the shared knockout pose.", fallback: "ko" },
  death_headshot: { blurb: "Planned headshot-specific knockout. The body uses the shared knockout pose.", fallback: "ko" },
  hit_front: { blurb: "Needs a front-hit body reaction. The game has impact feedback without a dedicated pose." },
  hit_back: { blurb: "Needs a rear-hit body reaction. The game has impact feedback without a dedicated pose." },
  slash_back: { name: "Sakura backhand slash (third person)", blurb: "The first-person combo alternates cuts. The third-person body uses the same sweep for both.", fallback: "slash" },
  slash_heavy: { name: "Kaboomerax overhead chop", blurb: "The current axe attack uses the shared sweep with an axe-specific first-person amplitude.", fallback: "axe-slash" },
  slash_air: { blurb: "Needs a dedicated airborne cut. The game uses the shared sweep.", fallback: "air-slash" },
  flip_kick: { blurb: "Needs a target-specific kick or follow-through. The game uses the shared flip tuck and spin.", fallback: "flip" },
  throw: { name: "Grenade throw (third person)", blurb: "The throw has a first-person arm swing. The third-person body has no throw motion.", fallback: "throw" },
  reload_pistol: { name: "Pea Pistol and shield reload", blurb: "Needs magazine handling and a third-person reload. The current first-person reload is a dip and roll.", fallback: "reload" },
  reload_shotgun: { name: "Boomstick reload", blurb: "Needs break-action shell loading and a third-person reload. The current first-person reload is a dip and roll.", fallback: "reload" },
  reload_sniper: { name: "Spin Doctor reload", blurb: "Needs lever handling for the current model and a third-person reload. The current first-person reload is a dip and roll.", fallback: "reload" },
  reload_copter: { name: "Gatling Copter reload", blurb: "Needs belt handling and a third-person reload. The current first-person reload is a dip and roll.", fallback: "reload" },
  reload_rocket: { name: "Rocket Launcher and Kaboomerax reload", blurb: "Needs rocket loading and a third-person reload. The current first-person reload is a dip and roll.", fallback: "reload" },
  reload_reaper: { name: "Reaper’s Kick reload", blurb: "Needs weapon-specific handling and a third-person reload. The current first-person reload is a dip and roll.", fallback: "reload" },
  reload_sakura: { name: "Six-Shot Sakura reload", blurb: "Needs a revolver spin and a third-person reload. The current first-person reload is a dip and roll.", fallback: "reload" },
  draw: { blurb: "Needs a holster and draw sequence. The viewmodel swaps weapons and eases the new weapon up.", fallback: "switch" },
  taunt: { blurb: "Planned victory or taunt motion. The results screen has no operator celebration." },
  spawn: { blurb: "Needs an entrance pose. An operator currently pops into the arena." },
};

export const ANIMATION_GAPS: AnimationGap[] = [
  ...grid.clips.flatMap(({ id, label, group, weapons }) => {
    const gap = missing[id];
    return gap ? [{ ...gap, kind: "gap" as const, id: `gap:${id}`, name: gap.name ?? label, group,
      weapons: id === "slash_back" ? ["sakura" as const] : weapons === "any" ? undefined : weapons as WeaponId[] }] : [];
  }),
  { kind: "gap", id: "gap:walk_back", group: "Locomotion", name: "Dedicated backward walk", fallback: "walk-back",
    blurb: "The game reverses the forward walk clip under the current hold." },
  ...(["left", "right"] as const).map((side): AnimationGap => ({
    kind: "gap", id: `gap:strafe_${side}`, group: "Locomotion", name: `Dedicated ${side} strafe`,
    fallback: `strafe-${side}`, blurb: "The game angles the forward stride under the current hold.",
  })),
  { kind: "gap", id: "gap:dash", group: "Blade moves", name: "Sakura dash", weapons: ["sakura"], fallback: "stance",
    blurb: "The dash adds speed and effects while using the reverse hold and regular locomotion." },
  { kind: "gap", id: "gap:ultra", group: "Blade moves", name: "Ultraslash (third person)", weapons: ["sakura"], fallback: "ultra",
    blurb: "The wide sweep has a first-person animation. The third-person body needs an equivalent." },
  { kind: "gap", id: "gap:grenade_reload", group: "Reload", name: "Ready another grenade", weapons: ["grenade"], fallback: "grenade-empty",
    blurb: "The grenade disappears when thrown and reappears after the reload. The hand needs a draw motion." },
];
