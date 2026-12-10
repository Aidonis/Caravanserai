# -*- coding: utf-8 -*-
"""Armature, skin weights, mesh cleanup and the idle clip."""
import os
import bpy, math
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
exec(compile(open(os.path.join(HERE, "lib_character.py"), encoding="utf-8").read(),
             "lib_character.py", "exec"))

TAU = math.pi * 2
A = 33.0 * math.pi / 180.0
ADIR = Vector((math.sin(A), 0.0, -math.cos(A)))
PX, PZ = 0.205, 1.440

def pt(t, side):
    return Vector((side * (PX + ADIR.x * t), 0.0, PZ + ADIR.z * t))

scene = bpy.context.scene
col = bpy.data.collections["Caravanserai"]

# ---------------------------------------------------------------- armature
arm_data = bpy.data.armatures.new("CaravanerRig")
rig = bpy.data.objects.new("Rig", arm_data)
col.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")

def bone(name, head, tail, parent=None, connect=False):
    b = arm_data.edit_bones.new(name)
    b.head = Vector(head)
    b.tail = Vector(tail)
    if parent:
        b.parent = arm_data.edit_bones[parent]
        b.use_connect = connect
    return b

bone("root", (0, 0, 0.02), (0, 0, 0.12))
bone("hips", (0, 0, 0.95), (0, 0, 1.06), "root")
bone("spine", (0, 0, 1.06), (0, 0, 1.20), "hips", True)
bone("chest", (0, 0, 1.20), (0, 0, 1.40), "spine", True)
bone("neck", (0, 0, 1.44), (0, 0, 1.56), "chest")
bone("head", (0, 0, 1.56), (0, 0, 1.79), "neck", True)

for side, sfx in ((1, ".L"), (-1, ".R")):
    bone("shoulder" + sfx, (side * 0.045, 0, 1.44), (side * PX, 0, PZ), "chest")
    bone("upper_arm" + sfx, pt(0, side), pt(0.30, side), "shoulder" + sfx)
    bone("forearm" + sfx, pt(0.30, side), pt(0.545, side), "upper_arm" + sfx, True)
    bone("hand" + sfx, pt(0.545, side), pt(0.69, side), "forearm" + sfx, True)
    bone("thigh" + sfx, (side * 0.088, 0, 0.95), (side * 0.088, -0.004, 0.505), "hips")
    bone("shin" + sfx, (side * 0.088, -0.004, 0.505), (side * 0.088, -0.006, 0.105),
         "thigh" + sfx, True)
    bone("foot" + sfx, (side * 0.088, -0.006, 0.105), (side * 0.088, -0.075, 0.028),
         "shin" + sfx, True)
    bone("toe" + sfx, (side * 0.088, -0.075, 0.028), (side * 0.088, -0.150, 0.020),
         "foot" + sfx, True)

bpy.ops.object.mode_set(mode="OBJECT")

# ---------------------------------------------------------------- skinning
def prep(ob):
    ob.parent = rig
    ob.matrix_parent_inverse = rig.matrix_world.inverted()
    m = ob.modifiers.new("Armature", "ARMATURE")
    m.object = rig
    return ob

meshes = [bpy.data.objects[n] for n in ("Body", "Eyes", "Robe", "Tunic", "Sleeves", "Hood",
                                        "Scarf", "Belt", "LegWraps", "Sandals", "Veil",
                                        "TrimBands")]

# every garment piece needs its own UV island; the bands already carry theirs
for ob in meshes:
    if ob.name == "TrimBands" or ob.data.uv_layers:
        continue
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.01)
    bpy.ops.object.mode_set(mode="OBJECT")

for ob in meshes:
    prep(ob)

# join body + eyes, and the garment pieces, so the export is two skinned meshes
def join(names, newname):
    objs = [bpy.data.objects[n] for n in names]
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = newname
    joined.data.name = newname
    return joined

body = join(["Body", "Eyes"], "Character_Body")
outfit = join(["Robe", "Tunic", "Sleeves", "Hood", "Scarf", "Belt", "LegWraps", "Sandals",
               "Veil", "TrimBands"], "Character_Outfit")

