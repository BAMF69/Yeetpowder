# Yeetpowder Animation Lab audit and Meshy briefs

## What was checked

I sampled four points in each of the lab's 47 game entries on Vanguard in the available camera views. I used the Boomstick for common two-handed holds, checked get-ups with the Pea Pistol as well, and used the intended equipment for weapon-specific moves. I verified wrist length during all eight get-up configurations on Vanguard, Soldier, and Robot. The original Meshy and Mixamo exports referenced by the project are stored outside this checkout. The reload comparison supplies part timing and paths. Animated hands are still needed. [Animation grid](ANIMATION_GRID.md) · [Reload handoff](RELOAD_HANDOFF.md)

- **Get-ups.** The gun was hidden once the full-body clip took over. The classic rig's wrist still pinned to the old grip, making the forearm stretch through the push-up and roll. The wrist now returns to its rig length before the get-up blend. The normal grip takes over again when the blend ends. A missing clip no longer triggers the concealed-weapon phase.
- **Hero landing.** The lab now uses the same body drop as the game, with Reaper's Kick selected for the signature move. The left hand releases the foregrip to reach the floor and returns as the body rises. The right hand keeps the weapon.
- **Healing.** The health pack floated between posed arms in third person and appeared without hands in first person. Both wrists now track the case in both views, and the weapon is concealed during treatment.
- **Grenade throw.** The lab now clears the grenade from the right hand at release. The separate restock preview still shows it returning.
- **Sakura reverse stance.** The first-person hand lifts and reaches forward so the hilt stays visible while the blade trails behind the player.
- **Tumble and knockout.** The lab now turns the body through the shared flail and limp poses. The get-up preview settles the tumble rotation as the full-body recovery starts.
- **Other tested poses.** The regular holds, walking and running, recoil, blade swings, shield brace, and raised axe had readable body poses and usable contact on the sampled rigs and weapons. The upper-body grip layer stays in use for existing locomotion. The reload preview still uses the game's temporary dip and roll. These were representative pose checks across the catalog, with weapon and rig combinations sampled where listed above.

## Available body clips

