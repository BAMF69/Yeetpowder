# Per-operator grip offsets

`data/yeet/operator-grip-offsets.json` nudges the shared third-person grips for one operator, weapon and model detail
(`hd` or `low`); code in `src/game/yeet/operatorGripOffsets.ts`. Kits share their operator's offsets.

How the numbers were made (2026-12-13, second pass): an in-page solver in the grip editor (open it with
`?play&art-preview=approved&grip-editor&operator-detail=hd|standard`; the Dev hooks are `window.__gripBody` and
`window.__setOffsets(table)`). For each operator, detail, weapon and stance it measures where the hand mesh sits
relative to the gun's grip point (`gripGap`) and moves the hand offsets until that matches Vanguard's. The Pea Pistol's
right hand is matched on the hand's high, forward extent instead (`gripGap("right", "extent")`: the rigs have no
finger bones, and a trigger finger is the hand's top front part). The ready and aimed stances are solved apart:
`position` is the ready nudge, `aimed` the aimed one, blended by aim like the shared grips. A stance is stored only if
every driven hand ends within 1.2 cm of Vanguard's; otherwise that stance keeps the shared grip. Aimed stances may also
carry a `gun` nudge (at most 4 cm) that straightens a folded trigger arm. Ready-pose gun moves were tried and dropped:
the reach metric lowered the Rocket Launcher and Gatling to the hip. Not covered: left hands the shared grip does not
drive (Boomstick, Spin Doctor, Gatling in the ready pose), the Yeet Shield, gunblade special states.
The editor's "Edit this operator's offset" tick edits these numbers live (the position sliders follow the Aimed pose
tick); "Export offsets" downloads the file. The editor keeps its edits in the browser (localStorage): clear them, or
Reset adjustment, before exporting grips.
