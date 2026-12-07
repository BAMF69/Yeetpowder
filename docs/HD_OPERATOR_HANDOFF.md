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
