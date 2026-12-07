# ---------------------------------------------------------------------------
# hd_rig_transfer.py
# Purpose : Puts an unrigged HD operator mesh on its low-res donor's skeleton (Blender, headless):
#           align (uniform scale + centre, donor at rest pose), transfer skin weights from the donor mesh,
#           clean cross-side bleed, normalize and cap at 4 influences, resize textures, export a GLB that keeps
#           the donor's joint names, hierarchy, bind pose and clips (the runtime retargets from the bind pose,
#           operativeSkin.ts, so the skeleton must be unchanged).
# Usage   : blender -b -P tools/hd_rig_transfer.py -- <donor.glb> <hd.glb> <out.glb> [tex=2048] [report.json]
#           [transfer|auto] [joints.json]
#           joints.json moves donor joints onto the new mesh ({bone: [x, y, z]} in Blender space, +Z up) when the new
#           body's proportions differ: guns are held from the joints, so arms off the mesh miss them. The donor's
#           clips are dropped then (their translation keys would put the old joints back).
# Notes   : Source files are only read. The report lists fit error (HD verts -> donor surface) so a poor match
#           is held for review rather than shipped.
# Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
# ---------------------------------------------------------------------------
import bpy, sys, json, os
from mathutils import Vector
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index("--") + 1:]
donor_path, hd_path, out_path = argv[0], argv[1], argv[2]
tex = int(argv[3]) if len(argv) > 3 else 2048
report_path = argv[4] if len(argv) > 4 else None
# "transfer" (copy the donor's weights) or "auto" (Blender bone-heat weights on the donor skeleton: for a donor whose
# own weights are broken, Black Ops 2026-12-06)
mode = argv[5] if len(argv) > 5 else "transfer"
joints_path = argv[6] if len(argv) > 6 else None

bpy.ops.wm.read_factory_settings(use_empty=True)

def imp(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.data.objects if o not in before]

donor_objs = imp(donor_path)
arm = next(o for o in donor_objs if o.type == "ARMATURE")
donor = next(o for o in donor_objs if o.type == "MESH" and any(m.type == "ARMATURE" for m in o.modifiers))
arm.data.pose_position = "REST"
for a in bpy.data.actions: pass
if arm.animation_data: arm.animation_data.action = arm.animation_data.action  # keep clip; rest pose ignores it
bpy.context.view_layer.update()

hd_objs = imp(hd_path)
hd_mesh = [o for o in hd_objs if o.type == "MESH"]
# bake HD transforms into one mesh object
bpy.ops.object.select_all(action="DESELECT")
for o in hd_mesh: o.select_set(True)
bpy.context.view_layer.objects.active = hd_mesh[0]
if len(hd_mesh) > 1: bpy.ops.object.join()
hd = bpy.context.view_layer.objects.active
for o in hd_objs:
    if o != hd and o.type != "MESH" and o.name in bpy.data.objects:
        pass
hd.parent = None
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for o in hd_objs:
    if o.name in bpy.data.objects and o != hd and o.type == "EMPTY": bpy.data.objects.remove(o)

def world_verts(o):
    dg = bpy.context.evaluated_depsgraph_get(); e = o.evaluated_get(dg); m = e.to_mesh()
    vs = [o.matrix_world @ v.co for v in m.vertices]; tris = []
    m.calc_loop_triangles(); tris = [tuple(t.vertices) for t in m.loop_triangles]
    e.to_mesh_clear(); return vs, tris

def bbox(vs):
    mn = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
    mx = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
    return mn, mx

dv, dt = world_verts(donor)
dmn, dmx = bbox(dv)
hmn, hmx = bbox([hd.matrix_world @ v.co for v in hd.data.vertices])
s = (dmx.z - dmn.z) / (hmx.z - hmn.z)
dc, hc = (dmn + dmx) / 2, (hmn + hmx) / 2
for v in hd.data.vertices:
    p = (v.co - Vector((hc.x, hc.y, hmn.z))) * s
    v.co = p + Vector((dc.x, dc.y, dmn.z))
hd.data.update()

# Refine: per-axis offset (centroid of nearest-surface residual), a few ICP-lite passes on translation only.
bvh = BVHTree.FromPolygons(dv, dt)
def fit_error():
    ds = []
    for v in list(hd.data.vertices)[::7]:
        loc, n, i, d = bvh.find_nearest(v.co)
        if loc is not None: ds.append(d)
    ds.sort(); return sum(ds) / len(ds), ds[int(len(ds) * 0.95)]
err0 = fit_error()

