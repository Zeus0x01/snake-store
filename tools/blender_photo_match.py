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
    # Sheen must carry the cloth colour, not default white (which
    # washes the dark chocolate to pale taupe under studio light).
    # Blender 5.x Principled names it "Sheen Tint" (older: "Sheen Color").
    for sheen_input in ("Sheen Tint", "Sheen Color"):
        if sheen and sheen_input in pr.inputs:
            pr.inputs[sheen_input].default_value = pr.inputs["Base Color"].default_value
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
    # Pleat flap profile (milton-soft): cloth ramps forward between
    # the two fold lines and drops back sharply outside the outer
    # line, so each pleat edge shades as a soft shadow line.
    u = world[:, 0] - cx
    prof = np.zeros_like(u)
    flap = (u >= -0.04) & (u < 0.04)
    prof[flap] = 0.028 * (u[flap] + 0.04) / 0.08
    right = (u >= 0.04) & (u < 0.07)
    prof[right] = 0.028 * (1.0 - (u[right] - 0.04) / 0.03)
    left = (u >= -0.09) & (u < -0.04)
    prof[left] = 0.014 * (1.0 - (-u[left] - 0.04) / 0.05)
    amp = prof * fade_in * fade_top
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
    new_r[ring] = (
        r[ring]
        + 0.009 * np.sin(14 * ang[ring])
        + 0.005 * np.sin(world[ring, 2] * 349.0)
    )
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
    band = world[:, 2] < mn[2] + 0.08
    if not band.any():
        return
    t = np.clip(1.0 - (world[:, 2] - mn[2]) / 0.08, 0, 1)
    scale = 1.0 - 0.04 * t
    world[band, 0] *= scale[band]
    world[band, 1] *= scale[band]
    set_world_verts(obj, mw, world)
    print(f"hem flare: {obj.name}")


def princess_grooves(obj):
    """Soft vertical seam grooves on the front bodice (princess seams)."""
    coords, mw, world = world_verts(obj)
    mn, mx = world.min(axis=0), world.max(axis=0)
    if not (mx[2] > 1.35 and mn[2] > 0.95):
        return
    dist = np.minimum(np.abs(world[:, 0] - 0.085), np.abs(world[:, 0] + 0.085))
    mask = (
        (world[:, 1] < -0.06)
        & (dist < 0.02)
        & (world[:, 2] > 1.14)
        & (world[:, 2] < 1.47)
    )
    if not mask.any():
        return
    fade_z = np.clip((world[:, 2] - 1.14) / 0.06, 0, 1) * np.clip(
        (1.47 - world[:, 2]) / 0.06, 0, 1
    )
    amp = 0.012 * np.maximum(0.0, 1.0 - dist / 0.018) * fade_z
    world[mask, 1] += amp[mask]  # push in (+Y) along the seam lines
    set_world_verts(obj, mw, world)
    print(f"princess grooves: {obj.name}")


def waist_seam_groove(top_obj):
    """Horizontal seam groove ring ~9.5 cm above the bodice hem."""
    if top_obj is None:
        return
    coords, mw, world = world_verts(top_obj)
    r = np.hypot(world[:, 0], world[:, 1])
    torso = r < 0.24
    if not torso.any():
        return
    hem_z = float(world[torso, 2].min())
    seam_z = hem_z + 0.095
    band = np.clip(1.0 - np.abs(world[:, 2] - seam_z) / 0.015, 0, 1)
    mask = torso & (band > 0)
    if not mask.any():
        return
    f = 1.0 - 0.035 * band
    world[mask, 0] *= f[mask]
    world[mask, 1] *= f[mask]
    set_world_verts(top_obj, mw, world)
    print(f"waist seam groove at z={seam_z:.3f}")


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
    tt = np.clip((t - 0.04) / 0.22, 0, 1)
    smooth = tt * tt * (3 - 2 * tt)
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
    # Long sleeves slightly over the hands: stretch the cuff segment
    # 6 cm further along the bent arm direction.
    cuff_new = test if sign > 0 else pivot + rot_y((cuff - pivot)[None, :], sign * ang_max)[0]
    direction = cuff_new - pivot
    n = np.linalg.norm(direction)
    if n > 1e-6:
        direction = direction / n
        stretch = np.clip((t - 0.88) / 0.12, 0, 1) * 0.06
        world2 += direction[None, :] * stretch[:, None]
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
    fp = [0.84, 0.86, 0.88, 0.95, 1.02, 1.0]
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
    # Lengthen the stand collar upward, then fold its top portion
    # outward/down — strongest at the front where the zipper opens.
    world[:, 2] += 0.022 * t
    fold = np.clip((t - 0.55) / 0.45, 0, 1) ** 2 * (0.3 + 0.85 * front)
    r = np.hypot(world[:, 0], world[:, 1])
    scale = np.where(r > 0.01, 1.0 + 0.15 * fold, 1.0)
    world[:, 0] *= scale
    world[:, 1] *= scale
    world[:, 2] -= 0.014 * fold
    # Open the collar at centre front (unzipped V, edges folded out).
    centre = np.clip(1.0 - np.abs(world[:, 0]) / 0.025, 0, 1) * t * t
    side = np.where(world[:, 0] >= 0, 1.0, -1.0)
    world[:, 0] += side * 0.035 * centre
    set_world_verts(obj, mw, world)
    # Fabric thickness on the folded collar edge.
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    mod = obj.modifiers.new("CollarThickness", "SOLIDIFY")
    mod.thickness = 0.003
    bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.select_set(False)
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
    world[band, 2] -= 0.065 * t
    set_world_verts(top_obj, mw, world)
    print("hem extend: top")


