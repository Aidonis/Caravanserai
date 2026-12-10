# -*- coding: utf-8 -*-
"""Export the Caravaner: source .blend to assets/characters, runtime .glb to public/models."""
import os
import bpy, math

HERE = os.path.dirname(os.path.abspath(__file__))          # blender/scripts
ROOT = os.path.dirname(os.path.dirname(HERE))              # repo root
ASSETS = os.path.join(ROOT, "assets", "characters")
MODELS = os.path.join(ROOT, "public", "models")
os.makedirs(ASSETS, exist_ok=True)
os.makedirs(MODELS, exist_ok=True)
scene = bpy.context.scene

rig = bpy.data.objects["Rig"]
body = bpy.data.objects["Character_Body"]
outfit = bpy.data.objects["Character_Outfit"]

# tidy names / action
if rig.animation_data and rig.animation_data.action:
    rig.animation_data.action.name = "Idle"
    rig.animation_data.action.use_fake_user = True

for ob in (body, outfit):
    ob.data.name = ob.name

# drop unused datablocks so the file is clean
for m in list(bpy.data.materials):
    if m.users == 0:
        bpy.data.materials.remove(m)
for me in list(bpy.data.meshes):
    if me.users == 0:
        bpy.data.meshes.remove(me)
for a in list(bpy.data.actions):
    if a.users == 0:
        bpy.data.actions.remove(a)

scene.frame_set(1)

# sanity: bounds, weights, materials
lo = [1e9] * 3
hi = [-1e9] * 3
for ob in (body, outfit):
    for v in ob.data.vertices:
        w = ob.matrix_world @ v.co
        for i in range(3):
            lo[i] = min(lo[i], w[i])
            hi[i] = max(hi[i], w[i])
print("BOUNDS", [round(v, 3) for v in lo], [round(v, 3) for v in hi])

for ob in (body, outfit):
    print("OBJ", ob.name, "verts", len(ob.data.vertices), "tris",
          sum(len(p.vertices) - 2 for p in ob.data.polygons),
          "mats", [m.name for m in ob.data.materials])
    bad = sum(1 for v in ob.data.vertices if not v.groups or abs(sum(g.weight for g in v.groups) - 1.0) > 0.02)
    print("   weights off (not summing to 1):", bad)

print("BONES", len(rig.data.bones), [b.name for b in rig.data.bones][:6], "...")
print("FRAMES", scene.frame_start, scene.frame_end, "fps", scene.render.fps)

# UVs and the vertex-colour attribute the materials sample
for ob in (body, outfit):
    print("UV layers", ob.name, [l.name for l in ob.data.uv_layers])
    print("COLOR attrs", ob.name,
          [(a.name, a.data_type, a.domain, len(a.data)) for a in ob.data.color_attributes],
          "active", ob.data.color_attributes.active_color_name,
          "render", ob.data.color_attributes.render_color_index)

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ASSETS, "caravaner.blend"))

# ---------------------------------------------------------------- glTF
bpy.ops.object.select_all(action="DESELECT")
for ob in (rig, body, outfit):
    ob.select_set(True)
bpy.context.view_layer.objects.active = rig

wanted = dict(
    filepath=os.path.join(MODELS, "caravaner.glb"),
    export_format="GLB",
    use_selection=True,
    export_apply=False,          # skinned: keep the baked normals / armature live
    export_yup=True,
    export_animations=True,
    export_animation_mode="ACTIONS",
    export_bake_animation=False,
    export_frame_range=True,
    export_skins=True,
    export_influence_nb=4,
    export_all_influences=False,
    export_def_bones=False,
    export_rest_position_armature=True,
    export_materials="EXPORT",
    export_image_format="AUTO",
    export_normals=True,
    export_tangents=False,
    export_texcoords=True,
    export_extras=False,
    export_cameras=False,
    export_lights=False,
    export_optimize_animation_size=True,
    export_anim_single_armature=True,
    export_current_frame=False,
    export_hierarchy_full_collections=False,
    export_gn_mesh=False,
    export_vertex_color="MATERIAL",  # COLOR_0 only where the material samples Col
    export_all_vertex_colors=False,
)
props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
kwargs = {k: v for k, v in wanted.items() if k in props}
skipped = [k for k in wanted if k not in props]
print("SKIPPED OPTS", skipped)
bpy.ops.export_scene.gltf(**kwargs)
print("BLEND", os.path.join(ASSETS, "caravaner.blend"))
print("EXPORTED", os.path.join(MODELS, "caravaner.glb"),
      os.path.getsize(os.path.join(MODELS, "caravaner.glb")), "bytes")
