"""Realism pass in Blender only, starting from the finished outfit GLB.

Run headless:
  blender --background --python tools/blender_realism.py -- <in.glb> <out.glb>

Per installed skills (3d-cloth-material, blender-pbr-materials,
blender-sculpting object-level ops, blender-asset-qa):
  1. Solidify garment shells (fabric thickness at hems/cuffs).
  2. Decimate to the web budget BEFORE displacement.
  3. Wrinkle displacement (generated elongated-noise height texture,
     UV coords) for real geometric soft folds.
  4. Rebuilt fabric textures: rib knit (top, 2048) and milton
     (trousers, 1024) shade/normal/roughness sets, file-backed PNGs
     (Method A: no pack(), no pre-save colorspace tagging — both zero
     generated pixels in Blender 5.3 background, verified).
  5. Lofted shoes replacing the scaled spheres (toe tips under hems).
  6. Weighted normals, loose-vert cleanup, asset-QA numbers printed.
"""

import math
import os
import sys

import bmesh
import bpy
import numpy as np

TMP = r"C:\Users\user\AppData\Local\Temp\opencode"
WARM_LINEAR = (0.0648, 0.0232, 0.0137)  # sRGB (72,42,31)


def tri_count(obj):
    if obj.type != "MESH":
        return 0
    return sum(max(0, len(p.vertices) - 2) for p in obj.data.polygons)


def make_image_file(name, arr, colorspace):
    size = arr.shape[0]
    img = bpy.data.images.new(name, size, size, alpha=False, float_buffer=True)
    img.pixels.foreach_set(arr.ravel())
    img.update()
    path = os.path.join(TMP, name + ".png")
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    loaded = bpy.data.images.load(path)
    loaded.colorspace_settings.name = colorspace
    return loaded


def blur_passes(a, passes_v, passes_u):
    a = a.copy()
    for _ in range(passes_v):
        a = (np.roll(a, 1, 0) + 2 * a + np.roll(a, -1, 0)) / 4
    for _ in range(passes_u):
        a = (np.roll(a, 1, 1) + 2 * a + np.roll(a, -1, 1)) / 4
    return a