def bottom_zip_split(top_obj):
    """Open the two-way zip: parted at the hem up to the navel, and a
    small V opening at the upper chest/collar (user-refined spec)."""
    if top_obj is None:
        return
    coords, mw, world = world_verts(top_obj)
    torso_r = np.hypot(world[:, 0], world[:, 1])
    torso = (torso_r < 0.24) & (np.abs(world[:, 0]) < 0.06)
    mnz = float(world[torso, 2].min()) if torso.any() else float(world[:, 2].min())
    fade = np.clip((mnz + 0.20 - world[:, 2]) / 0.20, 0, 1)
    mask = (np.abs(world[:, 0]) < 0.05) & (world[:, 1] < -0.08) & (fade > 0)
    side = np.where(world[:, 0] >= 0, 1.0, -1.0)
    if mask.any():
        world[mask, 0] += side[mask] * 0.03 * fade[mask]
    # Upper-chest V: edges part increasingly above z=1.38.
    fade_top = np.clip((world[:, 2] - 1.38) / 0.10, 0, 1)
    mask_top = (np.abs(world[:, 0]) < 0.05) & (world[:, 1] < -0.08) & (fade_top > 0)
    if mask_top.any():
        world[mask_top, 0] += side[mask_top] * 0.018 * fade_top[mask_top]
    set_world_verts(top_obj, mw, world)
    print(f"zip openings: bottom {int(mask.sum())} verts, top {int(mask_top.sum())} verts")


def bust_push(top_obj):
    """Forward bust curve on the front panels (photo side profile)."""
    if top_obj is None:
        return
    coords, mw, world = world_verts(top_obj)
    front = np.clip(-world[:, 1] / 0.15, 0, 1)
    gauss = np.exp(-(((world[:, 2] - 1.34) / 0.07) ** 2))
    mask = world[:, 1] < -0.08
    world[mask, 1] -= 0.032 * gauss[mask] * front[mask]
    set_world_verts(top_obj, mw, world)
    print("bust push: top")


def top_hem_tuck(top_obj):
    """Pull the kicking back hem in toward the body and down a touch."""
    if top_obj is None:
        return
    coords, mw, world = world_verts(top_obj)
    mnz = float(world[:, 2].min())
    band = (world[:, 2] < mnz + 0.09) & (world[:, 1] > 0.03)
    if not band.any():
        return
    t = np.clip(1.0 - (world[band, 2] - mnz) / 0.09, 0, 1)
    world[band, 1] *= 1.0 - 0.28 * t
    world[band, 2] -= 0.020 * t
    set_world_verts(top_obj, mw, world)
    print("top hem tuck: back")