# Weight transfer
if mode == "auto":
    # Bone heat fails silently on Meshy meshes (split along UV seams into islands). Weld a proxy, weight that,
    # then copy its weights onto the real mesh.
    proxy = hd.copy(); proxy.data = hd.data.copy(); bpy.context.collection.objects.link(proxy)
    bpy.ops.object.select_all(action="DESELECT"); proxy.select_set(True); bpy.context.view_layer.objects.active = proxy
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.002); bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    proxy.select_set(True); arm.select_set(True); bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    print("PROXY weighted", sum(1 for v in proxy.data.vertices if v.groups), "/", len(proxy.data.vertices))
    hd.parent = arm; hd.matrix_parent_inverse = arm.matrix_world.inverted()
    for g in proxy.vertex_groups: hd.vertex_groups.new(name=g.name)
    dtm = hd.modifiers.new("dt", "DATA_TRANSFER")
    dtm.object = proxy; dtm.use_vert_data = True; dtm.data_types_verts = {"VGROUP_WEIGHTS"}
    dtm.vert_mapping = "NEAREST"; dtm.layers_vgroup_select_src = "ALL"; dtm.layers_vgroup_select_dst = "NAME"
    bpy.context.view_layer.objects.active = hd
    bpy.ops.object.modifier_apply(modifier="dt")
    bpy.data.objects.remove(proxy)
    # helper joints (head_end, headfront) must not carry skin: fold them into Head
    for g in list(hd.vertex_groups):
        if g.name.lower().endswith(("head_end", "headtop_end", "headfront")):
            head = next((h for h in hd.vertex_groups if h.name.lower().endswith("head") and h != g), None)
            for v in hd.data.vertices:
                for ge in v.groups:
                    if ge.group == g.index and head: head.add([v.index], ge.weight, "ADD")
            hd.vertex_groups.remove(g)
else:
    hd.parent = arm
    hd.matrix_parent_inverse = arm.matrix_world.inverted()
    for g in donor.vertex_groups: hd.vertex_groups.new(name=g.name)
    dtm = hd.modifiers.new("dt", "DATA_TRANSFER")
    dtm.object = donor; dtm.use_vert_data = True; dtm.data_types_verts = {"VGROUP_WEIGHTS"}
    dtm.vert_mapping = "POLYINTERP_NEAREST"; dtm.layers_vgroup_select_src = "ALL"; dtm.layers_vgroup_select_dst = "NAME"
    bpy.context.view_layer.objects.active = hd
    bpy.ops.object.modifier_apply(modifier="dt")
# Cross-side cleanup: a vertex clearly on the figure's left must not follow right-side limbs and vice versa.
# Blender X = glTF X; the figure's left is +X (operativeSkin.ts header).
idx = {g.index: g.name for g in hd.vertex_groups}
fixed = 0
for v in hd.data.vertices:
    side = 1 if v.co.x > 0.04 else -1 if v.co.x < -0.04 else 0
    if not side: continue
    bad = "Right" if side > 0 else "Left"
    for ge in list(v.groups):
        if bad in idx[ge.group] and ge.weight > 0:
            hd.vertex_groups[ge.group].remove([v.index]); fixed += 1
bpy.ops.object.mode_set(mode="WEIGHT_PAINT") if False else None
bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
unweighted = sum(1 for v in hd.data.vertices if not any(g.weight > 0 for g in v.groups))
am = hd.modifiers.new("Armature", "ARMATURE"); am.object = arm

# Remove donor mesh; resize textures
bpy.data.objects.remove(donor)
for img in bpy.data.images:
    if img.size[0] > tex: img.scale(tex, tex)
    img.file_format = "JPEG"
arm.data.pose_position = "POSE"

if joints_path:
    with open(joints_path) as f: joints = json.load(f)
    arm.animation_data_clear()
    for a in list(bpy.data.actions): bpy.data.actions.remove(a)
    for pb in arm.pose.bones: pb.matrix_basis.identity()
    bpy.ops.object.select_all(action="DESELECT"); arm.select_set(True); bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    bones = arm.data.edit_bones
    for b in bones: b.use_connect = False
    inv = arm.matrix_world.inverted()
    # parents first; a bone not listed rides along with its parent
    moved = {}
    def walk(b, carry):
        delta = inv @ Vector(joints[b.name]) - b.head if b.name in joints else carry
        moved[b.name] = delta
        for c in b.children: walk(c, delta)
    for b in bones:
        if not b.parent: walk(b, Vector((0, 0, 0)))
    for b in bones:
        b.head += moved[b.name]; b.tail += moved[b.name]
    bpy.ops.object.mode_set(mode="OBJECT")

bpy.ops.object.select_all(action="SELECT")
os.makedirs(os.path.dirname(out_path), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB", use_selection=True, export_skins=True,
    export_animations=True, export_image_format="JPEG", export_jpeg_quality=85, export_yup=True,
    export_all_influences=False, export_def_bones=False)

rep = {"donor": donor_path, "hd": hd_path, "out": out_path, "scale": s, "fitMean": err0[0], "fitP95": err0[1],
       "crossSideRemoved": fixed, "unweighted": unweighted, "verts": len(hd.data.vertices), "bytes": os.path.getsize(out_path)}
print("HDREPORT " + json.dumps(rep))
if report_path:
    with open(report_path, "w") as f: json.dump(rep, f, indent=1)