def elongated_noise(rng, size, cells_v, cells_u, blur_v, blur_u):
    small = rng.random((cells_v, cells_u)).astype(np.float32)
    big = np.kron(
        small, np.ones((size // cells_v, size // cells_u), dtype=np.float32)
    )[:size, :size]
    big = blur_passes(big, blur_v, blur_u)
    return (big - big.mean()) / (big.std() + 1e-6)


def height_to_normal_rgb(height, strength):
    gy, gx = np.gradient(height)
    normals = np.stack([-gx * strength, -gy * strength, np.ones_like(gx)], axis=-1)
    normals /= np.linalg.norm(normals, axis=-1, keepdims=True)
    return (normals * 0.5 + 0.5).astype(np.float32)


def wire_textures(mat, shade_tex, norm_tex, rough_tex, sheen_weight, sheen_tint_scale, normal_strength):
    mat.node_tree.nodes.clear()
    out = mat.node_tree.nodes.new("ShaderNodeOutputMaterial")
    pr = mat.node_tree.nodes.new("BSDF_PRINCIPLED" and "ShaderNodeBsdfPrincipled")
    mat.node_tree.links.new(pr.outputs["BSDF"], out.inputs["Surface"])
    pr.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    if "Sheen Weight" in pr.inputs:
        pr.inputs["Sheen Weight"].default_value = sheen_weight
    if "Sheen Tint" in pr.inputs:
        pr.inputs["Sheen Tint"].default_value = (
            min(1.0, WARM_LINEAR[0] * sheen_tint_scale),
            min(1.0, WARM_LINEAR[1] * sheen_tint_scale),
            min(1.0, WARM_LINEAR[2] * sheen_tint_scale),
            1.0,
        )
    if "Sheen Roughness" in pr.inputs:
        pr.inputs["Sheen Roughness"].default_value = 0.6
    texcoord = mat.node_tree.nodes.new("ShaderNodeTexCoord")

    def img_node(tex):
        node = mat.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = tex
        node.extension = "REPEAT"
        mat.node_tree.links.new(texcoord.outputs["UV"], node.inputs["Vector"])
        return node

    mat.node_tree.links.new(img_node(shade_tex).outputs["Color"], pr.inputs["Base Color"])
    mat.node_tree.links.new(img_node(rough_tex).outputs["Color"], pr.inputs["Roughness"])
    nmap = mat.node_tree.nodes.new("ShaderNodeNormalMap")
    if "Strength" in nmap.inputs:
        nmap.inputs["Strength"].default_value = normal_strength
    mat.node_tree.links.new(img_node(norm_tex).outputs["Color"], nmap.inputs["Color"])
    mat.node_tree.links.new(nmap.outputs["Normal"], pr.inputs["Normal"])


def rib_textures():
    size = 2048
    rng = np.random.default_rng(7)
    x = np.linspace(0, 1, size, endpoint=False)
    ribs = 256
    phase = x * ribs * 2 * np.pi
    wrinkle = elongated_noise(rng, size, 64, 512, blur_v=10, blur_u=2)
    grain = elongated_noise(rng, size, 512, 512, blur_v=1, blur_u=1)
    shade = (0.93 + 0.07 * np.sin(phase)) * (1.0 + 0.03 * grain)
    shade_img = np.ones((size, size, 4), dtype=np.float32)
    base = np.array(WARM_LINEAR, dtype=np.float32)
    shade_img[:, :, :3] = base[None, None, :] * shade[:, :, None]
    rib_h = np.sin(phase)[None, :] * np.ones((size, 1), dtype=np.float32)
    height = rib_h * 0.4 + wrinkle * 0.8 + grain * 0.08
    norm_img = np.ones((size, size, 4), dtype=np.float32)
    norm_img[:, :, :3] = height_to_normal_rgb(height, 0.9)
    rough_vals = (0.88 + 0.035 * np.sin(phase)[None, :] + 0.03 * wrinkle).astype(np.float32)
    rough_img = np.ones((size, size, 4), dtype=np.float32)
    rough_img[:, :, :3] = rough_vals[:, :, None]
    return (
        make_image_file("T_RibShade2K", shade_img, "sRGB"),
        make_image_file("T_RibNormal2K", norm_img, "Non-Color"),
        make_image_file("T_RibRough2K", rough_img, "Non-Color"),
        wrinkle,
    )


def milton_textures():
    size = 1024
    rng = np.random.default_rng(11)
    wrinkle = elongated_noise(rng, size, 32, 128, blur_v=10, blur_u=2)
    grain = elongated_noise(rng, size, 512, 512, blur_v=1, blur_u=1)
    wn = wrinkle
    base = np.array(WARM_LINEAR, dtype=np.float32)
    shade = (0.96 + 0.04 * wn).astype(np.float32)
    shade_img = np.ones((size, size, 4), dtype=np.float32)
    shade_img[:, :, :3] = base[None, None, :] * shade[:, :, None]
    height = wn * 1.0 + grain * 0.15
    norm_img = np.ones((size, size, 4), dtype=np.float32)
    norm_img[:, :, :3] = height_to_normal_rgb(height, 0.6)
    rough_vals = (0.93 + 0.04 * wn + 0.02 * grain).astype(np.float32)
    rough_img = np.ones((size, size, 4), dtype=np.float32)
    rough_img[:, :, :3] = rough_vals[:, :, None]
    return (
        make_image_file("T_MiltonShade", shade_img, "sRGB"),
        make_image_file("T_MiltonNormal", norm_img, "Non-Color"),
        make_image_file("T_MiltonRough", rough_img, "Non-Color"),
        wrinkle,
    )


def wrinkle_height_image(wrinkle_norm):
    """Grayscale height texture (for the Displace modifier) from noise."""
    size = wrinkle_norm.shape[0]
    vals = np.clip(0.5 + 0.18 * wrinkle_norm, 0.05, 0.95).astype(np.float32)
    img = np.ones((size, size, 4), dtype=np.float32)
    img[:, :, :3] = vals[:, :, None]
    return make_image_file("T_WrinkleHeight", img, "Non-Color")


def apply_modifier(obj, mod):
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.select_set(False)


def solidify(obj, thickness=0.0025):
    mod = obj.modifiers.new("FabricThickness", "SOLIDIFY")
    mod.thickness = thickness
    mod.offset = -1.0
    apply_modifier(obj, mod)


def displace(obj, image, strength):
    tex = bpy.data.textures.new(f"{obj.name}_wrinkle", type="IMAGE")
    tex.image = image
    mod = obj.modifiers.new("WrinkleDisplace", "DISPLACE")
    mod.texture = tex
    mod.texture_coords = "UV"
    mod.direction = "NORMAL"
    mod.strength = strength
    if hasattr(mod, "mid_level"):
        mod.mid_level = 0.5
    elif hasattr(mod, "midlevel"):
        mod.midlevel = 0.5
    apply_modifier(obj, mod)


def weighted_normal(obj):
    mod = obj.modifiers.new("WeightedNormal", "WEIGHTED_NORMAL")
    mod.weight = 40
    mod.keep_sharp = True
    apply_modifier(obj, mod)


def build_shoe(side, mat):
    # Lofted shoe: sections heel(+Y) -> toe(-Y), half-ellipse arcs.
    sections = [
        (-0.145, 0.012, 0.010),
        (-0.120, 0.038, 0.024),
        (-0.080, 0.047, 0.040),
        (-0.030, 0.049, 0.052),
        (0.020, 0.048, 0.060),
        (0.060, 0.046, 0.066),
        (0.090, 0.042, 0.058),
        (0.105, 0.030, 0.040),
    ]
    arc_steps = 9
    verts = []
    for (y, hw, h) in sections:
        for j in range(arc_steps):
            a = math.pi * j / (arc_steps - 1)
            x = -math.cos(a) * hw
            z = (math.sin(a) ** 0.9) * h
            verts.append((x, y, z))
    faces = []
    cols = arc_steps
    for i in range(len(sections) - 1):
        for j in range(cols - 1):
            a = i * cols + j
            faces.append((a, a + 1, a + 1 + cols, a + cols))
        # Sole quad strip between arc endpoints (z=0 edge pair).
        a0 = i * cols
        a1 = i * cols + cols - 1
        b0 = (i + 1) * cols
        b1 = (i + 1) * cols + cols - 1
        faces.append((a0, b0, b1, a1))
    # End caps as fans to section centres.
    for si, (y, hw, h) in enumerate(sections):
        if si not in (0, len(sections) - 1):
            continue
        centre_idx = len(verts)
        verts.append((0.0, y, h * 0.4))
        base = si * cols
        for j in range(cols - 1):
            faces.append((base + j, base + j + 1, centre_idx))
    mesh = bpy.data.meshes.new(f"shoe_{side}")
    mesh.from_pydata(verts, [], faces)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(f"shoe_{side}", mesh)
    obj.location = (side * 0.125, -0.055, 0.0)
    bpy.context.collection.objects.link(obj)
    for poly in mesh.polygons:
        poly.use_smooth = True
    return obj


def qa_numbers(objects):
    for obj in objects:
        if obj.type != "MESH":
            continue
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        nonmanifold = sum(1 for e in bm.edges if len(e.link_faces) > 2)
        boundary = sum(1 for e in bm.edges if len(e.link_faces) == 1)
        wire = sum(1 for e in bm.edges if len(e.link_faces) == 0)
        loose = sum(1 for v in bm.verts if len(v.link_faces) == 0)
        bm.free()
        print(
            f"QA {obj.name}: tris={tri_count(obj)} nonmanifold={nonmanifold} "
            f"boundary={boundary} wire={wire} loose_verts={loose}"
        )


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    if len(argv) < 2:
        print("usage: blender_realism.py -- <in.glb> <out.glb>")
        return 2
    in_path, out_path = argv[0], argv[1]

    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    bpy.ops.import_scene.gltf(filepath=in_path)
    objects = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    print("objects:", {o.name: tri_count(o) for o in objects})
    top = bpy.data.objects.get("top")
    trousers = bpy.data.objects.get("trousers")
    garments = [o for o in (top, trousers) if o is not None]

    # 1. Fabric thickness on garment shells.
    for obj in garments:
        solidify(obj, 0.0025)
    print("solidify applied")

    # 2. Decimate to web budget before displacement.
    total = sum(tri_count(o) for o in garments)
    target = 45000
    if total > target:
        ratio = target / total
        for obj in garments:
            mod = obj.modifiers.new("Decimate", "DECIMATE")
            mod.decimate_type = "COLLAPSE"
            mod.ratio = ratio
            mod.use_collapse_triangulate = True
            apply_modifier(obj, mod)
        print(f"decimated {total} -> {sum(tri_count(o) for o in garments)}")

    # 3. Wrinkle displacement (geometric soft folds).
    rng = np.random.default_rng(23)
    wr_top = elongated_noise(rng, 1024, 64, 512, blur_v=10, blur_u=2)
    wr_tro = elongated_noise(rng, 1024, 32, 256, blur_v=12, blur_u=2)
    if top is not None and top.data.uv_layers:
        displace(top, wrinkle_height_image(wr_top), 0.0022)
        print("wrinkle displacement: top")
    if trousers is not None and trousers.data.uv_layers:
        displace(trousers, wrinkle_height_image(wr_tro), 0.0038)
        print("wrinkle displacement: trousers")

    # 4. Rebuilt fabric texture sets (rib top / milton trousers).
    cloth_mat = bpy.data.materials.get("M_ChocolateJersey")
    milton_mat = bpy.data.materials.get("M_MiltonTrousers")
    if cloth_mat is not None:
        shade, norm, rough, _ = rib_textures()
        wire_textures(cloth_mat, shade, norm, rough, 0.5, 1.3, 0.9)
    if milton_mat is not None:
        shade, norm, rough, _ = milton_textures()
        wire_textures(milton_mat, shade, norm, rough, 0.9, 1.5, 0.5)

    # 5. Lofted shoes replace sphere shoes.
    for obj in list(bpy.context.scene.objects):
        if obj.name.startswith("shoe") or obj.name == "shoes":
            bpy.data.objects.remove(obj, do_unlink=True)
    shoe_mat = bpy.data.materials.get("M_BlackShoes")
    if shoe_mat is None:
        shoe_mat = bpy.data.materials.new("M_BlackShoes")
        shoe_mat.use_nodes = True
        pr = next(n for n in shoe_mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        pr.inputs["Base Color"].default_value = (0.008, 0.008, 0.01, 1.0)
        pr.inputs["Roughness"].default_value = 0.55
    shoe_objs = [build_shoe(s, shoe_mat) for s in (-1, 1)]
    bpy.ops.object.select_all(action="DESELECT")
    for o in shoe_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = shoe_objs[0]
    bpy.ops.object.join()
    shoes = bpy.context.view_layer.objects.active
    shoes.name = "shoes"
    shoes.data.name = "shoes"
    print("lofted shoes built")

    # 6. Weighted normals + QA numbers.
    for obj in garments + [shoes]:
        weighted_normal(obj)
    qa_numbers(garments + [shoes])

    bpy.ops.wm.save_as_mainfile(
        filepath=r"C:\Users\user\Documents\FashionCraft\chocolate-zip-set-realism.blend"
    )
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