def apply_rib_texture(mat):
    """Fine vertical rib texture (baked into images) on the top cloth.

    Generates a tiling rib shade image (chocolate base multiplied by
    rib stripes) and a rib normal map with numpy, connects them
    directly to Principled Base Color / Normal so the glTF exporter
    embeds them as textures.
    """
    size = 1024
    ribs = 128
    x = np.linspace(0, 1, size, endpoint=False)
    phase = x * ribs * 2 * np.pi
    shade = 0.93 + 0.07 * np.sin(phase)
    # Float buffer holds LINEAR values; the image is tagged sRGB
    # before saving so the PNG bytes round-trip to the same linear.
    base = np.array([0.0648, 0.0232, 0.0137], dtype=np.float32)  # sRGB (72,42,31) warm
    shade_img = np.ones((size, size, 4), dtype=np.float32)
    cols = base[None, :] * shade[:, None]
    shade_img[:, :, :3] = np.broadcast_to(cols, (size, size, 3)).transpose(1, 0, 2) if False else cols[None, :, :].repeat(size, axis=0)
    # cols indexed [x, channel]; image rows are V — stripes vary with U (x pixel).
    shade_img[:, :, :3] = np.tile(cols[None, :, :], (size, 1, 1))

    # Combined rib + soft wrinkle heightfield -> normal map.
    rng = np.random.default_rng(7)
    small = rng.random((32, 256)).astype(np.float32)  # low-freq V, finer U (vertical streaks)
    wrinkle = np.kron(small, np.ones((size // 32, size // 256), dtype=np.float32))[:size, :size]
    for _ in range(6):
        wrinkle = (np.roll(wrinkle, 1, 0) + 2 * wrinkle + np.roll(wrinkle, -1, 0)) / 4
        wrinkle = (np.roll(wrinkle, 1, 1) + 2 * wrinkle + np.roll(wrinkle, -1, 1)) / 4
    wrinkle = (wrinkle - wrinkle.mean()) / (wrinkle.std() + 1e-6)
    rib_h = np.sin(phase)[None, :] * np.ones((size, 1), dtype=np.float32)
    height = rib_h * 0.35 + wrinkle * 0.8
    gy, gx = np.gradient(height)
    normals = np.stack([-gx * 0.8, -gy * 0.8, np.ones_like(gx)], axis=-1)
    normals /= np.linalg.norm(normals, axis=-1, keepdims=True)
    norm_rgb = (normals * 0.5 + 0.5).astype(np.float32)
    norm_img = np.ones((size, size, 4), dtype=np.float32)
    norm_img[:, :, :3] = norm_rgb

    def make_image(name, arr, colorspace):
        # Write generated pixels to a PNG on disk, then reload as a
        # file-backed image: in-memory generated images export black
        # (pack()/exporter zero them — verified empirically), while
        # file-backed images embed correctly.
        img = bpy.data.images.new(name, size, size, alpha=False, float_buffer=True)
        img.pixels.foreach_set(arr.ravel())
        img.update()
        # NOTE: do not set colorspace before save() — in Blender 5.3
        # tagging a generated float image zeroes its pixels (verified).
        path = os.path.join(
            r"C:\Users\user\AppData\Local\Temp\opencode", name + ".png"
        )
        img.filepath_raw = path
        img.file_format = "PNG"
        img.save()
        loaded = bpy.data.images.load(path)
        loaded.colorspace_settings.name = colorspace
        return loaded

    shade_tex = make_image("T_RibShade", shade_img, "sRGB")
    norm_tex = make_image("T_RibNormal", norm_img, "Non-Color")
    rough_vals = (0.88 + 0.035 * np.sin(phase)[None, :] + 0.03 * wrinkle).astype(np.float32)
    rough_img = np.ones((size, size, 4), dtype=np.float32)
    rough_img[:, :, :3] = rough_vals[:, :, None]
    rough_tex = make_image("T_RibRough", rough_img, "Non-Color")

    pr = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    pr.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    texcoord = mat.node_tree.nodes.new("ShaderNodeTexCoord")
    shade_node = mat.node_tree.nodes.new("ShaderNodeTexImage")
    shade_node.image = shade_tex
    shade_node.extension = "REPEAT"
    mat.node_tree.links.new(texcoord.outputs["UV"], shade_node.inputs["Vector"])
    mat.node_tree.links.new(shade_node.outputs["Color"], pr.inputs["Base Color"])
    norm_node = mat.node_tree.nodes.new("ShaderNodeTexImage")
    norm_node.image = norm_tex
    norm_node.extension = "REPEAT"
    mat.node_tree.links.new(texcoord.outputs["UV"], norm_node.inputs["Vector"])
    normal_map = mat.node_tree.nodes.new("ShaderNodeNormalMap")
    if "Strength" in normal_map.inputs:
        normal_map.inputs["Strength"].default_value = 0.7
    mat.node_tree.links.new(norm_node.outputs["Color"], normal_map.inputs["Color"])
    mat.node_tree.links.new(normal_map.outputs["Normal"], pr.inputs["Normal"])
    rough_node = mat.node_tree.nodes.new("ShaderNodeTexImage")
    rough_node.image = rough_tex
    rough_node.extension = "REPEAT"
    mat.node_tree.links.new(texcoord.outputs["UV"], rough_node.inputs["Vector"])
    mat.node_tree.links.new(rough_node.outputs["Color"], pr.inputs["Roughness"])
    print("rib texture applied:", mat.name)


def apply_milton_texture(mat):
    """Soft brushed-milton texture for the trousers (shade+normal+rough)."""
    size = 512
    rng = np.random.default_rng(11)
    small = rng.random((32, 128)).astype(np.float32)
    wrinkle = np.kron(
        small, np.ones((size // 32, size // 128), dtype=np.float32)
    )[:size, :size]
    grain = rng.random((size, size)).astype(np.float32)
    for _ in range(5):
        wrinkle = (np.roll(wrinkle, 1, 0) + 2 * wrinkle + np.roll(wrinkle, -1, 0)) / 4
        wrinkle = (np.roll(wrinkle, 1, 1) + 2 * wrinkle + np.roll(wrinkle, -1, 1)) / 4
        grain = (np.roll(grain, 1, 0) + 2 * grain + np.roll(grain, -1, 0)) / 4
        grain = (np.roll(grain, 1, 1) + 2 * grain + np.roll(grain, -1, 1)) / 4
    wn = (wrinkle - wrinkle.mean()) / (wrinkle.std() + 1e-6)
    gn = (grain - grain.mean()) / (grain.std() + 1e-6)
    base = np.array([0.0648, 0.0232, 0.0137], dtype=np.float32)
    shade = (0.96 + 0.04 * wn).astype(np.float32)
    shade_img = np.ones((size, size, 4), dtype=np.float32)
    shade_img[:, :, :3] = base[None, None, :] * shade[:, :, None]
    height = wn * 1.0 + gn * 0.15
    gy, gx = np.gradient(height)
    normals = np.stack([-gx * 0.6, -gy * 0.6, np.ones_like(gx)], axis=-1)
    normals /= np.linalg.norm(normals, axis=-1, keepdims=True)
    norm_img = np.ones((size, size, 4), dtype=np.float32)
    norm_img[:, :, :3] = (normals * 0.5 + 0.5).astype(np.float32)
    rough_vals = (0.93 + 0.04 * wn + 0.02 * gn).astype(np.float32)
    rough_img = np.ones((size, size, 4), dtype=np.float32)
    rough_img[:, :, :3] = rough_vals[:, :, None]

    def make_image2(name, arr, colorspace):
        img = bpy.data.images.new(name, size, size, alpha=False, float_buffer=True)
        img.pixels.foreach_set(arr.ravel())
        img.update()
        path = os.path.join(r"C:\Users\user\AppData\Local\Temp\opencode", name + ".png")
        img.filepath_raw = path
        img.file_format = "PNG"
        img.save()
        loaded = bpy.data.images.load(path)
        loaded.colorspace_settings.name = colorspace
        return loaded

    shade_tex = make_image2("T_MiltonShade", shade_img, "sRGB")
    norm_tex = make_image2("T_MiltonNormal", norm_img, "Non-Color")
    rough_tex = make_image2("T_MiltonRough", rough_img, "Non-Color")

    pr = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    pr.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    texcoord = mat.node_tree.nodes.new("ShaderNodeTexCoord")
    for tex, link_in in (
        (shade_tex, pr.inputs["Base Color"]),
        (rough_tex, pr.inputs["Roughness"]),
    ):
        node = mat.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = tex
        node.extension = "REPEAT"
        mat.node_tree.links.new(texcoord.outputs["UV"], node.inputs["Vector"])
        mat.node_tree.links.new(node.outputs["Color"], link_in)
    norm_node = mat.node_tree.nodes.new("ShaderNodeTexImage")
    norm_node.image = norm_tex
    norm_node.extension = "REPEAT"
    mat.node_tree.links.new(texcoord.outputs["UV"], norm_node.inputs["Vector"])
    normal_map = mat.node_tree.nodes.new("ShaderNodeNormalMap")
    if "Strength" in normal_map.inputs:
        normal_map.inputs["Strength"].default_value = 0.5
    mat.node_tree.links.new(norm_node.outputs["Color"], normal_map.inputs["Color"])
    mat.node_tree.links.new(normal_map.outputs["Normal"], pr.inputs["Normal"])
    print("milton texture applied:", mat.name)


def white_peek(top_obj, white_mat):
    """Thin white underlayer panel behind the bottom zip opening.

    Follows the front surface just inside the top hem centre so the
    parted bottom zip reveals white, as in the reference photo.
    """
    if top_obj is None:
        return None
    _, _, world = world_verts(top_obj)
    torso_r = np.hypot(world[:, 0], world[:, 1])
    torso = (torso_r < 0.24) & (np.abs(world[:, 0]) < 0.06)
    if not torso.any():
        return None
    hem_z = float(world[torso, 2].min())
    # Sample the front surface per column (centre column is parted by
    # the zip split near the hem, so fall back to the side average /
    # wide window there). Per-column depth keeps the panel behind the
    # curved cloth everywhere except through the opening itself.
    rows = []
    z = hem_z + 0.015
    while z < hem_z + 0.20:
        sel_wide = world[
            (np.abs(world[:, 2] - z) < 0.015)
            & (np.abs(world[:, 0]) < 0.05)
            & (world[:, 1] < -0.05)
        ]
        side_y = {}
        for cx in (-0.035, 0.035):
            sel = world[
                (np.abs(world[:, 2] - z) < 0.015)
                & (np.abs(world[:, 0] - cx) < 0.015)
                & (world[:, 1] < -0.05)
            ]
            if len(sel):
                side_y[cx] = float(sel[:, 1].min() + 0.01)
        row = []
        ok = True
        for cx in (-0.035, 0.0, 0.035):
            if cx in side_y:
                y = side_y[cx]
            elif cx == 0.0 and len(side_y) == 2:
                y = (side_y[-0.035] + side_y[0.035]) / 2 + 0.004
            elif len(sel_wide):
                y = float(sel_wide[:, 1].min() + 0.006)
            else:
                ok = False
                break
            row.append((cx, y, float(z)))
        if ok:
            rows.append(row)
        z += 0.02
    if len(rows) < 3:
        return None
    verts = [pt for row in rows for pt in row]
    faces = []
    cols = 3
    for r_i in range(len(rows) - 1):
        for c_i in range(cols - 1):
            a = r_i * cols + c_i
            faces.append((a, a + 1, a + 1 + cols, a + cols))
    mesh = bpy.data.meshes.new("white_peek_mesh")
    mesh.from_pydata(verts, [], faces)
    mesh.materials.append(white_mat)
    obj = bpy.data.objects.new("white_peek", mesh)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    mod = obj.modifiers.new("Solidify", type="SOLIDIFY")
    mod.thickness = 0.002
    bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.select_set(False)
    # Slight emission so the peek reads white inside the shadowed opening.
    _pr = next(
        (n for n in white_mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None
    )
    if _pr is not None:
        if "Emission Color" in _pr.inputs:
            _pr.inputs["Emission Color"].default_value = (1.0, 1.0, 1.0, 1.0)
        if "Emission Strength" in _pr.inputs:
            _pr.inputs["Emission Strength"].default_value = 0.06
    print("white peek panel added")
    return obj


def generate_planar_uv(obj):
    """Planar XY->UV projection for the rib texture (no UVs in FC export).

    U from world X, V from world Z, so rib stripes (varying with U)
    run vertically on front/back panels.
    """
    if obj is None or obj.type != "MESH":
        return
    mesh = obj.data
    uv_layer = mesh.uv_layers.new(name="UVMap")
    mw = np.array(obj.matrix_world, dtype=np.float64)
    n = len(mesh.vertices)
    arr = np.empty(n * 3, dtype=np.float64)
    mesh.vertices.foreach_get("co", arr)
    coords = arr.reshape(n, 3)
    homog = np.hstack([coords, np.ones((n, 1))])
    world = (mw @ homog.T).T[:, :3]
    us = (world[:, 0] + 0.4) / 0.8
    vs = world[:, 2] / 1.7
    for poly in mesh.polygons:
        for loop_idx in poly.loop_indices:
            vi = mesh.loops[loop_idx].vertex_index
            uv_layer.data[loop_idx].uv = (float(us[vi]), float(vs[vi]))
    print(f"planar UV generated: {obj.name}")


def subdivide_parts(parts):
    """SIMPLE subdivision x1 per loose part (denser mesh, same silhouette)."""
    for obj in parts:
        if obj.type != "MESH":
            continue
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        mod = obj.modifiers.new("SubdivSimple", "SUBSURF")
        mod.subdivision_type = "SIMPLE"
        mod.levels = 1
        mod.render_levels = 1
        bpy.ops.object.modifier_apply(modifier=mod.name)
        obj.select_set(False)
    print("subdivided parts (SIMPLE x4)")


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


def zipper_tube(top_obj, metal_mat):
    """Smooth metal zipper chain along the front centre of the top.

    Samples the frontmost surface near x=0 at increasing heights and
    builds a bevelled curve tube 4 mm in front of it, stopping where
    the torn top opening begins (no verts near the centreline).
    Returns the tube object (caller joins it into the top), or None.
    """
    if top_obj is None:
        return None
    _, _, world = world_verts(top_obj)
    # Start at the bodice hem (torso verts only), not the sleeve cuffs.
    torso_r = np.hypot(world[:, 0], world[:, 1])
    torso = torso_r < 0.24
    mnz = float(world[torso, 2].min()) if torso.any() else float(world[:, 2].min())
    mxz = float(world[:, 2].max())
    pts = []
    z = mnz + 0.10  # tube starts at the navel (bottom slider end)
    while z < min(mxz - 0.03, 1.34):  # stop at upper-chest opening
        sel = world[
            (np.abs(world[:, 2] - z) < 0.025)
            & (np.abs(world[:, 0]) < 0.045)
            & (world[:, 1] < -0.05)
        ]
        if len(sel) == 0 or np.abs(sel[:, 0]).min() > 0.018:
            break
        pts.append((0.0, float(sel[:, 1].min() - 0.009), float(z)))
        z += 0.02
    if len(pts) < 4:
        print("zipper tube skipped: too few sample points", len(pts))
        return None
    cu = bpy.data.curves.new("zipper_chain", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = 0.0055
    cu.bevel_resolution = 2
    spline = cu.splines.new("BEZIER")
    spline.bezier_points.add(len(pts) - 1)
    for bp, co in zip(spline.bezier_points, pts):
        bp.co = co
        bp.handle_left_type = "AUTO"
        bp.handle_right_type = "AUTO"
    obj = bpy.data.objects.new("zipper_chain", cu)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.convert(target="MESH")
    obj.data.materials.clear()
    obj.data.materials.append(metal_mat)
    obj.select_set(False)
    # Pull tab hanging at the top of the chain (where the zip opens).
    bpy.ops.mesh.primitive_cube_add(
        size=1.0,
        location=(pts[-1][0], pts[-1][1] - 0.006, pts[-1][2] - 0.010),
    )
    pull = bpy.context.view_layer.objects.active
    pull.scale = (0.008, 0.003, 0.02)
    pull.data.materials.clear()
    pull.data.materials.append(metal_mat)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    pull.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.join()
    print(f"zipper tube: {len(pts)} points, top z={pts[-1][2]:.3f} + pull tab")
    return obj


def drawstring(objects, cloth_mat, metal_mat=None):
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

    # Metal tips (aglets) at the cord ends.
    if metal_mat is not None:
        for side, zend in [(-1, 0.88), (1, 0.95)]:
            bpy.ops.mesh.primitive_cylinder_add(
                vertices=12,
                radius=0.004,
                depth=0.02,
                location=(side * 0.021, y_front - 0.028, zend - 0.006),
            )
            tip = bpy.context.view_layer.objects.active
            tip.data.materials.clear()
            tip.data.materials.append(metal_mat)
            cords.append(tip)
        print("drawstring metal tips added")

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


def add_shoes(black_mat):
    """Black shoes under the trouser hems (toe tips peek out front)."""
    shoes = []
    for side in (-1, 1):
        bpy.ops.mesh.primitive_uv_sphere_add(
            segments=24,
            ring_count=16,
            radius=1.0,
            location=(side * 0.125, -0.065, 0.02),
        )
        obj = bpy.context.view_layer.objects.active
        obj.name = f"shoe_{'l' if side < 0 else 'r'}"
        obj.scale = (0.045, 0.135, 0.02)
        # Taper the toe (local -Y end) so only a low toe tip peeks
        # out below the trouser hem, like the photo.
        for v in obj.data.vertices:
            if v.co.y < -0.3:
                taper = 1.0 - 0.5 * ((-v.co.y - 0.3) / 0.7)
                v.co.x *= taper
                v.co.z *= taper
        obj.data.materials.clear()
        obj.data.materials.append(black_mat)
        shoes.append(obj)
    joined = join_objects(shoes, "shoes") if len(shoes) > 1 else shoes[0]
    print("black shoes added")
    return [joined]


def smooth_meshes(objects):
    """Laplacian smoothing to remove simulation surface artifacts."""
    for obj in objects:
        if obj.type != "MESH":
            continue
        bpy.context.view_layer.objects.active = obj
        mod = obj.modifiers.new("Smooth", "SMOOTH")
        mod.factor = 0.35
        mod.iterations = 2
        if hasattr(mod, "use_volume_preserve"):
            mod.use_volume_preserve = True
        obj.select_set(True)
        bpy.ops.object.modifier_apply(modifier=mod.name)
        obj.select_set(False)
    print("laplacian smooth applied")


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
    subdivide_parts(parts)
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
        princess_grooves(obj)

    # 4. Materials: one shared cloth + metal for zipper strips.
    cloth = make_material("M_ChocolateJersey", (72, 42, 31), roughness=0.92, sheen=0.35)
    apply_rib_texture(cloth)
    white = make_material("M_WhiteUnderlayer", (235, 235, 230), roughness=0.9)
    # Trousers: milton finish — same colour, softer brushed surface
    # (higher roughness, stronger lighter sheen), no linen creases.
    trousers_mat = make_material("M_MiltonTrousers", (72, 42, 31), roughness=0.95, sheen=0.6)
    _pr = next(n for n in trousers_mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    if "Sheen Tint" in _pr.inputs:
        _b = _pr.inputs["Base Color"].default_value
        _pr.inputs["Sheen Tint"].default_value = (
            min(1.0, _b[0] * 1.8),
            min(1.0, _b[1] * 1.8),
            min(1.0, _b[2] * 1.8),
            1.0,
        )
    apply_milton_texture(trousers_mat)
    shoes_mat = make_material("M_BlackShoes", (18, 18, 20), roughness=0.55)
    metal = make_material("M_ZipperMetal", (170, 170, 175), roughness=0.5, metallic=0.35)
    groups = {"top": [], "trousers": [], "zipper": []}
    for obj in parts:
        _, _, world = world_verts(obj)
        kind = classify(obj, world)
        groups[kind].append(obj)
        obj.data.materials.clear()
        obj.data.materials.append(
            metal if kind == "zipper" else (trousers_mat if kind == "trousers" else cloth)
        )
    print("classification:", {k: [o.name for o in v] for k, v in groups.items()})

    top_objs = groups["top"] + groups["zipper"]
    top = join_objects(top_objs, "top") if top_objs else None
    trousers = join_objects(groups["trousers"], "trousers") if groups["trousers"] else None
    joined = [o for o in (top, trousers) if o is not None]
    hem_extend(top)
    bust_push(top)
    top_hem_tuck(top)
    waist_seam_groove(top)
    zip_tube = zipper_tube(top, metal)
    bottom_zip_split(top)
    if zip_tube is not None and top is not None:
        top = join_objects([top, zip_tube], "top")
    peek = white_peek(top, white)
    if peek is not None and top is not None:
        top = join_objects([top, peek], "top")
    joined = [o for o in (top, trousers) if o is not None]

    # 5. Drawstring cords in the shared cloth material, joined into trousers.
    cords = drawstring(joined, trousers_mat, metal)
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

    # Black shoes at final floor height (after ground align).
    all_objs = all_objs + add_shoes(shoes_mat)

    # Bake object transforms so exported accessors carry world bounds.
    for obj in all_objs:
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        obj.select_set(False)

    generate_planar_uv(top)
    generate_planar_uv(trousers)
    smooth_meshes(all_objs)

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
