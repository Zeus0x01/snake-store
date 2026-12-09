"""Open the finished chocolate-zip-set GLB in Blender GUI, framed front.

Run: blender --python tools/blender_open_live.py   (GUI mode, stays open)
Imports public/models/chocolate-zip-set.glb, removes the factory scene,
applies object transforms (meshopt quantization leaves scale nodes),
adds a sun + grey world, and via a delayed timer (UI ready) switches
the viewport to Rendered shading, front view, framed on the outfit.
Orbit with middle-mouse drag, zoom with the wheel, Home = frame all.
"""

import bpy
from mathutils import Vector

GLB = r"C:\Users\user\OneDrive\Desktop\My_Projects\Snake\public\models\chocolate-zip-set.glb"


def look_at(obj, target):
    direction = Vector(target) - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def delayed_setup():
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
            bpy.ops.view3d.view_selected(use_all_regions=False)
    except Exception as exc:
        print("LIVE_FRAME_SKIPPED:", exc)
    print("LIVE_READY")
    return None


def main():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)

    bpy.ops.import_scene.gltf(filepath=GLB)
    imported = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    print("LIVE_IMPORTED:", [o.name for o in imported])

    # Bake node transforms (meshopt quantization imports with scale nodes).
    for obj in imported:
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        obj.select_set(False)

    world = bpy.context.scene.world or bpy.data.worlds.new("World")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.32, 0.32, 0.32, 1.0)
    bg.inputs[1].default_value = 1.0

    light_data = bpy.data.lights.new("Sun", type="SUN")
    light_data.energy = 3.0
    sun = bpy.data.objects.new("Sun", light_data)
    bpy.context.collection.objects.link(sun)
    sun.location = (2.5, -3.0, 4.0)
    look_at(sun, (0, 0, 0.9))

    cam_data = bpy.data.cameras.new("Camera")
    cam_data.lens = 55
    cam = bpy.data.objects.new("Camera", cam_data)
    bpy.context.collection.objects.link(cam)
    cam.location = (0, -3.6, 1.2)
    look_at(cam, (0, 0, 0.95))
    bpy.context.scene.camera = cam

    for obj in imported:
        obj.select_set(True)
    if imported:
        bpy.context.view_layer.objects.active = imported[0]
    bpy.app.timers.register(delayed_setup, first_interval=1.0)
    print("LIVE_READY_SCHEDULED")


if __name__ == "__main__":
    main()
