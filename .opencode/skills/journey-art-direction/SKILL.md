---
name: journey-art-direction
description: Use when generating or editing Blender assets in blender/, exporting models to public/models/, or writing Three.js materials or shaders in src/materials/. Defines Project: Caravan's Journey-like low-poly visual language, smooth-shaded normal rules, vertex-color conventions, and glTF/Three.js constraints.
---

# Journey Art Direction

Project: Caravan is a cozy, zero-guilt Ramadan social presence game. The 3D language is **a caravan at dusk**: warm, spacious, reverent, and readable on a 9:16 phone. Aim for silhouette and light, not detail.

Use this skill with `blender-core`, `blender-export-pipelines`, `blender-game-optimization`, and `blender-asset-qa`. This skill owns look and material rules; those own mechanics and QA.

## Look

- **Silhouette first.** A prop must read at 360 px wide. If it needs a texture to read, simplify the shape.
- **Warm low sun, long shadows, lantern pools.** Dusk and pre-dawn, never noon-flat or neon.
- **Matte everything.** Cloth, sand, stone, wood. Metallic 0 unless it is a lamp fitting; roughness 0.75-0.95.
- **Color blocks, not noise.** Large planes of sand, terracotta, cream, and indigo. Reserve the brightest value for lanterns and eyes.
- **Reverent, never gamified.** No prophetic figures, no worship-as-spectacle, no ritual props used as score or currency. Use abstract arches, crescents, lanterns, and textile geometry.
- **Cozy, zero-guilt.** No horror, grit, weaponry, or urgency cues. Empty space is part of the composition.

## Palette

These are the established character colors; sample `assets/characters/caravaner.glb` before matching by eye.

| Role | Hex |
| --- | --- |
| Body / mannequin | `#353A42` |
| Robe / terracotta | `#A9614B` |
| Tunic / cream | `#E3D2B4` |
| Scarf | `#D3AE80` |
| Rope | `#9A7444` |
| Leather | `#95704F` |
| Robe lining | `#6B3428` |
| Face void | `#0A0B0D` |
| Eye / lantern light | `#FFE7AE` |

Environment starts from:

| Role | Hex |
| --- | --- |
| Lit dune | `#E8C99B` |
| Dune shadow | `#C08A5E` |
| Dusk sky | `#2B3350` |
| Horizon warmth | `#F0A35E` |
| Lantern gold | `#FFC46B` |
| Night / deep shade | `#1E2A3A` |
| Palm / oasis green | `#5F7355` |
| Water | `#3E6B73` |

Do not introduce pure black or pure white. The face void is the one near-black exception.

## Form

- Low-poly means deliberate, not crude: 8-12 sides for limbs and trunks, 6-8 for props, 2-4 m facets for terrain.
- Build silhouette and color blocks before bevels or secondary shapes.
- Bevel hard edges 1-2 segments. Keep cloth as simple shells; no cloth simulation for runtime assets.
- Reuse one modular kit per scene. Instance repeated pieces in Three.js; do not duplicate geometry in the GLB.
- Keep scale real: 1 unit = 1 m, Y-up in glTF, origin at the feet or base, facing +Z.

## Smooth-shaded low-poly normals

New assets default to **smooth shading with authored hard edges**. Faceting is an accent, not the default. `assets/characters/caravaner.glb` uses `Col` and 4 materials. Its cloth is smooth with 60° creases; the base mannequin is deliberately faceted (v4) as the sheet's accent. Do not reintroduce flat cloth or a material per fabric.

1. Apply scale and rotation before shading. Non-uniform scale skews normals.
2. Shade all faces smooth, then mark edges sharp above **60 degrees**. Lower the angle for crisp machined forms; raise it for dunes and cloth.
3. In Blender 5.3, bake the angle when the mesh skins or exports:
   `bpy.ops.object.shade_smooth_by_angle(angle=math.radians(60), keep_sharp_edges=True)`
   Use `bpy.ops.object.shade_auto_smooth(use_auto_smooth=True, angle=math.radians(60))` only when the modifier can stay live and be applied before export.
4. Keep `keep_sharp_edges=True`; author extra sharps per edge where the silhouette needs a crease.
5. Add a **Weighted Normal** modifier after bevels on hard-surface pieces and apply it before export. Skip it on deforming cloth.
6. Do not hand-edit split normals unless the asset is a hero. Let the angle and sharp edges do the work.
7. UV seams and material boundaries do not need sharp edges; shading follows geometry, not texture layout.
8. Export with `export_normals=True`. Verify with a single hard light at a grazing angle; reject dark seams, faceted banding on smooth forms, or inverted normals.

