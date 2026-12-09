"""Blender photo-match pass for the FashionCraft chocolate zip set (v2).

Run headless:
  blender --background --python tools/blender_photo_match.py -- <in.glb> <out.glb> [--target-tris N]

FashionCraft exports ONE merged "garment" mesh plus the "avatar" body.
This pass (per blender-clothing / blender-export-pipelines /
blender-web-pipeline skills):
  1. Deletes avatar/body objects (garments only in the final GLB).
  2. Splits the garment mesh into loose parts (panels, sleeves, trims).
  3. Photo-match displacements per part (world space, Blender Z-up, metres):
     front pleats (2 per leg, fading by mid-thigh), waistband shirring,
     bodice hem flare.
  4. Classifies parts: zipper strips (thin, front-centre) get a metal
     material; cloth parts get ONE shared matte chocolate jersey material;
     then joins into two objects: "top" and "trousers".
  5. Adds the drawstring as two bevelled curve cords in the cloth material.
  6. Ground-aligns (min Z = floor), smooths normals, decimates only if
     over the web budget (default 50k tris), exports web GLB (Y-up).
"""

import math
import os
import sys
from collections import defaultdict

import bpy
import numpy as np


def tri_count(obj):
    if obj.type != "MESH":
        return 0
    return sum(max(0, len(p.vertices) - 2) for p in obj.data.polygons)


def world_verts(obj):
    n = len(obj.data.vertices)
    arr = np.empty(n * 3, dtype=np.float64)
    obj.data.vertices.foreach_get("co", arr)
    coords = arr.reshape(n, 3)
    mw = np.array(obj.matrix_world, dtype=np.float64)
    homog = np.hstack([coords, np.ones((n, 1))])
    return coords, mw, (mw @ homog.T).T[:, :3]


def set_world_verts(obj, mw, world):
    inv = np.linalg.inv(mw)
    homog = np.hstack([world, np.ones((len(world), 1))])
    local = (inv @ homog.T).T[:, :3]
    obj.data.vertices.foreach_set("co", local.astype(np.float32).ravel())
    obj.data.update()


