"""Export the remaining local weapon animation rigs from the owner's low-poly pack."""

import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from prepare_rocket_rig import anchor, fit_mesh, import_low_poly_mesh, isolate
from split_gun import AXIS, tris


def pivot(body, name, position, cut):
    joint = anchor(name, *position)
    isolate(body, f"{name}_mesh:{cut}", joint)
    return joint


def prop(path, width, name):
    old = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    added = set(bpy.data.objects) - old
    mesh, = [obj for obj in added if obj.type == "MESH"]
    if tris(mesh) > 3500:
        raise ValueError(f"Expected low-poly {name}")
    if name != "shield":
        fit_mesh(mesh, width)
        for obj in added - {mesh}:
            bpy.data.objects.remove(obj, do_unlink=True)
    mesh.name = name
    return mesh


def prepare(name, body, source):
    if name == "shotgun":
        hinge = pivot(body, "barrel_hinge", (.015, .052, 0), "x<0.015")
        anchor("moving_grip", -.45, -.062, .04, hinge)
    elif name in ("sniper", "reaper"):
        if name == "sniper":
            magazine = pivot(body, "magazine_pivot", (.313, -.07, 0), "y<-0.072&x>0.232&x<0.397")
            bpy.ops.mesh.primitive_cube_add(size=1)
            insert = bpy.context.object
            insert.name = "magazine_insert"
            insert.parent = magazine
            insert.location.z = .048
            insert.scale = (.107, .061, .142)
            mat = bpy.data.materials.new("Magazine insert")
            mat.diffuse_color = (.023, .025, .03, 1)
            insert.data.materials.append(mat)
        else:
            magazine = pivot(body, "magazine_pivot", (.275, -.122, 0), "y<-0.122&x>0.177&x<0.370")
        anchor("moving_grip", .025, -.12, .055, magazine)
    elif name == "sakura":
        cylinder = pivot(body, "cylinder_pivot", (.24, .065, 0), "x>0.130&x<0.350&y>-0.058&y<0.155")
        anchor("moving_grip", .02, -.062, .075, cylinder)
    elif name == "axe":
        AXIS["q"] = (Vector((-.82, 0, 1)).normalized(), 1)
        can = pivot(body, "canister_pivot", (-.052, .128, .046), "q>0.146&x>-0.349&x<0.062&y>0.105")
        anchor("canister_grip", -.115, .127, .034, can)
        shell = prop(source / "rocket-launcher-ammo-multiplayer-sub1k.glb", .49, "axe_rocket_ammo")
        socket = anchor("axe_rocket_pivot", -.87, -.10, .047)
        shell.parent = socket
        anchor("moving_grip", -.04, -.045, .045, socket)
        anchor("axe_grenade_muzzle", .872, .365, .047)
    elif name == "grenade":
        AXIS["a"] = (Vector((1, 0, 1)).normalized(), 1)
        AXIS["d"] = (Vector((1, 0, -1)).normalized(), 1)
        AXIS["h"] = (Vector((1, 0, .36)).normalized(), 1)
        # The ring is fused into the textured surface at several depths. Extend the cut through its back edge.
        pin = pivot(body, "pin_pivot", (.30, .52, .24), "z>0.088&x>0.037&x<0.576&y>0.230&y<0.800&a>0.295&a<0.858&d>-0.423&d<0.137")
        anchor("moving_grip", .005, .014, .04, pin)
        # One pivot carries both sides of the bent handle. The lower cut stays outside the grenade body's silhouette.
        handle = pivot(body, "handle_pivot", (.32, .891, .031), "y<0.18&x>0.535")
        isolate(body, "handle_upper:y>0.18&h>0.511&x>0.26", handle)


def main():
    source, out = map(Path, sys.argv[sys.argv.index("--") + 1:])
    out.mkdir(parents=True, exist_ok=True)
    for name, pattern in {
        "shotgun": "double_barrel_shotgun", "sniper": "Sci_Fi_Sniper_Rifle", "reaper": "Scythe_Sniper_Rifle",
        "sakura": "Revolver_Katana", "axe": "heavy_cannon_cleaver", "grenade": "Fragmentation_Grenade",
    }.items():
        archive, = [path for path in source.glob("*.zip") if pattern.lower() in path.name.lower()]
        body = import_low_poly_mesh(archive, f"{name}_body")
        prepare(name, body, source)
        export(out, name)
    for name, path in [
        ("shield", "yeet-shield-sub2k.glb"), ("axe-grenade", "kaboomerax-grenade-launcher-ammo-multiplayer-sub1k.glb"),
    ]:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        prop(source / path, .29, name)
        export(out, name)


def export(out, name):
    bpy.ops.export_scene.gltf(filepath=str(out / f"{name}-animation-low.glb"), export_format="GLB",
                             export_image_format="JPEG", export_jpeg_quality=90, export_animations=False)


if __name__ == "__main__":
    main()
