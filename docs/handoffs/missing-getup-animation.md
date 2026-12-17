# Handoff: get-up animation sometimes missing (explore and fix)

**Reported 2026-12-17 (BAMF69, playtest on yeetpowder.com):** "still missing a getup animation when I got knocked down
by a flying tank. fell down after a spin doctor shot and teleported from lying down to standing without a getup
animation." Earlier report (fixed, PR 119): "my character is just standing still" when getting up after a shield bash.

## What is known
- Normal hit tumble works: `?play&level=sandbox&tumble=hit&offline` shows lying, then sitting up (checked in the browser pane).
- Sim side (`src/core/yeet/sim.ts`, tumble end near the `pl.tumbleAge > 0 && pl.dead === 0` block, ~line 1222): landing
  picks a get-up via `pickGetUp` / `matching` (`sniperBackFall` -> "back", `grenadeRecovery` -> "front"), sets
  `getUp`, `getUpId`, emits `getUp`; otherwise emits `recover` with no get-up. A throwaway fuzz (300 seeds: Spin
  Doctor recoil fall with `backFallChance` 1, then a rocket blast at a random time, including mid-lie) found NO state
  that recovered without a get-up. So if the bug is real in matches, suspect the renderer or a mode the fuzz missed.
- Fixed in PR 123 (0.2.13): Tutorial revives you in place (`level.reviveInPlace`, `respawnPlayer`) and used to stand you
  up with no get-up. Now starts a "hit" get-up. This matches the symptom, but BAMF69 was not asked which mode it was.
- Render side: `src/game/YeetWorld.ts` ~2408-2440 (`wantThird`, `faceDown`, `onBack`, `bodyRoll`, `settleRoll`),
  `src/game/yeet/operativePose.ts:320` (`getUp` pose input needs `getUp > 0 && getUpId >= 0`),
  `src/game/yeet/clipLayer.ts:149-186` (the clip plays only if its source glb has loaded: `this.getUps.has(...)`;
  otherwise silently no get-up), `src/game/yeet/operative.ts` (clips exist only after `useSkin`; a figure with no skin
  yet has no get-up).

## Hypotheses to test, in order
1. Which mode/operator was it? Ask BAMF69 (Tutorial? Quick Play? which operator, third-person camera?). The Tutorial
   has exploding trucks/tanks and a Spin Doctor lesson; revive-in-place is the prime suspect (now fixed).
2. Clip not loaded: `loadOperatorMoves` (public/assets/models/meshy/operator-moves.glb) still loading when the knock-down
   happens, or failing; `Log.warn("art", "operator moves ... did not load")` would show. Check first seconds of a match,
   slow connections, and `ready` (`clipLayer.ts`).
3. Other operators: the clips are retargeted from the Meshy rig (`Retargeter`). Force a get-up on every operator
   (`?tumble=hit` with each operator) and look for ones that do not play it (Viking, Ninja, Alien, Black Widow...).
4. A second hit during lying/get-up (tank blast) restarts the tumble (`startTumble` zeroes `getUp`); check the pose
   across that restart, and `knockDowns` skipping players with `tumbling > 0`.
5. Remote bodies (`this.others`, ArenaWorld, kill cam): get-up state must travel in snapshots (`getUp`, `getUpId`,
   `getUpLength` in `PlayerState`; `operativePose.ts` notes "missing from an older build").
6. Reduce-motion (`shell.settings.access.reduce_motion`) skips the third-person pop-out: confirm the get-up still shows.

## How to work
- Start from latest `origin/main` (`git switch -c fix/getup-explore origin/main`); one change at a time (SOP-02).
- Dev server: `preview_start killstreaks-vite` (port 5184); stop it before `python tools/dev.py check` (npm ci).
- Reproduce with a screenshot sequence (0.3 s apart) as the sandbox `?tumble=hit` check did; add `?tumble=hit` variants.
- Done: a failing test or a recorded screenshot sequence that shows the missing get-up, then the fix; `check`, `test`
  and `smoke` pass; PATCH version bump + CHANGELOG entry (CLAUDE.md).

## Result (2026-12-17, branch fix/getup-explore, 0.2.14)
- Reproduced with the new `?play&level=sandbox&tumble=back&offline` (the Spin Doctor back fall). The sim was right;
  the renderer was not. `ClipLayer.update` faded the get-up in with `bodyTarget > body ? in : out`, so once the weight
  reached exactly 1 the next frame took the fade-out branch (1 -> 0.67 at 10 fps, 0.94 at 60 fps). The drawn hips
  jumped between the clip (0.18 m) and the standing code pose (0.45 m) every frame: "squirming", then standing.
- Fix: `getUpWeight` (clipLayer.ts) holds 1 while a get-up plays and starts it at full weight (the world snaps the
  root upright that frame, so a fade-in flashed the upright pose). Measured after: hips 0.15 -> 0.18 (sitting up)
  -> 0.97 m, smooth. Test: tests/clipLayer.test.ts "get-up weight".
- Not checked: hypotheses 3 to 6 above (other operators, a second hit mid get-up, remote bodies, reduce motion).
