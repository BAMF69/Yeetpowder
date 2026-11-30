#!/usr/bin/env python3
# ---------------------------------------------------------------------------
# split_gun.py
# Purpose : Reload option B (the reload comparison, 2026-11-29): cuts a one-piece gun model into moving parts with flat
#           cuts, capping each cut so no part is hollow: e.g. the Glock's slide (everything above the frame line) and
#           its magazine base (the bottom of the grip). The cap faces take a stretched bit of the texture.
# Usage   : blender -b --factory-startup --python tools/blender/split_gun.py -- <in.glb> <out.glb> \
#             slide:y>0.29 magazine:y<-0.55
#           Each cut is "<part>:<axis><op><value>" in the model's own glTF axes (y up); cuts apply in order, each taking
#           its piece from what is left; the rest is the "frame".
# Notes   : A prototype for comparing reload options; the cut lines are by eye from the mesh's height profile. Meshy
#           meshes are one fused surface, so a flat cut slices through whatever crosses it (the trigger guard, the
#           grip texture), which is the trade-off this option shows. Prints SPLIT_GUN <part>=<tris> ...
# Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-29
# ---------------------------------------------------------------------------
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy_common as bc  # noqa: E402

# glTF (x, y up, z) -> Blender (x, -z, y): the importer's axis conversion
AXIS = {"x": (Vector((1, 0, 0)), 1), "y": (Vector((0, 0, 1)), 1), "z": (Vector((0, -1, 0)), 1)}


def parse(cut: str):
    name, rule = cut.split(":")
    axis, op, value = rule[0], rule[1], float(rule[2:])
    return name, axis, op, value


def split(obj, axis: str, op: str, value: float):
    """Splits obj along the plane; returns the new object holding the side the rule keeps (obj keeps the rest)."""
    normal, _ = AXIS[axis]
    piece = obj.copy()
    piece.data = obj.data.copy()
    bpy.context.scene.collection.objects.link(piece)
    co = normal * value
    for target, keep_positive in ((piece, op == ">"), (obj, op != ">")):
        bm = bmesh.new()
        bm.from_mesh(target.data)
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=normal,
                                     clear_inner=keep_positive, clear_outer=not keep_positive)
        cut_edges = [e for e in res["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
        if cut_edges:
            bmesh.ops.holes_fill(bm, edges=cut_edges, sides=0)
        bm.to_mesh(target.data)
        bm.free()
    return piece


def tris(obj) -> int:
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1:]
    src, out, cuts = Path(argv[0]), Path(argv[1]), argv[2:]
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.import_scene.gltf(filepath=str(src))
    body = next(o for o in bpy.data.objects if o.type == "MESH")
    body.name = "frame"
    parts = {}
    for c in cuts:
        name, axis, op, value = parse(c)
        p = split(body, axis, op, value)
        p.name = name
        parts[name] = p
    root = bpy.data.objects.new("gun", None)
    bpy.context.scene.collection.objects.link(root)
    for o in [body, *parts.values()]:
        o.parent = root
    out.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", export_yup=True, export_animations=False)
    print("SPLIT_GUN " + " ".join(f"{o.name}={tris(o)}" for o in [body, *parts.values()]))
    bc.end_process(bpy, 0)


if __name__ == "__main__":
    main()

# ---------------------------------------------------------------------------
# End of split_gun.py
# ---------------------------------------------------------------------------
