"""Blender polish pass for the FashionCraft chocolate-zip-set GLB.

Run headless:
  blender --background --python tools/blender_polish.py -- <in.glb> <out.glb> [--target-tris N]

Workflow (per installed blender-export-pipelines / blender-web-pipeline skills):
  1. Import the FashionCraft GLB into an empty scene.
  2. Apply transforms, merge duplicate verts, recalc outward normals,
     smooth shading (cloth-appropriate).
  3. Keep imported PBR materials; set the dark cloth material to a matte
     knit finish (roughness ~0.9, sheen) without touching metal zippers.
  4. Decimate only if over the web triangle budget (default 50k).
  5. Export web GLB (Y-up, metres, applied modifiers) and print a
     before/after summary (objects, materials, triangles, file size).

FashionCraft stays the pattern source of truth; this pass is downstream
finish only (no pattern edits here).
"""

import math
import os
import sys

import bmesh
import bpy


def tri_count(obj):
    if obj.type != "MESH":
        return 0
    return sum(max(0, len(p.vertices) - 2) for p in obj.data.polygons)


def srgb_to_linear(c255):
    c = c255 / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def clean_mesh(obj):
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=0.0001)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True


def matte_cloth_materials(objects):
    """Raise roughness / sheen on dark cloth-like materials only."""
    seen = set()
    for obj in objects:
        if not obj.data or not hasattr(obj.data, "materials"):
            continue
        for mat in obj.data.materials:
            if mat is None or mat.name in seen or not mat.use_nodes:
                continue
            seen.add(mat.name)
            principled = next(
                (n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None
            )
            if principled is None:
                continue
            base = principled.inputs["Base Color"].default_value
            # Dark brown cloth heuristic: low linear values, not near-black metal.
            if max(base[0], base[1], base[2]) < 0.12:
                if "Roughness" in principled.inputs:
                    principled.inputs["Roughness"].default_value = 0.92
                if "Sheen Weight" in principled.inputs:
                    principled.inputs["Sheen Weight"].default_value = 0.5
                if "Sheen Roughness" in principled.inputs:
                    principled.inputs["Sheen Roughness"].default_value = 0.6
                print(f"matte finish applied: {mat.name}")


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    if len(argv) < 2:
        print("usage: blender_polish.py -- <in.glb> <out.glb> [--target-tris N]")
        return 2
    in_path, out_path = argv[0], argv[1]
    target = 50000
    if "--target-tris" in argv:
        target = int(argv[argv.index("--target-tris") + 1])

    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    bpy.ops.import_scene.gltf(filepath=in_path)

    objects = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    before = {o.name: tri_count(o) for o in objects}
    total_before = sum(before.values())
    print("objects:", before)
    print("materials:", sorted({m.name for o in objects for m in o.data.materials if m}))

    for obj in objects:
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        clean_mesh(obj)
        obj.select_set(False)

    matte_cloth_materials(objects)

    if total_before > target:
        ratio = target / total_before
        print(f"decimating ratio={ratio:.3f} ({total_before} -> ~{target} tris)")
        for obj in objects:
            if tri_count(obj) == 0:
                continue
            bpy.context.view_layer.objects.active = obj
            mod = obj.modifiers.new(name="Decimate", type="DECIMATE")
            mod.decimate_type = "COLLAPSE"
            mod.ratio = ratio * (total_before / max(1, sum(before.values()))) * (
                before[obj.name] / max(1, before[obj.name])
            )
            # Per-object ratio proportional to its share, floored for safety.
            mod.ratio = max(0.05, min(1.0, ratio))
            mod.use_collapse_triangulate = True
            obj.select_set(True)
            bpy.ops.object.modifier_apply(modifier=mod.name)
            obj.select_set(False)
    else:
        print(f"no decimation needed ({total_before} <= {target} tris)")

    after = {o.name: tri_count(o) for o in objects}
    print("tris before:", total_before, "after:", sum(after.values()), after)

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
