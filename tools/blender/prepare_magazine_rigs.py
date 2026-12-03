"""Build ignorable low-poly pistol and Gatling Blender-to-glTF preview rigs."""

import sys
from math import cos, pi, sin
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from prepare_rocket_rig import anchor, blender_point, import_low_poly_mesh, isolate
from split_gun import AXIS


def magazine_pistol(body):
    slide = anchor("slide_pivot", 0, 0, 0)
    magazine = anchor("magazine_pivot", .67, -.64, 0)
    AXIS["s"] = (Vector((-.142, 0, 1)).normalized(), 1)
    isolate(body, "slide:y>0.400", slide)
    isolate(body, "magazine_base:s<-0.724", magazine)
    bpy.ops.mesh.primitive_cube_add(size=1)
    sleeve = bpy.context.object
    sleeve.name = "magazine_insert"
    sleeve.parent = magazine
    sleeve.location = blender_point(0, .151, 0)
    sleeve.scale = (.29, .138, .39)
    sleeve.rotation_euler.y = .24
    material = bpy.data.materials.new("Magazine insert")
    material.diffuse_color = (.055, .056, .062, 1)
    sleeve.data.materials.append(material)
    anchor("magazine_grip", -.055, -.025, .038, magazine)


def magazine_copter(body):
    drum = anchor("magazine_pivot", .63, -.07, 0)
    # The disc is round in the Y/Z plane. Follow its rim into the central mount instead of cutting across its crown.
    center_y, center_z, radius = -.167, .007, .306
    drum_planes = ["x>0.455", "x<0.824"]
    normals = "abcdefghijkl"
    for index, key in enumerate(normals):
        angle = index * 2 * pi / len(normals)
        y, z = cos(angle), sin(angle)
        AXIS[key] = (Vector((0, -z, y)), 1)
        limit = y * center_y + z * center_z + radius
        drum_planes.append(f"{key}<{limit:.5f}")
    isolate(body, "drum:" + "&".join(drum_planes), drum)
    anchor("magazine_grip", .02, -.23, .12, drum)
    barrels = anchor("barrel_pivot", 0, .113, .013)
    isolate(body, "barrels_front:x<-0.466", barrels)
    isolate(body, "barrels_rear:x<0.125&x>-0.365&y>-0.025&y<0.269&z>-0.133&z<0.146", barrels)


def main():
    pistol, copter, out = map(Path, sys.argv[sys.argv.index("--") + 1:])
    out.mkdir(parents=True, exist_ok=True)
    for source, name, prepare in [(pistol, "pistol", magazine_pistol), (copter, "copter", magazine_copter)]:
        body = import_low_poly_mesh(source, f"{name}_body")
        prepare(body)
        bpy.ops.export_scene.gltf(filepath=str(out / f"{name}-animation-low.glb"), export_format="GLB",
                                 export_image_format="JPEG", export_jpeg_quality=90, export_animations=False)


if __name__ == "__main__":
    main()
