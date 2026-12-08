# HD operator source staging

These unrigged source GLBs are staged in `assets_src/hd-operators/` for Blender
rig-transfer experiments. They are not runtime assets and do not replace the
existing low-resolution operators. Triangle counts were read from the GLBs.

| Operator | File | Triangles | Source |
| --- | --- | ---: | --- |
| Alien | `Meshy_AI_Alien_T_Pose_20261206_image-to-3d-texture_remesh_tri.glb` | 15,000 | Shane's generation |
| Vanguard / original tactical | `Meshy_AI_Tactical_Character_20261206_image-to-3d-texture_remesh_tri.glb` | 15,421 | Shane's generation |
| Samurai | `Meshy_AI_Realistic_or_stylized_3D_samurai_warrior_20261125_texture.glb` | 10,000 | Source supplied by Shane; verify provenance |
| Ninja | `Meshy_AI_Ninja_20261206_image-to-3d-texture_remesh_tri.glb` | 15,000 | [zhanyuanyao, CC0](https://www.meshy.ai/posts/t-pose-ninja-rig-ready-character-01a0c2e4-c372-721d-a5be-ff730a7fec5a) |
| Black Ops | `Meshy_AI_Shadow_Vanguard_20261206_texture_remesh_tri.glb` | 15,562 | [lilly9reilly, CC0](https://www.meshy.ai/posts/Shadow-Vanguard-01a02fd6-b674-7cdd-8da3-4c3888b3eca2) |
| Tactical Operator | `Meshy_AI_Tactical_Operator_20261206_texture_remesh_tri.glb` | 15,000 | [bitstyler, CC0](https://www.meshy.ai/posts/01999629-98d4-7ab1-b7d8-58b6af0c531f) |
| Black Widow | `Meshy_AI_Tactical_Shadow_20261206_texture_remesh_tri.glb` | 15,000 | [DwiBaktiNDev, CC0](https://www.meshy.ai/posts/undercover-mercenary-game-ready-3d-tactical-character-01a00f71-043c-73e1-b561-1195cd9c7dc0) |

All seven source GLBs contain textures but no skins. Transfer the matching
existing operator rig and weights, validate animation and weapon grips, and
preserve low-resolution assets for low-end devices and distance LOD. The robot
HD source is not yet available. Existing rigged donor models and mappings are
recorded in `docs/licenses/operator-sources.json` and `src/net/profile.ts`.

## 2026-12-06: rig transfer results

Method: `tools/hd_rig_transfer.py` (Blender 5.3, headless) imports the donor and the HD mesh, scales the HD
mesh uniformly to the donor's height and centres it with the donor at its rest pose, copies weights
(Data Transfer, nearest face interpolated), removes left/right cross-bleed, caps influences at 4 and normalizes them,
resizes textures to 2048 px JPEG and exports. The donor skeleton, bind pose, joint names and clip are kept as they
are. Afterwards, `tools/hd_child_order.mjs` restores the donor's child order: Blender's export reorders it, and
`operativeSkin.ts` aims the Head bone at its first child, which pitched every head 90° forward until fixed.

| HD source | Donor | Fit mean / p95 (mm) | Bytes | Status |
| --- | --- | ---: | ---: | --- |
| Alien | alien-t-pose | 1.2 / 2.7 | 1,015,288 | Ships: `public/assets/models/operators-hd/alien-t-pose.glb` |
| Tactical Character | meshy/operative (navy, ember, mint, violet) | 1.9 / 5.4 | 1,627,192 | Ships: `operators-hd/operative.glb` |
| Ninja | ninja | 2.6 / 6.6 | 1,535,272 | Ships |
| Tactical Operator | tactical-operator | 5.1 / 14.3 | 2,397,896 | Ships |
| Tactical Shadow | tactical-shadow-4000 (Black Widow) | 2.1 / 5.7 | 1,447,436 | Ships |
| Shadow Vanguard | shadow-vanguard (Black Ops) | 4.5 / 12.4 | 2.3 MB | Ships. The donor's own weights tear into spikes, so this one uses `auto` mode: Blender bone-heat weights on a welded proxy, copied to the HD mesh. The low-res Black Ops still has the spikes. |
| Samurai | samurai-warrior | 17.4 / 40.2 | 2.0 MB | Ships (BAMF69 approved 2026-12-06): a different design from the donor |

Fit is the distance from HD vertices to the donor surface. The JSON reports are in `assets_src/hd-operators/rig-reports/`.
Robot: no HD source yet.

## Quality setting and distance LOD
- Settings > Display > Operator detail: Auto (the default) means HD on the high render tier only, so phones,
  weak machines and TV sticks never fetch HD. HD forces HD on; Standard is low-res only. It is stored as
  `display.operator_detail`, an extra key the settings loader keeps, so the kit's golden schema is unchanged. Test override: `?operator-detail=hd|standard`.
- Per figure (`src/core/operatorDetail.ts`): HD within 12 m, low-res beyond 16 m, and 1.5 s minimum between switches.
  HD files load only when a figure first comes close. If an HD file fails, the figure wears its low-res model. `?debug`
  logs `OPERATOR_DETAIL <id> <hd|low> at <m>`.
- HD is a local render choice. Profiles and the network protocol do not change, so other clients see the same operator.
- First person wears HD whenever HD is allowed, since it is always close (viewmodel.ts requestSkin).
- First-person arm reach (firstPersonSkin.ts): on far forward grips such as the Gatling's, the arm now stretches
  (joint offsets lengthened, at most MAX_ARM_STRETCH = 1.45x) before the shoulder slides. Sliding used to show the
  cut end of short arms (Ninja, Black Widow).
- Not covered: the respawn/menu portrait icons and offline bots without a profile keep the low-res skin.

## 2026-12-07: new Viking
BAMF69's "Tattooed Viking Warrior" (Meshy: 2,500-triangle remesh and 14,223-triangle HD) replaces the community
Viking under the same id, `samurai-titan`, and is back in the picker. The old Viking's skeleton was tried first and
rejected: its hands rest 15 cm below this mesh's arms, so guns floated clear of them. Both meshes now use the
Soldier's skeleton with the arm joints moved onto the mesh (`rig-reports/samurai-titan-joints.json`):
`blender -b -P tools/hd_rig_transfer.py -- public/assets/models/operators/soldier.glb <mesh> <out> 1024 <report> transfer <joints.json>`,
then `node tools/hd_child_order.mjs public/assets/models/operators/soldier.glb <out>`.

**Paint (2026-12-08):** after rigging, both Viking meshes go through `node tools/art/viking_paint.mjs <original-hd.glb>
<cartoon.glb> <original-low.glb> <out-hd.glb> <out-low.glb>` (outputs: the HD runtime file and the rigged source), then
`tools/prepare_operators.py` makes the low runtime copy. The photo-real originals are in git at 24039b6, the cartoon in
`assets_src/approved-art/operators/viking-paint/`. A re-rigged mesh needs this step again; its face and tattoo
coordinates are this Viking's own.
