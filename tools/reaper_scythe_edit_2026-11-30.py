# ---------------------------------------------------------------------------
# reaper_scythe_edit_2026-11-30.py
# Purpose : Rebuilds public/assets/models/meshy/reaper_scythe.glb from the untouched Meshy export:
#           1. the blade 50% taller (only the parts above/below the barrel band stretch, so the bore stays put);
#           2. the scope and its rings split off as their own node "scope", origin at the rail-block top under the
#              scope's middle, so the game can move and turn it (data/yeet/scope-mounts.json, the Scope Editor).
# Usage   : blender -b --python tools/reaper_scythe_edit_2026-11-30.py -- <pre-edit.glb> <out.glb>
#           pre-edit copy: assets_src/backup/reaper_scythe.pre-edit-2026-11-30.glb
# Notes   : Blender is Z-up; glTF/three is Y-up (Blender -Y = glTF +z = the gun's left). Meshy's mesh is one fused
#           shell, so parts are picked by position (measured from vertex histograms and renders).
# Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
# ---------------------------------------------------------------------------
import bpy, sys, bmesh
from mathutils import Vector

src, dst = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
body = [o for o in bpy.data.objects if o.type == 'MESH'][0]
me = body.data

# --- 1. blade x1.5 tall
BAND_TOP, BAND_BOT, BLADE_X = 0.03, -0.085, -0.45
blade = [v for v in me.vertices if v.co.x < BLADE_X]
zmax = max(v.co.z for v in blade); zmin = min(v.co.z for v in blade)
extra = 0.25 * (zmax - zmin)  # half of the 50% on each side
kt = 1 + extra / (zmax - BAND_TOP); kb = 1 + extra / (BAND_BOT - zmin)
for v in blade:
    if v.co.z > BAND_TOP: v.co.z = BAND_TOP + (v.co.z - BAND_TOP) * kt
    elif v.co.z < BAND_BOT: v.co.z = BAND_BOT + (v.co.z - BAND_BOT) * kb
print(f"BLADE {zmax - zmin:.3f} -> {max(v.co.z for v in blade) - min(v.co.z for v in blade):.3f}")

# --- 2. scope + rings -> own object (faces whose centre sits above the rail block in the scope's x span)
X0, X1, RAIL_TOP = 0.07, 0.63, 0.043
def is_scope(f):
    c = f.calc_center_median()
    return X0 < c.x < X1 and c.z > RAIL_TOP + 0.002 and all(v.co.z > RAIL_TOP - 0.004 for v in f.verts)

scope = body.copy(); scope.data = me.copy(); bpy.context.scene.collection.objects.link(scope)
for obj, keep_scope in ((body, False), (scope, True)):
    bm = bmesh.new(); bm.from_mesh(obj.data)
    kill = [f for f in bm.faces if is_scope(f) != keep_scope]
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(obj.data); bm.free()
body.name = body.data.name = "reaper_body"
scope.name = scope.data.name = "scope"
xs = [v.co.x for v in scope.data.vertices]
pivot = Vector(((min(xs) + max(xs)) / 2, 0, RAIL_TOP))
scope.data.transform(__import__("mathutils").Matrix.Translation(-pivot)); scope.location = pivot
print(f"SCOPE faces {len(scope.data.polygons)} body faces {len(me.polygons)} pivot {tuple(round(c, 4) for c in pivot)}")
bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_image_format='AUTO', export_yup=True)
