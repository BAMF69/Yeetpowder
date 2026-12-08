# Production

> Live since 2026-12-07 (greenlight). Scope comes from this backlog and the GDD Content list.
> Progress is counted in items and content, never dates. Claude reads the Backlog at session start.

## Milestones (scope, no dates)
| Milestone | Exit criteria | Status |
|---|---|---|
| Alpha | Every MVP system is in and playable (placeholder content is fine); a playtest of the whole loop | systems in and played with others; not signed off |
| Beta | All MVP content is in; no known crash; saves and settings work; a playtest by someone new to the game | |
| Release candidate | `/release-check` green (SOP-06) | |

Each milestone ends with a playtest (`/playtest-report`). If a system stops being fun, mark it in the Backlog as
`back to prototyping` and treat it as a toy until it is fun again.

## Backlog
Sizes: **S** (a session or less), **M** (a few sessions), **L** (split it before starting). Status: `todo`, `doing`,
`done`, `cut`, `back to prototyping`. New ideas that serve a pillar land here with a size; you decide if they go
into a milestone. Ideas outside the pillars go to the ROADMAP Parking lot.
| Item | Pillar | Size | Milestone | Status |
|---|---|---|---|---|
| Third-person movement, jump and landing animation | Funny first | M | Beta | todo |
| Hit, knockout, get-up and celebration animation | Funny first | M | Beta | todo |
| Weapon handling: reload, switch, throw, slash; rocket and Reaper grips | Every shot is a move | M | Beta | todo |
| Industrial Yard layout and polish | Every shot is a move | M | Beta | todo |
| Junkyard layout and polish | Every shot is a move | M | Beta | todo |
| Shark Island layout and polish (bots recoil out of the water) | Funny first | M | Beta | todo |
| Coliseum layout and polish | Every shot is a move | M | Beta | todo |
| Missing effects: footsteps, jump, landing, switch, reload details | Funny first | M | Beta | todo |
| Mix pass: guns, announcer, music; sound captions checked | Funny first | S | Beta | todo |
| Operator lineup final, then per-operator voice barks | Funny first | M | Beta | todo |
| First match under 15 MB (measured about 19 MB uncompressed, 2026-12-07) | Instant play | M | Release candidate | todo |
| Hosted room backend for public internet matchmaking (ADR 0005) | Instant play | M | Release candidate | todo |
| Replace or relabel placeholder asset rows A-0001, A-0006 to A-0009 | Release gate | S | Release candidate | todo |
| Fill the blocked-word list (`src/net/profile.ts`) and release env vars | Release gate | S | Release candidate | todo |

## Content progress
One row per line of the GDD Content list. A piece moves greybox -> playable -> final; "final" means it meets the
definition of done below.
| Content | Target | Greybox | Playable | Final |
|---|---|---|---|---|
| Release arenas | 4 | 0 | 4 | 0 |
| Weapons and gear | 6 or more | 0 | all in | 0 |
| Music | menu and 4 arenas | 0 | 5 | 0 |
| Sound effects | movement, weapons, impacts | some missing | rest | 0 |
| Operator animation sets | `data/animation_grid.json` | code poses | partial | 0 |

Definition of done for a content piece: playable start to end, its validator or bot check passes (if the game has one),
final or approved placeholder art and audio logged in `docs/ASSET_LOG.md`, played once by a human.

## Risks (keep to about five)
| Risk | Why it matters | What we do about it |
|---|---|---|
| Animation clip source: the earlier Mixamo downloads are gone | Animation work cannot start without a source | Settle the source (Mixamo, Meshy or code) first; log licences |
| More art and sound grows the download | Breaks the instant-play pillar | Check the build size with each content change |
| Phone and TV performance | Couch and phone play are the party pitch | Measure on real devices at each milestone |
| Level changes break bot routes and tuned launches | Bots and launch routes depend on collision | Run the level and bot tests with every layout change |

## Cut list
What was cut and why (one line each). Cutting is how games ship.