The lab links the relevant **Needs animation** entries to the bundled Quaternius SWAT clips. Select **Game fallback** where the existing game motion is also available. The candidate clips run on the selected operator rig in the lab. [Source asset and license](ASSET_LOG.md#asset-ledger)

| Situation | Shipped source clip | Fit review |
| --- | --- | --- |
| Ground roll out of a tumble | `Roll` | Forward shoulder roll into a crouch. The hands are free to take weight. Blend from the touchdown pose before entering the roll. |
| Backward knockout | `Death` | The body collapses backward and finishes face up. The preview starts with empty hands. Release the weapon at the transition and hold the final pose in game. |
| Front hit | `HitRecieve_2` | Chest and head recoil back briefly. The lowered Pea Pistol tracks the right hand. For long guns, blend in the torso reaction under the two-hand hold. |
| Rear hit | `HitRecieve` | A short forward hunch and recovery. The lowered pistol stays attached to the right hand. The same long-gun grip requirement applies. |
| Victory or taunt | `Wave` | Left-hand wave with an empty right hand. Usable as a taunt reference. Victory needs its own motion. |
| Backward walk, strafe left, strafe right | `Run_Back`, `Run_Left`, `Run_Right` | Usable as fast footwork references. The arms are free and the side clips cross-step. The armed walk variants still need dedicated motions. |

A generic sword slash, standing kicks, and an interaction reach were also checked. They did not match the Sakura reverse cut, Reaper flip-kick, or weapon-specific handling. The retired Mixamo downloads and documented Meshy reload takes were unavailable for this review.

## Meshy instructions

Meshy's documented **Animate** workflow applies presets to a rigged model and exports GLB. Use each brief as the specification for choosing and inspecting a preset. Where a matching preset is unavailable, use the same brief for custom animation or cleanup on the existing rig. The briefs describe one motion at a time. [Meshy animation workflow](https://help.meshy.ai/en/articles/16231707-how-to-create-3d-animation-with-auto-rigging)

Prepend this to each brief.

> Animate the existing Yeetpowder humanoid rig at its current proportions. Preserve the skeleton, bone names, bind pose, and scale. Produce one named GLB animation, Y up, on the existing rig. Use clear, slightly exaggerated game motion. Keep ground contacts planted where indicated. Use in-place horizontal motion so gameplay controls displacement. Preserve authored vertical pelvis movement and body turns. Match the described start and end poses for engine blending. Use the existing weapon as a contact reference. The engine supplies the weapon mesh and moving parts. Keep wrist orientation and palm contact readable on a wrist-only rig.

### Movement and landings

- **`jump_takeoff` · 0.30 s.** Start in armed ready with both feet planted. Dip through the knees and ankles, extend sharply through the legs, then lift into a compact asymmetric airborne tuck. Keep the right hand on the grip. Keep the left on the foregrip for long guns. Finish at first airborne pose.
- **`fall_loop` · 0.75 s, loop.** Falling operator braces with softly bent knees, feet apart and slightly staggered, and a restrained head and torso oscillation. Keep the gun close in the right hand and support long guns with the left. Match pelvis height, wrist orientation, and limb velocities across the loop seam.
- **`land_soft` · 0.40 s.** Start in a shallow airborne tuck. Both boots make a soft, staggered contact, knees compress, torso dips slightly, then the operator settles into ready. Keep the right hand on the grip and support hand on the foregrip. Hold the planted boots during compression.
- **`knockdown` · 0.55 s.** Start armed and upright. Show a sharp shoulder and hip reaction, legs buckling, and the body dropping to a side or back recovery pose. The right wrist opens at the weapon-release beat. Keep the free arm clear of the torso and bring the visible hip or shoulder to floor level.
- **`kipup` · 0.60 s.** Start supine with knees tucked. Plant both palms near the shoulders, snap the feet under the hips, land in a low crouch, and rise to ready. Keep hands empty through the hand plant. Leave the final wrist positions ready for a separate regrip.
- **`walk_back` · 1.0 s, loop.** Armed backward walk with cautious, alternating toe-first steps under a forward-facing torso. Keep the gun grip and foregrip fixed relative to the chest, with elbow give. Match the left-right stride phase and pelvis velocity at the seam.
- **`strafe_left` · 0.9 s, loop.** Armed lateral walk to the operator's left. Left boot leads, right boot gathers without crossing. Keep the torso and sightline forward, both weapon contacts stable, and the pelvis low and level. Match the first and last foot phases.
- **`strafe_right` · 0.9 s, loop.** Armed lateral walk to the operator's right. Right boot leads, left boot gathers without crossing. Keep the weapon in the right hand and the support hand on the foregrip, with a forward-facing torso and seamless foot timing.
- **`sakura_dash` · 0.35 s.** Start in Sakura's reverse grip with blade trailing. Lean forward sharply, push from the rear foot, and take two short driving steps. Keep the right hand locked to the hilt and the trailing blade outside the right hip. End in the reverse stance so the engine can continue the dash or enter Ultraslash.
- **`spawn_settle` · 0.65 s.** Start just above ground with loose, bent knees. Feet touch down, body compresses, head comes up and hands settle into ready. Keep the same equipment grip throughout. Finish on the normal idle pose. The engine handles the entrance effect.

### Knockouts and celebration

- **`death_front` · 0.85 s.** Begin standing ready. Lower the shoulders and buckle the knees as the body falls forward, then settle face down with the limbs relaxed. Release the weapon as balance goes and keep the open right hand clear of the floor until contact.
- **`death_blast` · 0.95 s.** Start armed. Recoil hard through the chest, spread the limbs while airborne, rotate onto the side or back, then settle limp. Put a clear weapon-release beat at the initial impact and keep palms empty afterward. Gameplay supplies the backwards flight.
- **`death_headshot` · 0.75 s.** Start from armed ready. Give a brief, sharp head-and-shoulder snap followed by a loss of balance and an off-axis collapse. Release the weapon in the initial recoil. Finish in a still resting pose with no gore.
- **`victory` · 1.5 s.** Start at relaxed ready. Shift weight, lift the free left fist in a short triumphant pump, then return to relaxed ready. Keep any equipped weapon lowered in the right hand throughout. Leave clean space around the torso and legs.

### Blade and throwable actions

- **`sakura_backhand` · 0.36 s.** From the forehand's left-side finish, sweep the right-hand Sakura back across to the operator's right. Lead with the hips and shoulder. Keep the wrist on the hilt with a clear blade arc outside the forearm. Let the left hand counterbalance. Finish ready for the next combo beat.
- **`axe_heavy_chop` · 0.30 s.** Start from the raised Kaboomerax hold. Drop the shoulders and drive the axe through a strong overhead arc. Keep the right hand on the main grip and the left on the support point as the handle pivots. Finish with weight forward and the axe clear of the legs.
- **`slash_air` · 0.40 s.** Start airborne with knees tucked. Rotate through the torso and sweep the blade outward, keep the right hand locked to the hilt, and keep the free or supporting hand in its weapon-specific contact. Finish in a balanced airborne tuck that blends into landing.
- **`reaper_flip_kick` · 0.50 s.** Start in the Reaper hook hold. Tuck into a backflip, extend one heel toward the target at the strike beat, then retract the leg and recover. Keep the right hand on the scythe grip, with the support hand clear of the kicking leg. Supply the tuck and kick with a clean finish. The game already supplies the full body rotation.
- **`grenade_throw_tp` · 0.50 s.** From neutral ready with a grenade in the right hand, wind it overhead, turn the chest through a quick forward swing, release just after the wind-up, and follow through with an empty open hand. Let the left arm counterbalance. Finish ready to reach for another grenade.
- **`sakura_ultraslash` · 0.45 s.** Start from the reverse-grip dash pose and deliver a rapid flurry with a distinct wider final cut. Keep the right hand on the hilt throughout and keep the left hand in a clear counterbalance pose. Provide a repeatable middle sweep for the game's 0.07 s cut events and a clean final recover pose.
- **`grenade_restock` · 0.90 s.** Start with an empty right hand after the throw. Lower the hand toward the belt, grip a new grenade at the pickup beat, and bring it back to ready. Keep the left hand clear. Maintain hand-to-grenade contact from pickup through the end.

### Weapon handling

For each reload, use the existing game grip as the start and end pose. Key support-hand contacts against the moving part or its attachment socket. Review from the eye camera and from both sides. The body animation and the weapon's part channels need to share a timeline in the engine. [Reload blocking and model parts](RELOAD_HANDOFF.md)

- **`reload_pistol` · 1.0 s.** Lower the Pea Pistol slightly in the right hand. Left hand receives the old magazine, lifts the replacement into the grip, seats it, and returns to ready. Keep the right wrist on the main grip. For the shield loadout, use the body motion as a base and author a separate hand path that accounts for the carried shield.
- **`reload_boomstick` · 1.4 s.** From the double-barrel ready hold, the left hand guides the barrels down around their hinge, loads the two shells, then snaps the action shut and finds the foregrip. Keep the right hand on the stock grip and the action in view.
- **`reload_spin_doctor` · 1.8 s.** Support the long gun with the left hand. Show a short loading reach and work the current model's lever through its swing, then regrip and shoulder the weapon. The wrist follows the lever pivot while in contact. Keep the stock position stable.
- **`reload_gatling` · 3.0 s.** Lower the Gatling into a stable supported position. One hand holds the carry handle while the other clears the feed, seats a belt, and returns to the rear handle. Keep the weapon's weight against the body. Use the receiver feed as the contact reference for the current model.
- **`reload_rocket` · 1.6 s.** Brace the Rocket Launcher with one hand while the free hand guides a replacement round along its load axis and seats it. Return to both grips in ready with the tube steady.
- **`reload_kaboomerax` · 1.6 s.** Brace the Kaboomerax so its blade clears both forearms while the free hand seats the rocket. Return to both grips in ready. The separate axe grenade magazine needs its own part motion.
- **`reload_reaper` · 1.8 s.** Right hand supports Reaper's Kick at its main grip with the crescent angled away from both hands. Left hand pulls and seats the magazine along its socket, then returns to the foregrip. Finish in the existing hold without crossing the blade through the body.
- **`reload_sakura` · 1.2 s.** The right hand stays on the Sakura hilt as the left operates the cylinder. Add a short wrist spin after seating, with the blade clear of the torso and face. Stop with the exact ready wrist orientation.
- **`switch_holster_draw` · 0.45 s.** From the old weapon's ready pose, guide it down toward the holster and open the hand at the stow marker. Close the right hand on the replacement grip before lifting it. The left hand joins at the foregrip when the weapon rises into the long-gun ready pose. Provide distinct stow and draw contact frames for the engine swap.