## Vertex colors

Use one color attribute for palette and baked ambient occlusion. This keeps material count and draw calls low.

- Name it **`Col`**; domain **CORNER**; type **BYTE_COLOR** for shipped assets.
- Make it the active and render color:
  `mesh.color_attributes.active_color = attr`
  `mesh.color_attributes.render_color_index = mesh.color_attributes.find("Col")`
- Author sRGB hex through `color_srgb`, not `color`. Blender stores byte colors in sRGB and exports linear COLOR_0; `.color` is linear, so passing 0-1 sRGB values there skips the sRGB-to-linear transform.
  ```python
  def hex_to_srgb01(hexstr):
      h = hexstr.lstrip("#")
      return tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))

  attr.data[loop].color_srgb = (*hex_to_srgb01("#A9614B"), 1.0)
  ```
- `Col` carries **albedo**, including baked AO multiplied in (keep AO in 0.35-1.0). Keep the glTF material's base color white `[1,1,1,1]`, so Three.js multiplies COLOR_0 by white and shows the vertex color unchanged.
- Build the material with a **Color Attribute** node (`layer_name = "Col"`) linked to Principled Base Color. With `export_vertex_color='MATERIAL'` (the default), Blender then writes COLOR_0; without the node it will not.
- Use `FLOAT_COLOR` only for terrain or sky gradients that band at 8-bit. Everything else uses `BYTE_COLOR`.
- Emissive parts (lantern glass, eye slits) stay in the material, not in `Col`. Use `KHR_materials_emissive_strength`; Three.js honors it, but tone mapping decides the final bloom.
- Never store roughness, metallic, masks, or animation in `Col`. Leave custom attributes off the export unless a runtime feature needs them.

## glTF / Three.js constraints

- **Principled BSDF only.** Export base color, metallic, roughness, emission, normal, occlusion, and alpha. No procedural textures, Musgrave, Voronoi, Layer Weight, or custom node groups: they do not survive glTF.
- **Materials:** target 1-3 per asset, hard cap 6. Merge by sharing a material and varying `Col`; keep separate materials only for different roughness or emission.
- **Textures:** one small atlas per asset where a pattern is required, max 1024 px (512 for mobile props). Use NEAREST for pixel or weave patterns, LINEAR otherwise. No normal maps on low-poly forms unless a hero close-up needs them.
- **Geometry:** triangle budgets are a ceiling, not a target: hero character 8-15k, hero prop 1-3k, standard prop 300-1k, background prop 50-300, environment module 100-1.5k. Keep the visible scene under about 150k triangles on the 9:16 mobile target.
- **Draw calls:** under 100 visible per frame. Instance repeated kit pieces and merge static meshes that share a material.
- **Animation:** one armature per character, 4 influences max, bake at 24 fps, loop first frame equal to last frame. Use `export_animations=True` and named actions.
- **Export:** GLB, `export_yup=True`, `export_normals=True`, `export_texcoords=True`, `export_tangents=False` unless a normal map is used, `export_vertex_color='MATERIAL'`. Use `export_apply=True` for static meshes. For skinned meshes keep `export_apply=False` and bake the smooth-by-angle result first.
- **Three.js:** load with `GLTFLoader`; let it set `vertexColors` from COLOR_0. Use `MeshStandardMaterial`; do not replace it with `MeshBasicMaterial` or a custom shader unless the task explicitly asks. Enable `castShadow` and `receiveShadow` selectively, not on every mesh.
- **Color management:** render in linear, output sRGB (`THREE.SRGBColorSpace`), and use ACESFilmic or AgX tone mapping consistently. Test the asset against the dusk sky, not a neutral grey background.
- **Mobile:** no parallax, transmission, clearcoat, sheen, iridescence, or high-resolution textures on the 9:16 target. Prefer vertex color, one directional light, and baked AO.

## Before calling it done

Run `blender-asset-qa`, then confirm:

- the silhouette reads at phone width;
- normals are smooth where the form is smooth and crisp at authored creases;
- `Col` is the only color attribute and exported as COLOR_0;
- material count, triangle count, and texture size are inside budget;
- the GLB renders correctly in Three.js at the target aspect ratio.
