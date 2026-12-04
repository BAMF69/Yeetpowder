# ---------------------------------------------------------------------------
# make_pressure_tank.py
# Purpose : Builds the Industrial Yard pressurized gas tank as a simple low-poly model (no textures) to replace the
#           Meshy remesh (13.4k triangles, 2048 px baked texture, ~1.4 MB) whose surface detail would not remesh.
#           Same footprint and height (0.498 m wide, 1 m tall, origin at the base centre, so scenery.ts's collider
#           box and placements are unchanged) and the same look: rusty orange cylinder, dark band with yellow hazard
#           triangles, dark foot ring and valve collar.
# Usage   : "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b --factory-startup \
#             --python tools/blender/make_pressure_tank.py -- public/assets/models/scenery/community/pressurized-tank.glb
# Notes   : Colours are plain material factors (no image), so the file is a few KB. The asset block carries the
#           title/credit fields tools/prepare_scenery.py copies into docs/licenses/scenery-sources.json.
# Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
# ---------------------------------------------------------------------------
import json
import math
import struct
import sys

import bmesh
import bpy

SEGMENTS = 20
# lathe profile (radius, height) from the bottom centre up to the top centre, metres
PROFILE = [
    (0.0, 0.0), (0.19, 0.0), (0.19, 0.05),                        # foot ring
    (0.215, 0.06), (0.238, 0.10), (0.249, 0.16),                  # bottom shoulder
    (0.249, 0.40), (0.249, 0.555), (0.249, 0.78),                 # body (band edges at 0.40 / 0.555)
    (0.238, 0.84), (0.21, 0.885), (0.16, 0.915), (0.08, 0.93),    # top dome
    (0.06, 0.93), (0.06, 0.975), (0.045, 0.975), (0.045, 1.0), (0.0, 1.0),  # valve collar
]
COLOURS = {  # linear-ish sRGB picked from the old texture's average (175, 76, 41) and its markings
    "TankPaint": ((0.80, 0.16, 0.035), 0.65, 0.15),
    "TankBand": ((0.05, 0.04, 0.035), 0.8, 0.1),
    "TankMetal": ((0.06, 0.06, 0.06), 0.5, 0.6),
    "TankHazard": ((0.90, 0.62, 0.0), 0.55, 0.0),
}


def material(name):
    (r, g, b), rough, metal = COLOURS[name]
    m = bpy.data.materials.new(name)
    if hasattr(m, "use_nodes") and not m.node_tree: m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (r, g, b, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    return m


def build_body(bm):
    rings = []
    for r, z in PROFILE:
        if r == 0.0:
            rings.append([bm.verts.new((0, 0, z))])
        else:
            rings.append([bm.verts.new((r * math.cos(2 * math.pi * i / SEGMENTS),
                                        r * math.sin(2 * math.pi * i / SEGMENTS), z)) for i in range(SEGMENTS)])
    for lo, hi in zip(rings, rings[1:]):
        for i in range(SEGMENTS):
            j = (i + 1) % SEGMENTS
            if len(lo) == 1:
                bm.faces.new((lo[0], hi[j], hi[i]))
            elif len(hi) == 1:
                bm.faces.new((lo[i], lo[j], hi[0]))
            else:
                bm.faces.new((lo[i], lo[j], hi[j], hi[i]))


def material_index(face):
    z = face.calc_center_median().z
    if z < 0.055 or z > 0.925:
        return 2                      # foot and valve: dark metal
    if 0.40 <= z <= 0.555:
        return 1                      # the dark band
    return 0                          # orange paint


def build_hazards(bm, count=4, z=0.4775, size=0.135, r=0.2515):
    """Yellow warning triangles standing just proud of the band, evenly round the tank."""
    faces = []
    for k in range(count):
        a = 2 * math.pi * (k + 0.5) / count
        c, s = math.cos(a), math.sin(a)
        tangent = (-s, c)
        pts = [(0, size * 0.55), (-size * 0.5, -size * 0.4), (size * 0.5, -size * 0.4)]
        verts = [bm.verts.new((r * c + u * tangent[0], r * s + u * tangent[1], z + v)) for u, v in pts]
        faces.append(bm.faces.new(verts))
    return faces


def main():
    out = sys.argv[sys.argv.index("--") + 1]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mesh = bpy.data.meshes.new("PressureTank")
    obj = bpy.data.objects.new("PressureTank", mesh)
    bpy.context.scene.collection.objects.link(obj)
    for name in COLOURS:
        mesh.materials.append(material(name))

    bm = bmesh.new()
    build_body(bm)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        f.material_index = material_index(f)
    for f in build_hazards(bm):
        f.material_index = 3
        if f.normal.dot(f.calc_center_median().normalized()) < 0:
            f.normal_flip()
    for f in bm.faces:
        f.smooth = f.material_index != 3
    bm.to_mesh(mesh)
    bm.free()
    obj.rotation_euler = (0, 0, 0)

    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_yup=True, export_apply=True,
                              export_texcoords=False, export_materials="EXPORT")
    stamp_asset(out)
    tris = sum(len(p.vertices) - 2 for p in mesh.polygons)
    print(f"PRESSURE_TANK wrote {out} triangles={tris}")


def stamp_asset(path):
    """Writes the credit fields into the glTF asset block (Blender's exporter has no option for asset extras)."""
    data = open(path, "rb").read()
    json_len, = struct.unpack_from("<I", data, 12)
    doc = json.loads(data[20:20 + json_len])
    doc["asset"]["copyright"] = "Pressurized Gas Tank, modelled for Yeetpowder"
    doc["asset"]["extras"] = {
        "title": "Pressurized Gas Tank",
        "sourceKind": "original",
        "originalDownload": "tools/blender/make_pressure_tank.py",
        "modification": "Low-poly replacement for the user-supplied Meshy remesh; same size, shape and colours.",
    }
    chunk = json.dumps(doc, separators=(",", ":")).encode()
    chunk += b" " * (-len(chunk) % 4)
    rest = data[20 + json_len:]
    body = struct.pack("<II", len(chunk), 0x4E4F534A) + chunk + rest
    open(path, "wb").write(struct.pack("<III", 0x46546C67, 2, 12 + len(body)) + body)


if __name__ == "__main__":
    main()

# ---------------------------------------------------------------------------
# End of make_pressure_tank.py
# ---------------------------------------------------------------------------
