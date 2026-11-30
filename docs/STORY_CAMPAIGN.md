# Story & Tutorial Campaign: "Brace Before You Blast"

> Design draft, revised 2026-11-28 (twice) after BAMF69's notes: each mini boss wields and drops its chapter's gunblade, the chapter boss needs it; purpose-built linear scenario maps (platformer
> style, skill jumps, gated by mastery), not the arena maps; regular mini bosses that show off the
> gunblades and combine the chapter's techniques; 4 chapters. Not yet scheduled (tier: Vertical slice):
> it sits in the ROADMAP Parking lot. Revised 2026-11-30: narrator only, post-apocalyptic steampunk,
> climb from an ice dungeon through lava mines and jungle to a volcano summit; biomes double as future arenas. Story revised 2026-11-28: years after the invention, the player is the
> kidnapped inventor of the gunblades escaping the Stuffer gang, salvaging their guns, recovering the blueprints. Lore names are *proposals* for BAMF69 to keep, change or cut.

## The story (narrator only, simple, mostly a tutorial)
**Rules:** no dialogue and no talking characters. One calm, slightly dry **narrator** speaks one short
line at the start of a room or after a boss (caption + optional voice). Short sentences a 12-year-old
gets. The story is a frame for the tutorial, never in the way of it.

**Setting: post-apocalyptic steampunk.** Brass pipes, rusty boilers, gauges, rivets, patched leather,
salvaged scrap on top of old ruins, all lit by hot-pink yeetpowder glow.

**The backstory (told in 5 narrator lines over the title):**
1. "The old world ran on steam and powder."
2. "Then someone found a new powder. Pink. Cheap. Easy to make in any kitchen."
3. "Soon everyone made it. Every gun, boiler and factory ran on it."
4. "It kicked ten times harder. One day, everything kicked at once. The world fell down."
5. "The survivors still make it. They call it yeetpowder."

So yeetpowder caused the fall, and **how easy it is to make is why it spread everywhere**. It's still what survivors build everything with.
The **Smiths** learned to tame it and forged the gunblades. The **Stuffers** are raiders who just cram
it into scrap guns.

**You:** the Smith who invented the gunblades. Stuffer raiders stole your blueprints and threw you
**down the deepest pit on the island**. The only way out is **up**. You salvage Stuffer guns as you
climb, take your blades back from the raiders who copied them, and reach the **top of the volcano**,
where a Smith airship can pick you up.

**Why this works for Yeetpowder:** recoil is vertical movement, so a game about climbing out of a
hole is a game about learning to fly with guns. Every chapter is higher than the last.

## The climb: 4 biomes (and future arena maps)
Each chapter is a biome. Its art kit (materials, props, skybox, hazards) is built to be reused for a
later arena map, so campaign art pays for itself twice.

| Chapter | Biome (depth) | Look | Hazards | Blade | Future arena idea |
|---|---|---|---|---|---|
| 1. The Frozen Vault | Ice dungeon, deepest | Frozen pre-fall vault: ice over brass machines, frosted pipes, blue light | Slippery ice (slides with recoil), icicles, freezing water | **Sakura** | Ice rink arena: slide-and-shoot, breakable ice floor |
| 2. The Magma Mines | Lava caverns | Old mine shafts, minecart rails, boilers, glowing lava rivers | Lava (instant respawn), steam vents that launch you, falling rock | **Reaper** | Cavern arena: vertical shafts, lava pit ring-out |
| 3. The Jungle Ruins | Surface: jungle mountainside | Overgrown steampunk ruins, vines on rusty towers, waterfalls | Vines (Reaper hook points), rope bridges, deep gorges | **Kaboomerax** | Jungle arena: tall ruins, canopy routes |
| 4. The Volcano | Up to the summit | Black rock, Stuffer camp in salvaged boilers, the airship above | Lava flows, eruptions, the rising pink flood | *armour + all* | Volcano arena: crater rim ring-out, eruption timer |

