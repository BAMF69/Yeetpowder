"""Build the local low-poly launcher rig for the in-game animation preview."""

import sys
import tempfile
from pathlib import Path
from zipfile import ZipFile

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from split_gun import join_into, parse, split, tris


def blender_point(x, y, z):
    return Vector((x, -z, y))


def anchor(name, x, y, z, parent=None):
    node = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(node)
    node.parent = parent
    node.location = blender_point(x, y, z)
    return node


def fit_mesh(obj, width):
    bpy.context.view_layer.update()
    world = obj.matrix_world.copy()
    obj.parent = None
    obj.matrix_world = Matrix.Identity(4)
    obj.data.transform(world)
    low = Vector([min(v.co[i] for v in obj.data.vertices) for i in range(3)])
    high = Vector([max(v.co[i] for v in obj.data.vertices) for i in range(3)])
    obj.data.transform(Matrix.Translation(-(high + low) / 2))
    obj.data.transform(Matrix.Scale(width / (high.x - low.x), 4))


def isolate(obj, criteria, pivot):
    name, rules = parse(criteria)
    part = split(obj, *rules[0])
    for rule in rules[1:]:
        keep = split(part, *rule)
        join_into(obj, part)
        part = keep
    if not tris(part):
        raise ValueError(f"Missing mesh for {name}")
    part.name = name
    part.parent = pivot
    part.location = -pivot.location


def chamber():
    bay = anchor("rocket_bay", 0, 0, 0)
    for name, color, boxes in [
        ("Chamber", (.031, .023, .034, 1), [(.252, .076, -.102, .514, .23, .014)]),
        ("Chamber rails", (.115, .073, .086, 1), [
            (.083, .079, -.115, .037, .164, .018),
            (.420, .079, -.115, .037, .164, .018),
            (.252, -.010, -.120, .407, .033, .024),
        ]),
    ]:
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        mat.node_tree.nodes.get("Principled BSDF").inputs["Base Color"].default_value = color
        for x, y, z, w, h, d in boxes:
            bpy.ops.mesh.primitive_cube_add(size=1, location=blender_point(x, y, z))
            rail = bpy.context.object
            rail.name = name
            rail.parent = bay
            rail.scale = (w, d, h)
            rail.data.materials.append(mat)


def import_low_poly_mesh(archive_path, name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    with tempfile.TemporaryDirectory() as folder, ZipFile(archive_path) as archive:
        fbx = next(n for n in archive.namelist() if n.lower().endswith(".fbx"))
        stem = Path(fbx).stem
        png = next(n for n in archive.namelist() if Path(n).name == stem + ".png")
        mesh_file = Path(folder) / Path(fbx).name
        color_file = Path(folder) / Path(png).name
        mesh_file.write_bytes(archive.read(fbx))
        color_file.write_bytes(archive.read(png))
        bpy.ops.import_scene.fbx(filepath=str(mesh_file), use_image_search=False)
        body, = [o for o in bpy.context.scene.objects if o.type == "MESH"]
        if tris(body) > 3500:
            raise ValueError("Select the low-poly archive for this preview.")
        body.name = name
        fit_mesh(body, 2)
        mat = bpy.data.materials.new("Weapon color")
        mat.use_nodes = True
        nodes = mat.node_tree.nodes
        shader = nodes.get("Principled BSDF")
        shader.inputs["Roughness"].default_value = .58
        color = nodes.new("ShaderNodeTexImage")
        color.image = bpy.data.images.load(str(color_file))
        w, h = color.image.size
        ratio = min(1, 1024 / max(w, h))
        color.image.scale(round(w * ratio), round(h * ratio))
        color.image.pack()
        mat.node_tree.links.new(color.outputs["Color"], shader.inputs["Base Color"])
        body.data.materials.clear()
        body.data.materials.append(mat)

    for obj in list(bpy.data.objects):
        if obj != body:
            bpy.data.objects.remove(obj, do_unlink=True)
    return body


def main():
    launcher, ammo, out = map(Path, sys.argv[sys.argv.index("--") + 1:])
    body = import_low_poly_mesh(launcher, "rocket_body")
    right = anchor("rocket_port_right", .24, .215, -.127)
    left = anchor("rocket_port_left", .24, .215, .132)
    isolate(body, "right_panel:z<-0.086&x>-0.051&x<0.555&y>-0.066&y<0.232", right)
    isolate(body, "left_panel:z>0.094&x>-0.051&x<0.555&y>-0.066&y<0.232", left)
    anchor("rocket_port_grip", .08, -.206, -.033, right)
    anchor("rocket_rear", 1.01, .103, 0)
    chamber()

    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(ammo))
    fresh = set(bpy.data.objects) - before
    projectile, = [o for o in fresh if o.type == "MESH"]
    if tris(projectile) > 1500:
        raise ValueError("Select the low-poly launcher ammo for this preview.")
    fit_mesh(projectile, .48)
    projectile.name = "rocket_ammo_mesh"
    for obj in fresh - {projectile}:
        bpy.data.objects.remove(obj, do_unlink=True)
    round_pivot = anchor("rocket_round", .22, .057, -.065)
    projectile.parent = round_pivot
    anchor("rocket_round_grip", .055, -.058, -.025, round_pivot)
    out.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", export_image_format="JPEG",
                             export_jpeg_quality=90, export_animations=False)


if __name__ == "__main__":
    main()
