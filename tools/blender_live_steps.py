"""Live, step-by-step Blender build of the chocolate zip set (GUI mode).

Run: blender --python tools/blender_live_steps.py    (stays open in GUI)
Applies the same pass as tools/blender_photo_match.py, but split into
timed steps so each transformation is visible in the viewport live:
  1 import FashionCraft GLB, delete avatar, split loose parts
  2 pleats + waistband shirring
  3 sleeve bend + collar fold + bodice shaping + hem flare
  4 unified cloth/metal materials, join top/trousers, zipper tube
  5 drawstring cords + knot, joined into trousers
  6 ground-align, bake transforms, save .blend, export temp GLB
Outputs: Documents/FashionCraft/chocolate-zip-set.blend and
%TEMP%/opencode/chocolate-zip-set-blender.glb (then optimize as usual).
"""

import importlib.util
import os
import traceback

import bpy
from mathutils import Vector

PM_PATH = r"C:\Users\user\OneDrive\Desktop\My_Projects\Snake\tools\blender_photo_match.py"
SRC_GLB = r"C:\Users\user\Documents\FashionCraft\chocolate-zip-set.glb"
OUT_GLB = r"C:\Users\user\AppData\Local\Temp\opencode\chocolate-zip-set-blender.glb"
OUT_BLEND = r"C:\Users\user\Documents\FashionCraft\chocolate-zip-set.blend"

spec = importlib.util.spec_from_file_location("blender_photo_match", PM_PATH)
pm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pm)

S = {}


def look_at(obj, target):
    direction = Vector(target) - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def guard(name, fn):
    def wrapped():
        try:
            fn()
            print(f"LIVE_STEP_OK {name}", flush=True)
        except Exception:
            print(f"LIVE_STEP_FAIL {name}")
            traceback.print_exc()
        return None

    return wrapped


def step1_import():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    bpy.ops.import_scene.gltf(filepath=SRC_GLB)
    for obj in list(bpy.context.scene.objects):
        low = obj.name.lower()
        if obj.type == "MESH" and any(k in low for k in ("avatar", "mannequin", "body")):
            print("deleting avatar object:", obj.name)
            bpy.data.objects.remove(obj, do_unlink=True)
    garments = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    parts = []
    for obj in garments:
        parts.extend(pm.split_loose(obj))
    S["parts"] = parts
    print(f"loose parts: {len(parts)}")
    pm.subdivide_parts(parts)

    world = bpy.context.scene.world or bpy.data.worlds.new("World")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.32, 0.32, 0.32, 1.0)
    bg.inputs[1].default_value = 1.0
    sun_data = bpy.data.lights.new("Sun", type="SUN")
    sun_data.energy = 3.0
    sun = bpy.data.objects.new("Sun", sun_data)
    bpy.context.collection.objects.link(sun)
    sun.location = (2.5, -3.0, 4.0)
    look_at(sun, (0, 0, 0.9))

    try:
        bpy.context.scene.render.engine = "BLENDER_EEVEE_NEXT"
    except Exception:
        pass
    for window in bpy.context.window_manager.windows:
        for area in window.screen.areas:
            if area.type == "VIEW_3D":
                for space in area.spaces:
                    if space.type == "VIEW_3D":
                        space.shading.type = "RENDERED"
    try:
        win = bpy.context.window_manager.windows[0]
        with bpy.context.temp_override(window=win):
            bpy.ops.view3d.view_front()
            bpy.ops.view3d.view_all()
    except Exception as exc:
        print("frame skipped:", exc)


def step2_pleats():
    for obj in S["parts"]:
        pm.pleats(obj)
        pm.shirring(obj)


def step3_topshape():
    for obj in S["parts"]:
        pm.hem_flare(obj)
        pm.sleeve_bend(obj)
        pm.bodice_shaping(obj)
        pm.collar_fold(obj)
        pm.princess_grooves(obj)