**Narrator lines, one per chapter start:**
1. "You woke up at the bottom of the world. It was very cold."
2. "Deeper than the ice was the heat. Up was still the only way."
3. "Daylight. Trees. A volcano. The airship waits at the top."
4. "The raiders' camp sits on the volcano. So does your ride home."
**Ending:** "You took back what was yours. And you yeeted everyone who said you couldn't." (then: "Now go yeet your friends.")

## Map design rules (all chapters)
- **Purpose-built, linear, readable.** Short platformer rooms strung in a line (corridor → skill room
  → checkpoint), gray-box blocks with pink hazard stripes on anything you must recoil across. Not the
  arena maps; they share only the art kit.
- **One verb per room, then combine.** Room A teaches it safely (foam pit below), room B needs it
  with a little risk, room C mixes it with an earlier verb.
- **Gates by mastery, not text.** A gap only a downward shot can cross, a ledge only a wall-bonk
  reaches, a door that opens when a target is hit mid-air. One prompt on screen at most, showing the
  player's own bound key or touch/gamepad button.
- **Generous checkpoints** every room; falling = instant respawn at the room start (under 1 s).
- **Two routes per skill room:** a safe slow route for flailers, a skill route (marked with a pink
  arrow decal) that is faster and hides a **lost blueprint page** or **gun part** collectible (a funny note + medal).
- **Mini boss every 2–3 rooms**, a full boss at chapter end. Bosses use only the moves taught so
  far, so a boss is a test, not a wall. Every boss has readable tells (a pink glow before an attack)
  and a 3-hit-phase health bar.
- **Length:** chapter about 10–15 minutes for a first-timer, 3–4 minutes for a speedrun (medal times).
- Campaign is optional: Quick Play is never locked. Chapter 1's first three rooms double as a
  90-second "Breakout" tutorial offered once from the menu.

## The gunblade spine (one per chapter)
Each chapter's **mini boss wields that chapter's gunblade**. Beat it and you **earn the blade**; the
rooms after the mini boss teach its moves, and **the chapter boss cannot be beaten without them**.
The guns from earlier rooms still matter, but the blade is the key.

