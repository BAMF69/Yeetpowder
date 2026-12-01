#!/usr/bin/env python3
# ---------------------------------------------------------------------------
# mixamo_to_glb.py
# Purpose : Turns a folder of Mixamo FBX downloads (FBX Binary, Without Skin, 30 fps, no keyframe reduction) into one
#           .glb of clips on one skeleton, every bone kept, fingers included (Mixamo's full rig is 65 bones: the
#           hands carry thumb, index, middle, ring and pinky chains), for the Animation Lab and the bake.
# Usage   : "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b --factory-startup \
#             --python tools/blender/mixamo_to_glb.py -- <fbx folder> <out.glb>
#           e.g. -- assets_src/mixamo ../animations/mixamo_clips.glb   (the lab lists every .glb in ../animations)
# Notes   : Each FBX becomes one clip named after its file ("Pistol Run.fbx" -> "Pistol Run"); files in subfolders
#           (an unzipped pack: _packs/Pro Rifle Pack/run left.fbx) are named "<folder> / <file>" ("Pro Rifle Pack /
#           run left"), so packs with the same file names do not clash. Files with no animation (X Bot) are skipped. The first file's armature is kept; every later file's action is moved onto it and its own
#           armature deleted (all Mixamo downloads share the bone names). Meshes are removed (a With Skin file
#           works too). The skeleton is exported with a one-triangle mesh skinned to every bone so the glTF has a
#           skin: three.js only makes Bones for a skin's joints, and the game's retarget looks for Bones.
#           Mixamo FBX are in centimetres with a 0.01 armature scale: kept as imported (the retarget works in the
#           model root's space, so scale does not matter). Prints MIXAMO_TO_GLB <clips> <bones> <fingers> at the end.
# Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-29
# ---------------------------------------------------------------------------
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy_common as bc  # noqa: E402

FINGER_WORDS = ("thumb", "index", "middle", "ring", "pinky")


def args() -> tuple[Path, Path]:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if len(argv) != 2:
        print("usage: blender -b --python mixamo_to_glb.py -- <fbx folder> <out.glb>")
        bc.end_process(bpy, 2)
    return Path(argv[0]).resolve(), Path(argv[1]).resolve()


def clear_scene() -> None:
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)


def import_fbx(path: Path) -> tuple[bpy.types.Object, bpy.types.Action | None]:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=str(path), automatic_bone_orientation=False, ignore_leaf_bones=False)
    new = [o for o in bpy.data.objects if o not in before]
    arm = next((o for o in new if o.type == "ARMATURE"), None)
    if arm is None:
        raise RuntimeError(f"{path.name}: no armature")
    for o in new:  # a With Skin download brings the character mesh: not needed
        if o.type == "MESH":
            bpy.data.objects.remove(o, do_unlink=True)
    action = arm.animation_data.action if arm.animation_data else None
    return arm, action


def assign(arm: bpy.types.Object, action: bpy.types.Action) -> None:
    """Puts action on arm as its active action (Blender 4.4+ slotted actions: pick or make a slot for it)."""
    arm.animation_data_create()
    arm.animation_data.action = action
    if hasattr(arm.animation_data, "action_slot") and getattr(action, "slots", None):
        if arm.animation_data.action_slot is None:
            arm.animation_data.action_slot = action.slots[0]


def add_skin_carrier(arm: bpy.types.Object) -> None:
    """A one-triangle mesh skinned to every bone: makes the exporter write a skin listing them all."""
    mesh = bpy.data.meshes.new("skin_carrier")
    mesh.from_pydata([(0, 0, 0), (0.001, 0, 0), (0, 0.001, 0)], [], [(0, 1, 2)])
    obj = bpy.data.objects.new("skin_carrier", mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = arm
    for b in arm.data.bones:
        b.use_deform = True
        g = obj.vertex_groups.new(name=b.name)
        g.add([0, 1, 2], 1.0 / max(1, len(arm.data.bones)), "REPLACE")
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm


def main() -> None:
    src, out = args()
    files = sorted(src.rglob("*.fbx"), key=lambda p: str(p.relative_to(src)).lower())
    if not files:
        print(f"no .fbx files in {src}")
        bc.end_process(bpy, 1)
    clear_scene()
    base = None
    actions: list[bpy.types.Action] = []
    for f in files:
        arm, action = import_fbx(f)
        if action is None:
            print(f"[skip] {f.name}: no animation")
            bpy.data.objects.remove(arm, do_unlink=True)
            continue
        action.name = f.stem if f.parent == src else f"{f.parent.name} / {f.stem}"
        action.use_fake_user = True
        actions.append(action)
        if base is None:
            base = arm
            base.name = "Armature"
        else:
            missing = {b.name for b in arm.data.bones} - {b.name for b in base.data.bones}
            if missing:
                print(f"[WARN] {f.name}: {len(missing)} bones the first file lacks (e.g. {sorted(missing)[:3]}): their keys are dropped")
            bpy.data.objects.remove(arm, do_unlink=True)
    if base is None or not actions:
        print("nothing to export")
        bc.end_process(bpy, 1)
    scene = bpy.context.scene
    bc.conform_clip_fps(bpy, scene, actions)
    for a in actions:  # every action on the base armature once, so each has a slot for it
        assign(base, a)
    assign(base, actions[0])
    add_skin_carrier(base)
    out.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out), export_format="GLB", export_animations=True, export_animation_mode="ACTIONS",
        export_force_sampling=True, export_skins=True, export_morph=False, export_materials="NONE",
        export_def_bones=False, export_optimize_animation_size=False, export_yup=True,
    )
    bones = [b.name for b in base.data.bones]
    fingers = [b for b in bones if any(w in b.lower() for w in FINGER_WORDS)]
    print(f"MIXAMO_TO_GLB clips={len(actions)} bones={len(bones)} fingers={len(fingers)} -> {out}")
    bc.end_process(bpy, 0)


if __name__ == "__main__":
    main()

# ---------------------------------------------------------------------------
# End of mixamo_to_glb.py
# ---------------------------------------------------------------------------
