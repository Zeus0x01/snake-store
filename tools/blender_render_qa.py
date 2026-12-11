"""Headless render QA for the chocolate-zip-set GLB.

Run:
  blender --background --python tools/blender_render_qa.py -- <in.glb> <out_prefix>
Renders: <out_prefix>-front.png (full outfit) and <out_prefix>-legs.png
(waist-to-hem close-up) with a neutral grey studio setup in Cycles.
"""

import math
import os
import sys

import bpy
from mathutils import Vector


def look_at(obj, target):
    direction = Vector(target) - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def render(cam_loc, target, filepath):
    cam = bpy.context.scene.camera
    cam.location = cam_loc
    look_at(cam, target)
    bpy.context.scene.render.filepath = filepath
    bpy.ops.render.render(write_still=True)
    print("RENDERED:", filepath)


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    if len(argv) < 2:
        print("usage: blender_render_qa.py -- <in.glb> <out_prefix>")
        return 2
    in_path, prefix = argv[0], argv[1]

    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    bpy.ops.import_scene.gltf(filepath=in_path)

    world = bpy.context.scene.world or bpy.data.worlds.new("World")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.45, 0.45, 0.45, 1.0)
    bg.inputs[1].default_value = 0.55

    sun_data = bpy.data.lights.new("Sun", type="SUN")
    sun_data.energy = 3.0
    sun = bpy.data.objects.new("Sun", sun_data)
    bpy.context.collection.objects.link(sun)
    sun.location = (2.5, -3.0, 4.0)
    look_at(sun, (0, 0, 0.9))

    fill_data = bpy.data.lights.new("Fill", type="SUN")
    fill_data.energy = 0.7
    fill = bpy.data.objects.new("Fill", fill_data)
    bpy.context.collection.objects.link(fill)
    fill.location = (-3.0, -2.0, 1.5)
    look_at(fill, (0, 0, 0.9))

    cam_data = bpy.data.cameras.new("Camera")
    cam_data.lens = 55
    cam = bpy.data.objects.new("Camera", cam_data)
    bpy.context.collection.objects.link(cam)
    bpy.context.scene.camera = cam

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 32
    scene.cycles.use_denoising = True
    scene.cycles.device = "CPU"
    scene.render.resolution_x = 768
    scene.render.resolution_y = 1024
    scene.render.resolution_percentage = 100

    render((0, -3.6, 1.2), (0, 0, 0.92), prefix + "-front.png")
    render((0, -1.7, 0.78), (0, 0, 0.72), prefix + "-legs.png")
    render((-3.4, 0, 1.15), (0, 0, 0.95), prefix + "-side.png")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