| Ch. | Blade (earned from) | Moves you master | Why the chapter boss needs it |
|---|---|---|---|
| 1 | **Sakura** (Raider Rin's copy) | Slash-fire combos, dash slash | Combos interrupt the boss's slow wind-ups; dash slash is the only way past his hazard sweeps |
| 2 | **Reaper** (Hookjaw's copy) | Flips, hook and drag | Flips clear his floor hazards; hook-and-drag pulls his core out of armour to hit it |
| 3 | **Kaboomerax** (Big Bertha Boom's copy) | Rocket jumps, grenade slashes | Rocket jumps dodge his attacks and climb the arena; grenade slashes surge you forward and break pursuing drones |
| 4 | *all three* + **armour** | Armour types and matchups | Boss swaps armour each phase; pick the right blade or gun for it |

## Chapter 1: The Frozen Vault (ice dungeon) → take back the Sakura
*Look: ice over old brass machines; foam pits become snowdrifts. Slippery floors make every recoil slide further: the perfect place to learn the push.*

| Room | Skill | Gate / challenge |
|---|---|---|
| 1-1 Wake Up | Walk, jump, look, pick up | Climb out of the pit you were thrown into; salvage a broken Pea Pistol from a frozen raider camp |
| 1-2 Little Nudges | Hip fire pushes you opposite your aim | Shoot backward to slide across a frozen lake to a door |
| 1-3 Hop Scotch | Shoot down to hop; double hop | Ice ledges over snowdrifts |
| 1-4 Brace Yourself | Aimed vs hip fire; reload timing | Small targets from a crumbling ledge; reload mid hop chain |
| **Mini boss: Raider Rin** (stolen Sakura) | Uses hop + braced fire | She can barely control the blade: she dashes and slash-combos; you hop over the dash and shoot her back. **Drops the Sakura.** |
| 1-5 Combo Drills | **Sakura slash-fire combos** | Training dummies wind up slow swings (pink glow); a combo staggers them before the swing lands |
| 1-6 Hazard Run | **Dash slash** | Falling icicle curtains and closing frozen gates, too fast to jump; dash slash carries you through the gap |
| **Chapter boss: Wrecking Rex** | Combos + dash slash | Raider brute in a steam-powered digging suit with slow, telegraphed hammer swings: combo him mid-swing to stagger and open his core. Phase 2: he floods the floor with sweeping hazards; dash slash through them to reach the core. Reward: the Sakura blueprint and a map to the junkyard. |

## Chapter 2: The Magma Mines (lava caverns) → take back the Reaper
*Look: mine shafts, minecart rails, boilers, lava rivers. Tall shafts teach shotgun climbing; steam vents launch you; lava means instant respawn.*

| Room | Skill | Gate / challenge |
|---|---|---|
| 2-1 Boomstick 101 | Shotgun self-launch | Blast the floor to climb a shaft |
| 2-2 Pinball Wizard | Wall bounces, two blasts in mid-air | Zig-zag chimney; long gap over crushers |
| 2-3 Spin Cycle | Spin Doctor twist, scope, zoom knock-out | Snipe switches on a turntable; snipe a guard off a far ledge |
| **Mini boss: Hookjaw** (stolen Reaper) | Uses launch + sniping, Sakura still useful | Hooks you toward a press: blast away from the hook, snipe him from a bounce perch, combo him when stunned. **Drops the Reaper.** |
| 2-4 Flip Course | **Reaper flips** | Lava cracks, steam jets and runaway minecarts; flips clear them where a jump can't |
| 2-5 Hook Gym | **Hook and drag** | Hook crates onto pressure plates, drag guards off ledges into foam, hook-swing across gaps |
| **Chapter boss: The Crusher** | Flips + hook and drag | Raider mine-mech built from a giant drill boiler. Its floor fills with hazard waves: flip over them. Its core sits behind armour shutters: **hook the core and drag it out**, then hit it. Phase 2: drag its feeder bots into its own press. Reward: the Reaper blueprint, and the way to the factory where they copy blades. |

## Chapter 3: The Jungle Ruins (jungle mountainside) → take back the Kaboomerax
*Look: overgrown steampunk ruins, vines, rope bridges, waterfalls. Tall ruined towers are for rocket jumps; the raiders chase you through the trees.*

**Kaboomerax (already in the game, renamed from Rocket Axe 2026-11-28):** fires rockets *and*
grenades. Rocket at your feet = rocket jump; F + Fire = grenade slash (leap and forward surge that
blasts what it hits).

| Room | Skill | Gate / challenge |
|---|---|---|
| 3-1 Grenade Arc | Thrown grenades, aimed vs hip, trajectory guide | Lob grenades over walls onto switches |
| 3-2 Hold the Line | Yeet Shield, rear weakness; healing | Turret hallway; heal mid-gauntlet |
| **Mini boss: Big Bertha Boom** (stolen Kaboomerax) | Uses shield, grenades, Sakura, Reaper | She rocket jumps away and grenade-slashes at you: shield the slash, hook her down out of the air. **Drops the Kaboomerax.** |
| 3-3 Scrap Tower | **Rocket jumps** (climb, dodge) | Ruined tower in the jungle; falling stones must be dodged mid-climb |
| 3-4 Chase Yard | **Grenade slashes** (forward surge, destroy pursuers) | Raiders on steam bikes chase you down a jungle gorge; surge forward and smash them |
| **Chapter boss: The Copycat** (the gang's inventor) | Rocket jumps + grenade slashes | Collapsing ruin on the mountainside. His ground slams and molten sweeps are dodged only by rocket jumping, and climbing to the next tier needs rocket jumps too. Phase 2: he sends copy-drones after you; grenade-slash through them to reach him. Reward: the Kaboomerax blueprint. All three blades are yours again: time to get out. |

## Chapter 4: The Volcano → armour and everything together
*Look: black rock, lava flows, a raider camp built from boilers, the Smith airship circling the summit. The pink powder flood rises behind you on the last climb.*

**Armour (from the design doc's Future systems):** damage types Bullet / Slash / Blast; armour
None, Modern vest, Medium, Chainmail, Plate. Vests shrug off bullets, plate shrugs off slashes, heavy
armour can't escape by recoil, so blasts, ledges and ring outs beat it. Visible at a glance: clanks
and sparks on deflected slashes, a dull thud on bullets into vests.

| Room | Skill | Gate / challenge |
|---|---|---|
| 4-1 Read the Armour | Damage types | Raiders in vests, chainmail and plate; one weapon fails on each, a tooltip shows why once |
| 4-2 Heavy Problem | Heavy armour weakness: knockback, ledges, lava | Plate-wearing raiders can't be cut: hook them into lava or blast them off the crater rim |
| 4-3 Suit Up | Wearing armour yourself and the recoil trade-off | Plate makes a crossing safe but stops your launch; swap at stations to clear each part |
| 4-4 Copter Up | Gatling Copter: hover, overheat | Shaft climb with overheat vents |
| **Mini boss: The Tape Twins** | All three blades vs two armours | One in plate with a Reaper, one in a vest with a Sakura: shoot the plate one, slash the vest one, or hook one into the other's blast |
| 4-5 Rising Tide | Everything, timed | Climb the volcano ahead of the rising pink flood; skill routes use every blade |
| **Final boss: King Kludge, the Stuffer boss** | All moves + armour matchups | Wears every piece of stolen armour in a recoil-powered suit that swaps armour each phase. P1 vest: Sakura combos and dash slash past sweeps. P2 chainmail: Reaper flips over hazards, hook-drag his core. P3 plate: rocket jumps to dodge, grenade slashes and blasts (blast beats plate). P4 armour shattered, he flees toward the airship on a rocket boiler: Gatling Copter chase, finish with a Yeetreap off the summit. |

**Epilogue (15 s):** the airship lifts you off the volcano with every blueprint. Narrator: "Now go yeet your friends."

## Boss design rules
- Mini boss = the blade's showcase. The player sees every move it will teach before owning it.
- Chapter boss = the blade's exam. It must be **unbeatable without the chapter's blade moves**, but
  forgiving with them; guns from that chapter help, never replace.
- Readable tells: pink glow 0.6 s before an attack, a sound cue, a caption.
- Funny failures: hooked into a press, launched by your own grenade. Reuse `HighlightRecorder` for "Yeet of the Fail".
- Three medals per boss (time / no heals / no hits).

## Build cost and reuse
New system this needs: **armour** with damage types (also affects Party mode: decide with an ADR
whether it ships there). The Kaboomerax already exists.
Reuses: weapons, gunblades, bots' brain (as boss pattern controllers), dummies, HighlightRecorder,
captions, tuning in `src/core/yeet/tuning.ts`. New: a linear level format (rooms, checkpoints, gates,
triggers) in data files, a boss pattern script runner, ~25 narrator lines, poster decals.
**Prototype first:** Chapter 1 rooms 1-3, Raider Rin, room 1-6 and Wrecking Rex (one full blade arc), in gray box, then playtest
before building the rest.

## Open questions for BAMF69
1. Name and look for the inventor? (Silent, or a few funny lines?)
2. Should the Stuffers stay clumsy and funny, or be a bit more threatening?
3. Narrator: real voice, or captions only (smaller download)?
4. Should Smiths vs Stuffers become a team mode once the story sets them up?
5. Should gunblades unlock permanently for Party mode after Chapter 3, or stay available to everyone?