# every vertex must be weighted; fill any strays with the nearest known group
for ob in (body, outfit):
    fixed = cleanup_mesh(ob)
    print("cleanup", ob.name, "closed islands reoriented", fixed)
    missing = 0
    for v in ob.data.vertices:
        if not v.groups or sum(g.weight for g in v.groups) < 1e-4:
            missing += 1
            vg = ob.vertex_groups.get("hips")
            if vg:
                vg.add([v.index], 1.0, "REPLACE")
    print(ob.name, "verts", len(ob.data.vertices), "unweighted", missing,
          "groups", len(ob.vertex_groups))
    mats = dedupe_materials(ob)
    if ob.name == "Character_Body":
        for poly in ob.data.polygons:
            poly.use_smooth = False
        res = {"FLAT"}
    else:
        res = smooth_by_angle(ob, 60.0)
    ao = bake_vertex_ao(ob, samples=16, distance=0.30, strength=0.55, floor=0.45)
    multiply_vertex_ao(ob, ao)
    ensure_col(ob.data)
    print("SHADING", ob.name, "smooth", res, "materials", mats,
          "Col", ob.data.color_attributes.get("Col").domain,
          "AO min/avg/max", round(min(ao), 2), round(sum(ao) / len(ao), 2), round(max(ao), 2))

# ---------------------------------------------------------------- idle clip
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="POSE")
pb = rig.pose.bones
for b in pb:
    b.rotation_mode = "XYZ"

FPS = 24
LEN = 96                      # frames per loop; 0..96 with 96 == 0
scene.frame_start = 0
scene.frame_end = LEN
scene.render.fps = FPS

# start from a clean slate so only one action ends up in the file
if rig.animation_data:
    rig.animation_data_clear()
for a in list(bpy.data.actions):
    bpy.data.actions.remove(a)

def s(t):                     # 0..1 phase -> sin
    return math.sin(TAU * t)

def c(t):
    return math.cos(TAU * t)

CH = []   # (bone, channel, index, amplitude, phase, offset)

def key(bone, chan, idx, amp, phase=0.0, off=0.0, fn=s):
    CH.append((bone, chan, idx, amp, phase, off, fn))

# breathing: chest lifts and opens, spine follows a beat later
key("chest", "rot", 0, math.radians(1.1), 0.00)
key("chest", "rot", 2, math.radians(0.35), 0.25)
key("spine", "rot", 0, math.radians(0.45), 0.10)
# weight shift
key("hips", "rot", 2, math.radians(0.9), 0.00, fn=s)
key("hips", "rot", 1, math.radians(0.5), 0.25, fn=c)
key("root", "loc", 2, 0.004, 0.50, fn=s)
# head: slow look-around plus a counter-nod
key("head", "rot", 1, math.radians(2.4), 0.15, fn=s)
key("head", "rot", 0, math.radians(-0.7), 0.35)
key("neck", "rot", 0, math.radians(-0.4), 0.30)
# arms breathe with the chest, tiny sway
for sfx in (".L", ".R"):
    sg = 1 if sfx == ".L" else -1
    key("upper_arm" + sfx, "rot", 0, math.radians(0.9) * sg, 0.08, fn=s)
    key("upper_arm" + sfx, "rot", 2, math.radians(0.6) * sg, 0.20, fn=c)
    key("forearm" + sfx, "rot", 0, math.radians(0.7) * sg, 0.30, fn=s)
    key("shoulder" + sfx, "rot", 2, math.radians(0.35) * sg, 0.05, fn=s)

for frame in range(0, LEN + 1):
    t = frame / float(LEN)                # 0..1, frame 96 == frame 0
    for bone_name, chan, idx, amp, phase, off, fn in CH:
        b = pb[bone_name]
        val = off + amp * fn(t + phase)
        if chan == "rot":
            e = list(b.rotation_euler)
            e[idx] = val
            b.rotation_euler = e
            b.keyframe_insert("rotation_euler", index=idx, frame=frame)
        else:
            v = list(b.location)
            v[idx] = val
            b.location = v
            b.keyframe_insert("location", index=idx, frame=frame)

act = rig.animation_data.action
act.name = "Idle"

def all_fcurves(action):
    try:
        return list(action.fcurves)
    except AttributeError:
        pass
    out = []
    for layer in getattr(action, "layers", []):
        for strip in layer.strips:
            for cb in getattr(strip, "channelbags", []):
                out.extend(cb.fcurves)
    return out

for fc in all_fcurves(act):
    for kp in fc.keyframe_points:
        kp.interpolation = "BEZIER"
        kp.handle_left_type = kp.handle_right_type = "AUTO_CLAMPED"

bpy.ops.object.mode_set(mode="OBJECT")
print("ACTION", act.name, "frames", act.frame_range[:])

tris = sum(len(p.vertices) - 2 for ob in (body, outfit) for p in ob.data.polygons)
print("TOTAL TRIS", tris, "| body", sum(len(p.vertices) - 2 for p in body.data.polygons),
      "| outfit", sum(len(p.vertices) - 2 for p in outfit.data.polygons))
print("MATS", [m.name for m in bpy.data.materials])