def step4_materials_join():
    cloth = pm.make_material("M_ChocolateJersey", (72, 42, 31), roughness=0.92, sheen=0.35)
    pm.apply_rib_texture(cloth)
    white = pm.make_material("M_WhiteUnderlayer", (235, 235, 230), roughness=0.9)
    S["white"] = white
    trousers_mat = pm.make_material("M_MiltonTrousers", (72, 42, 31), roughness=0.95, sheen=0.6)
    _pr = next(n for n in trousers_mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    if "Sheen Tint" in _pr.inputs:
        _b = _pr.inputs["Base Color"].default_value
        _pr.inputs["Sheen Tint"].default_value = (
            min(1.0, _b[0] * 1.8),
            min(1.0, _b[1] * 1.8),
            min(1.0, _b[2] * 1.8),
            1.0,
        )
    pm.apply_milton_texture(trousers_mat)
    shoes_mat = pm.make_material("M_BlackShoes", (18, 18, 20), roughness=0.55)
    metal = pm.make_material("M_ZipperMetal", (170, 170, 175), roughness=0.5, metallic=0.35)
    S["cloth"], S["metal"], S["trousers_mat"], S["shoes_mat"] = cloth, metal, trousers_mat, shoes_mat
    groups = {"top": [], "trousers": [], "zipper": []}
    for obj in S["parts"]:
        _, _, world = pm.world_verts(obj)
        kind = pm.classify(obj, world)
        groups[kind].append(obj)
        obj.data.materials.clear()
        obj.data.materials.append(
            metal if kind == "zipper" else (trousers_mat if kind == "trousers" else cloth)
        )
    print("classification:", {k: [o.name for o in v] for k, v in groups.items()})
    top_objs = groups["top"] + groups["zipper"]
    top = pm.join_objects(top_objs, "top") if top_objs else None
    trousers = pm.join_objects(groups["trousers"], "trousers") if groups["trousers"] else None
    pm.hem_extend(top)
    pm.bust_push(top)
    pm.top_hem_tuck(top)
    pm.waist_seam_groove(top)
    zip_tube = pm.zipper_tube(top, metal)
    pm.bottom_zip_split(top)
    if zip_tube is not None and top is not None:
        top = pm.join_objects([top, zip_tube], "top")
    peek = pm.white_peek(top, S["white"])
    if peek is not None and top is not None:
        top = pm.join_objects([top, peek], "top")
    S["top"], S["trousers"] = top, trousers
    S["joined"] = [o for o in (top, trousers) if o is not None]


def step5_drawstring():
    trousers = S["trousers"]
    cords = pm.drawstring(S["joined"], S["trousers_mat"], S["metal"])
    if cords and trousers is not None:
        trousers = pm.join_objects([trousers] + cords, "trousers")
        S["trousers"] = trousers
        S["joined"] = [o for o in (S["top"], trousers) if o is not None]
        cords = []
    S["cords"] = cords


def step6_finish():
    all_objs = S["joined"] + S["cords"]
    min_z = min(pm.world_verts(o)[2][:, 2].min() for o in all_objs)
    dz = 0.002 - float(min_z)
    for o in all_objs:
        o.location.z += dz
    print(f"ground align dz={dz:.4f}")
    all_objs = all_objs + pm.add_shoes(S["shoes_mat"])
    for obj in all_objs:
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        obj.select_set(False)
    pm.generate_planar_uv(S["top"])
    pm.generate_planar_uv(S["trousers"])
    pm.smooth_meshes(all_objs)
    for obj in all_objs:
        for poly in obj.data.polygons:
            poly.use_smooth = True
    total = sum(pm.tri_count(o) for o in all_objs)
    print("tris:", {o.name: pm.tri_count(o) for o in all_objs}, "total", total)
    if total > 50000:
        ratio = max(0.05, 50000 / total)
        for obj in all_objs:
            if pm.tri_count(obj) == 0:
                continue
            bpy.context.view_layer.objects.active = obj
            mod = obj.modifiers.new(name="Decimate", type="DECIMATE")
            mod.decimate_type = "COLLAPSE"
            mod.ratio = ratio
            mod.use_collapse_triangulate = True
            obj.select_set(True)
            bpy.ops.object.modifier_apply(modifier=mod.name)
            obj.select_set(False)
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    print("saved blend:", OUT_BLEND)
    try:
        bpy.ops.export_scene.gltf(
            filepath=OUT_GLB,
            export_format="GLB",
            export_apply=True,
            export_yup=True,
            export_cameras=False,
            export_lights=False,
        )
    except TypeError:
        bpy.ops.export_scene.gltf(filepath=OUT_GLB, export_format="GLB")
    print("LIVE_EXPORTED:", OUT_GLB, os.path.getsize(OUT_GLB))


def main():
    steps = [
        ("import", step1_import),
        ("pleats", step2_pleats),
        ("topshape", step3_topshape),
        ("materials-join", step4_materials_join),
        ("drawstring", step5_drawstring),
        ("finish-export", step6_finish),
    ]
    t = 1.5
    for name, fn in steps:
        bpy.app.timers.register(guard(name, fn), first_interval=t)
        t += 7.0
    print("LIVE_STEPS_SCHEDULED")


if __name__ == "__main__":
    main()