def split_loose(obj):
    """Split a mesh into loose parts (islands), preserving materials."""
    mesh = obj.data
    parent = list(range(len(mesh.vertices)))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    def union(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[ra] = rb

    for poly in mesh.polygons:
        vs = list(poly.vertices)
        for v in vs[1:]:
            union(vs[0], v)

    groups = defaultdict(list)
    for poly in mesh.polygons:
        groups[find(poly.vertices[0])].append(poly.index)
    if len(groups) <= 1:
        return [obj]

    mats = list(mesh.materials)
    result = []
    for i, polys_idx in enumerate(groups.values()):
        verts_used = {}
        new_verts = []
        new_faces = []
        new_mats_idx = []
        for pi in polys_idx:
            poly = mesh.polygons[pi]
            face = []
            for v in poly.vertices:
                if v not in verts_used:
                    verts_used[v] = len(new_verts)
                    new_verts.append(tuple(mesh.vertices[v].co))
                face.append(verts_used[v])
            new_faces.append(face)
            new_mats_idx.append(poly.material_index)
        new_mesh = bpy.data.meshes.new(f"{mesh.name}_part{i}")
        new_mesh.from_pydata(new_verts, [], new_faces)
        for m in mats:
            new_mesh.materials.append(m)
        for poly, mi in zip(new_mesh.polygons, new_mats_idx):
            poly.material_index = mi
        new_obj = bpy.data.objects.new(f"{obj.name}_part{i}", new_mesh)
        new_obj.matrix_world = obj.matrix_world.copy()
        bpy.context.collection.objects.link(new_obj)
        result.append(new_obj)
    bpy.data.objects.remove(obj, do_unlink=True)
    return result


def make_material(name, srgb, roughness, metallic=0.0, sheen=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    pr = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")

    def lin(c):
        c = c / 255.0
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    pr.inputs["Base Color"].default_value = (
        lin(srgb[0]),
        lin(srgb[1]),
        lin(srgb[2]),
        1.0,
    )
    if "Roughness" in pr.inputs:
        pr.inputs["Roughness"].default_value = roughness
    if "Metallic" in pr.inputs:
        pr.inputs["Metallic"].default_value = metallic
    if sheen and "Sheen Weight" in pr.inputs:
        pr.inputs["Sheen Weight"].default_value = sheen
    if sheen and "Sheen Roughness" in pr.inputs:
        pr.inputs["Sheen Roughness"].default_value = 0.6
    if sheen and "Sheen Color" in pr.inputs:
        # Sheen must carry the cloth colour, not default white (which
        # washes the dark chocolate to pale taupe under studio light).
        pr.inputs["Sheen Color"].default_value = pr.inputs["Base Color"].default_value
    return mat


def pleats(obj):
    coords, mw, world = world_verts(obj)
    mn, mx = world.min(axis=0), world.max(axis=0)
    if not (mx[2] - mn[2] > 0.7 and mn[2] < 0.25):
        return
    thigh = world[(world[:, 2] > 0.7) & (world[:, 2] < 1.0)]
    if len(thigh) == 0 or float(np.median(world[:, 1])) > 0:
        return  # back panels: centre Y > 0, skip
    cx = float(np.median(thigh[:, 0]))
    lines = [cx - 0.04, cx + 0.04]
    mask = (world[:, 2] > 0.68) & (world[:, 2] < 1.14) & (world[:, 1] < 0.02)
    if not mask.any():
        return
    dist = np.minimum(np.abs(world[:, 0] - lines[0]), np.abs(world[:, 0] - lines[1]))
    fade_in = np.clip((world[:, 2] - 0.68) / 0.17, 0, 1)
    fade_top = np.clip((1.14 - world[:, 2]) / 0.06, 0.25, 1)
    amp = 0.02 * np.maximum(0.0, 1.0 - dist / 0.035) * fade_in * fade_top
    world[mask, 1] -= amp[mask]
    set_world_verts(obj, mw, world)
    print(f"pleats: {obj.name} leg centre x={cx:.3f}")


def shirring(obj):
    coords, mw, world = world_verts(obj)
    mn, mx = world.min(axis=0), world.max(axis=0)
    if not (mn[2] > 0.95 and mx[2] - mn[2] < 0.2 and mx[0] - mn[0] > 0.25):
        return
    ang = np.arctan2(world[:, 1], world[:, 0])
    r = np.hypot(world[:, 0], world[:, 1])
    ring = world[:, 2] > 1.0
    new_r = r.copy()
    new_r[ring] = r[ring] + 0.006 * np.sin(14 * ang[ring])
    scale = np.where(r > 1e-6, new_r / np.maximum(r, 1e-6), 1.0)
    world[:, 0] *= scale
    world[:, 1] *= scale
    set_world_verts(obj, mw, world)
    print(f"waistband shirring: {obj.name}")


def hem_flare(obj):
    coords, mw, world = world_verts(obj)
    mn, mx = world.min(axis=0), world.max(axis=0)
    # Bodice fronts/back: top high, hem near waistband height, moderate width.
    # Sleeve islands sit off-axis (|centre x| ~0.35) — exclude them.
    if not (mx[2] > 1.4 and 1.0 < mn[2] < 1.25 and mx[0] - mn[0] < 0.65):
        return
    if abs((mn[0] + mx[0]) / 2) > 0.2:
        return
    band = world[:, 2] < mn[2] + 0.12
    if not band.any():
        return
    t = np.clip(1.0 - (world[:, 2] - mn[2]) / 0.12, 0, 1)
    scale = 1.0 + 0.10 * t
    world[band, 0] *= scale[band]
    world[band, 1] *= scale[band]
    set_world_verts(obj, mw, world)
    print(f"hem flare: {obj.name}")


def sleeve_bend(obj):
    """Bend diagonal Rest-pose sleeves down toward the photo's hanging arms.

    Rotates verts around the Y axis through the shoulder pivot by an
    angle growing smoothly from 0 at the cap (seam stays matched) to
    ~28 degrees at the cuff. Sign is auto-chosen to move the cuff
    toward the body axis.
    """
    coords, mw, world = world_verts(obj)
    mn, mx = world.min(axis=0), world.max(axis=0)
    cx = (mn[0] + mx[0]) / 2
    if not (mx[0] - mn[0] > 0.25 and 0.3 < mx[2] - mn[2] < 0.55 and abs(cx) > 0.25 and mx[2] > 1.35):
        return
    top_mask = world[:, 2] > mx[2] - 0.06
    bot_mask = world[:, 2] < mn[2] + 0.08
    if not top_mask.any() or not bot_mask.any():
        return
    pivot = world[top_mask].mean(axis=0)
    cuff = world[bot_mask].mean(axis=0)
    axis = pivot - cuff
    length = np.linalg.norm(axis)
    if length < 1e-6:
        return
    axis = axis / length
    t = np.clip(((pivot - world) @ axis) / length, 0, 1)
    smooth = t * t * (3 - 2 * t)
    ang_max = 0.5

    def rot_y(vec, a):
        c, s = np.cos(a), np.sin(a)
        out = vec.copy()
        out[:, 0] = vec[:, 0] * c + vec[:, 2] * s
        out[:, 2] = -vec[:, 0] * s + vec[:, 2] * c
        return out

    test = rot_y((cuff - pivot)[None, :], ang_max)[0] + pivot
    sign = -1.0 if abs(test[0]) > abs(cuff[0]) else 1.0
    rel = world - pivot
    angs = sign * ang_max * smooth
    c, s = np.cos(angs), np.sin(angs)
    world2 = world.copy()
    world2[:, 0] = pivot[0] + rel[:, 0] * c + rel[:, 2] * s
    world2[:, 2] = pivot[2] - rel[:, 0] * s + rel[:, 2] * c
    set_world_verts(obj, mw, world2)
    print(f"sleeve bend: {obj.name} sign={sign}")


def bodice_shaping(obj):
    """Waist suppression profile by height (bust full, waist tucked)."""
    coords, mw, world = world_verts(obj)
    mn, mx = world.min(axis=0), world.max(axis=0)
    if not (mx[2] > 1.4 and 1.0 < mn[2] < 1.25 and mx[0] - mn[0] < 0.65):
        return
    if abs((mn[0] + mx[0]) / 2) > 0.2:
        return
    xp = [1.02, 1.10, 1.16, 1.24, 1.38, 1.55]
    fp = [0.97, 0.94, 0.93, 0.96, 1.0, 1.0]
    f = np.interp(world[:, 2], xp, fp)
    mask = world[:, 2] < 1.45
    world[mask, 0] *= f[mask]
    world[mask, 1] *= f[mask]
    set_world_verts(obj, mw, world)
    print(f"bodice shaping: {obj.name}")


def collar_fold(obj):
    """Fold the stand collar's top edge outward/down, strongest at front.

    The reference collar folds over where the zipper opens (front V),
    while the back stands more upright. Attach edge (t=0) stays fixed.
    """
    if tri_count(obj) >= 200:
        return
    coords, mw, world = world_verts(obj)
    mn, mx = world.min(axis=0), world.max(axis=0)
    if not (mn[2] > 1.44 and mx[0] - mn[0] < 0.25):
        return
    span = float(mx[2] - mn[2])
    if span < 0.01:
        return
    t = np.clip((world[:, 2] - mn[2]) / span, 0, 1)
    front = np.clip(-world[:, 1] / 0.08, 0, 1)
    amt = (0.35 + 0.65 * front) * t * t
    r = np.hypot(world[:, 0], world[:, 1])
    scale = np.where(r > 0.01, 1.0 + 0.5 * amt, 1.0)
    world[:, 0] *= scale
    world[:, 1] *= scale
    world[:, 2] -= 0.4 * amt * span
    set_world_verts(obj, mw, world)
    print(f"collar fold: {obj.name}")


def hem_extend(top_obj):
    """Stretch the top hem edge down 1.5 cm (closes the waist gap)."""
    if top_obj is None:
        return
    coords, mw, world = world_verts(top_obj)
    mnz = float(world[:, 2].min())
    band = world[:, 2] < mnz + 0.05
    if not band.any():
        return
    t = np.clip(1.0 - (world[band, 2] - mnz) / 0.05, 0, 1)
    world[band, 2] -= 0.015 * t
    set_world_verts(top_obj, mw, world)
    print("hem extend: top")


def bottom_zip_split(top_obj):
    """Part the front-centre edges over the bottom 14 cm (open two-way zip)."""
    if top_obj is None:
        return
    coords, mw, world = world_verts(top_obj)
    mnz = float(world[:, 2].min())
    fade = np.clip((mnz + 0.14 - world[:, 2]) / 0.14, 0, 1)
    mask = (np.abs(world[:, 0]) < 0.035) & (world[:, 1] < -0.08) & (fade > 0)
    if not mask.any():
        return
    side = np.where(world[:, 0] >= 0, 1.0, -1.0)
    world[mask, 0] += side[mask] * 0.008 * fade[mask]
    set_world_verts(top_obj, mw, world)
    print(f"bottom zip split: {int(mask.sum())} verts")


def classify(obj, world):
    """Return 'trousers' | 'zipper' | 'top' for a loose part."""
    mn, mx = world.min(axis=0), world.max(axis=0)
    span = mx - mn
    cx = (mn[0] + mx[0]) / 2
    if mn[2] < 0.3:
        return "trousers"  # legs reaching the floor
    if mn[2] > 0.95 and mx[2] < 1.25 and span[0] > 0.25:
        return "trousers"  # waistband
    if span[0] < 0.06 and span[2] > 0.25 and abs(cx) < 0.06 and mn[1] < -0.05:
        return "zipper"  # thin front-centre strips
    return "top"


def join_objects(objects, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = name
    joined.data.name = name
    return joined


def zipper_metal_faces(top_obj, metal_mat):
    """Paint front-centre faces (zipper tape/teeth area) with metal material.

    FashionCraft exports zipper trims in the cloth material; the photo's
    zipper is silver metal. Faces are selected geometrically on the joined
    top mesh: near x=0, on the front surface, over the bodice height.
    """
    if top_obj is None:
        return
    mesh = top_obj.data
    if metal_mat.name not in [m.name for m in mesh.materials if m]:
        mesh.materials.append(metal_mat)
    metal_idx = [m.name for m in mesh.materials if m].index(metal_mat.name)
    _, _, world = world_verts(top_obj)
    zmin, zmax = float(world[:, 2].min()), float(world[:, 2].max())
    count = 0
    for poly in mesh.polygons:
        c = world[list(poly.vertices)].mean(axis=0)
        if abs(c[0]) < 0.008 and c[1] < -0.10 and zmin + 0.04 < c[2] < zmax - 0.03:
            poly.material_index = metal_idx
            count += 1
    print(f"zipper metal faces: {count}")


def drawstring(objects, cloth_mat):
    front_ys = []
    for obj in objects:
        _, _, world = world_verts(obj)
        sel = world[(world[:, 2] > 1.0) & (world[:, 2] < 1.14) & (world[:, 1] < 0)]
        if len(sel):
            front_ys.append(float(sel[:, 1].min()))
    if not front_ys:
        print("drawstring skipped: no waist front verts")
        return []
    y_front = min(front_ys)
    cords = []
    for i, (side, zend) in enumerate([(-1, 0.88), (1, 0.95)]):
        cu = bpy.data.curves.new(f"drawstring_{i}", "CURVE")
        cu.dimensions = "3D"
        cu.bevel_depth = 0.0035
        cu.bevel_resolution = 3
        spline = cu.splines.new("BEZIER")
        pts = [
            (side * 0.007, y_front - 0.004, 1.10),
            (side * 0.011, y_front - 0.014, 1.02),
            (side * 0.017, y_front - 0.022, 0.96),
            (side * 0.021, y_front - 0.028, zend),
        ]
        spline.bezier_points.add(len(pts) - 1)
        for bp, co in zip(spline.bezier_points, pts):
            bp.co = co
            bp.handle_left_type = "AUTO"
            bp.handle_right_type = "AUTO"
        obj = bpy.data.objects.new(f"drawstring_{i}", cu)
        bpy.context.collection.objects.link(obj)
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        bpy.ops.object.convert(target="MESH")
        obj.data.materials.clear()
        obj.data.materials.append(cloth_mat)
        obj.select_set(False)
        cords.append(obj)
        print(f"drawstring cord {i}: end z={zend}")

    # Knot bead where the cords emerge from the waistband.
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.011,
        minor_radius=0.0045,
        major_segments=12,
        minor_segments=6,
        location=(0, y_front - 0.010, 1.085),
        rotation=(1.25, 0, 0.35),
    )
    knot = bpy.context.view_layer.objects.active
    knot.data.materials.clear()
    knot.data.materials.append(cloth_mat)
    cords.append(knot)
    print("drawstring knot added")
    return cords


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    if len(argv) < 2:
        print("usage: blender_photo_match.py -- <in.glb> <out.glb> [--target-tris N]")
        return 2
    in_path, out_path = argv[0], argv[1]
    target = 50000
    if "--target-tris" in argv:
        target = int(argv[argv.index("--target-tris") + 1])

    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    bpy.ops.import_scene.gltf(filepath=in_path)

    # 1. Delete avatar/body objects — garments only in the final GLB.
    for obj in list(bpy.context.scene.objects):
        low = obj.name.lower()
        if obj.type == "MESH" and any(k in low for k in ("avatar", "mannequin", "body")):
            print("deleting avatar object:", obj.name)
            bpy.data.objects.remove(obj, do_unlink=True)

    garments = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    print("garment objects before split:", [o.name for o in garments])

    # 2. Split loose parts.
    parts = []
    for obj in garments:
        parts.extend(split_loose(obj))
    print(f"loose parts: {len(parts)}")
    part_info = {}
    for obj in parts:
        _, _, world = world_verts(obj)
        mn, mx = world.min(axis=0), world.max(axis=0)
        part_info[obj.name] = (obj, world, mn, mx)
        print(
            f"part {obj.name}: tris={tri_count(obj)} "
            f"x[{mn[0]:.2f},{mx[0]:.2f}] y[{mn[1]:.2f},{mx[1]:.2f}] z[{mn[2]:.2f},{mx[2]:.2f}]"
        )

    # 3. Photo-match displacements per part.
    for obj in parts:
        pleats(obj)
        shirring(obj)
        hem_flare(obj)
        sleeve_bend(obj)
        bodice_shaping(obj)
        collar_fold(obj)

    # 4. Materials: one shared cloth + metal for zipper strips.
    cloth = make_material("M_ChocolateJersey", (62, 38, 33), roughness=0.92, sheen=0.5)
    metal = make_material("M_ZipperMetal", (150, 150, 155), roughness=0.45, metallic=1.0)
    groups = {"top": [], "trousers": [], "zipper": []}
    for obj in parts:
        _, _, world = world_verts(obj)
        kind = classify(obj, world)
        groups[kind].append(obj)
        obj.data.materials.clear()
        obj.data.materials.append(metal if kind == "zipper" else cloth)
    print("classification:", {k: [o.name for o in v] for k, v in groups.items()})

    top_objs = groups["top"] + groups["zipper"]
    top = join_objects(top_objs, "top") if top_objs else None
    trousers = join_objects(groups["trousers"], "trousers") if groups["trousers"] else None
    joined = [o for o in (top, trousers) if o is not None]
    hem_extend(top)
    bottom_zip_split(top)
    zipper_metal_faces(top, metal)

    # 5. Drawstring cords in the shared cloth material, joined into trousers.
    cords = drawstring(joined, cloth)
    if cords and trousers is not None:
        trousers = join_objects([trousers] + cords, "trousers")
        cords = []
        joined = [o for o in (top, trousers) if o is not None]

    # 6. Ground-align joined garments/cords (min Z -> 0.002).
    all_objs = joined + cords
    min_z = min(world_verts(o)[2][:, 2].min() for o in all_objs)
    dz = 0.002 - float(min_z)
    for o in all_objs:
        o.location.z += dz
    print(f"ground align dz={dz:.4f} (min_z was {min_z:.4f})")

    # Bake object transforms so exported accessors carry world bounds.
    for obj in all_objs:
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        obj.select_set(False)

    # 7. Smooth shading; decimate only if over budget.
    for obj in all_objs:
        for poly in obj.data.polygons:
            poly.use_smooth = True
    total = sum(tri_count(o) for o in all_objs)
    print("tris before decimate:", total)
    if total > target:
        ratio = max(0.05, target / total)
        print(f"decimating ratio={ratio:.3f}")
        for obj in all_objs:
            if tri_count(obj) == 0:
                continue
            bpy.context.view_layer.objects.active = obj
            mod = obj.modifiers.new(name="Decimate", type="DECIMATE")
            mod.decimate_type = "COLLAPSE"
            mod.ratio = ratio
            mod.use_collapse_triangulate = True
            obj.select_set(True)
            bpy.ops.object.modifier_apply(modifier=mod.name)
            obj.select_set(False)
    print("tris after:", {o.name: tri_count(o) for o in all_objs})

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    try:
        bpy.ops.export_scene.gltf(
            filepath=out_path,
            export_format="GLB",
            export_apply=True,
            export_yup=True,
            export_cameras=False,
            export_lights=False,
        )
    except TypeError:
        bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB")
    print("exported:", out_path, "bytes:", os.path.getsize(out_path))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
