# Handoff prompt: Level Builder (paste into a new agent session)

You are picking up the **community level builder** for Yeetpowder (Three.js + TypeScript + Vite, repo at
`C:\Users\shane\Documents\Claude\Yeetpowder`). Read `CLAUDE.md`, `docs/HANDOFF.md`, `docs/ENGINE.md`, then the full
plan in `docs/LEVEL_BUILDER_PLAN.md`. That plan is the spec.

Context:
- The game stays at the **Vertical slice** tier. Elaina asked for this builder as a side track while the slice
  playtests are blocked. Do not run `/next-tier`. The workshop/uploads/sharing ideas are Parking-lot only; do not build them.
- Phase: **prototype first**. Get an ugly editor working end to end before polishing.
- The work tree has other uncommitted work in it. Do not reset, stash or overwrite files you did not create or edit for this
  task. Create a branch `feat/level-builder` before editing, and do not commit, push or merge unless Elaina asks
  (merges to main always need her OK).
- Stop any running dev server before dependency changes (`dev.py check` may run `npm ci`). Add no new dependencies.

Your task, in order:
1. Before writing code, confirm the four open questions at the bottom of the plan with Elaina (ramps as steps,
   per-spawn weapon auto-fill on 8-player custom maps, bots only when reachability passes, no touch editing). Use her answers.
2. Build step 1 of the plan: `src/core/yeet/levelDoc.ts` (types, piece catalog, `validateLevelDoc`, `docToLevel`,
   `docFromLevel`) with Vitest tests, including a round-trip of every built-in level's collision boxes.
3. Build step 2 (pure undo/redo history plus tests) and step 3 (EditorWorld skeleton: fly camera, grid, place/delete
   boxes, Test Play into ArenaWorld and back). Capture `python tools/dev.py smoke --screenshot
   captures/progress/NN-editor-<what>.png`, look at the picture yourself, and post a one-line link.
4. Continue with steps 4 to 6 only if steps 1 to 3 are green. Then stop and hand the editor to Elaina to try.

Rules that matter:
- Tunables live in `tuning.ts` or one constants module. Every system gets a debug toggle or log channel (`editor`).
- Small files, one responsibility each. File headers follow `docs/STYLE.md`.
- Done means `python tools/dev.py check` and `test` pass, plus `smoke` because you add a world loaded at boot.
- Write an ADR for the LevelDoc format and handshake transfer (`/adr`). Update ARCHITECTURE.md, ROADMAP and HANDOFF.
- A level is data only. Never evaluate user content as code. Validate and size-cap every doc before use, on the
  server too.
