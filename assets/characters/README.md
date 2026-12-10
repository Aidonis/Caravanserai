# Caravaner — low-poly character (three.js / glTF)

The dark mannequin from the character sheet, dressed in the terracotta robe,
pointed hood, neck scarf, rope belt, leg wraps and sandals. Built as a
game-ready asset for the Caravan WebGL / three.js project.

![preview](preview.png)

## Where things live

| Path | What it is |
| --- | --- |
| `public/models/caravaner.glb` | **Runtime asset.** glTF 2.0 binary, skinned, one animation, one small texture. |
| `assets/characters/caravaner.blend` | Source scene: meshes, armature, studio lights and camera. |
| `assets/characters/preview.html` | three.js viewer (orbit, wireframe, outfit toggle, skeleton). |
| `assets/characters/trim_pattern.png` | The 256×80 pattern tile used on the cuffs, hems and bands. |
| `assets/characters/preview.png` | Screenshot of the GLB running in the three.js viewer. |
| `assets/characters/versions/` | Final screenshot per version: `v1_initial_robe.png`, `v2_polished.png`, `v3_smooth_vertexcolour.png`, `v4_dressed.png`, `v4_body_faceted.png`; QA sheets in `versions/qa/`. |
| `blender/src/` | Generator scripts (`lib_character`, `build_body`, `build_outfit`, `build_rig`, `build_all`). |
| `blender/scripts/export_character.py` | Export step: cleanup, `.blend` to `assets/`, `.glb` to `public/models/`. |

## Spec

| | |
| --- | --- |
| Triangles | **12,116** (body 2,216 · outfit 9,900) |
| Objects | 2 skinned meshes: `Character_Body`, `Character_Outfit` |
| Materials | **4** — `Mat_Body`, `Mat_EyeGlow`, `Mat_Cloth`, `Mat_TrimPattern` |
| Colour | one `Col` attribute (CORNER, BYTE_COLOR): albedo + baked AO, exported as `COLOR_0` |
| Textures | 1 — `trim_pattern.png`, 256×80, NEAREST, embedded in the GLB |
| Bones | 22 (root, hips, spine, chest, neck, head, shoulder/upper_arm/forearm/hand, thigh/shin/foot/toe) |
| Skin | 4 influences max, every vertex weighted, weights sum to 1 |
| Animation | `Idle` — 4.0 s loop @ 24 fps, frame 96 == frame 0 |
| Scale | 1 unit = 1 metre; 1.86 m to the crown, 1.90 m to the hood tip; origin between the feet, Y-up |
| Facing | +Z |
| Shading | **faceted body** (flat faces); **smooth cloth** with 60° creases |
| File size | 927 KB GLB (body flat-shaded, split normals) |

## v3 — shading and material rework

v1/v2 were flat-shaded and used 11 materials, one per fabric. v3 follows
`journey-art-direction`:

- **Smooth with authored creases.** Every face is smooth-shaded; edges sharper than 60°
  are marked sharp (`shade_smooth_by_angle`) and exported as split normals. Faceting is
  no longer the default look.
- **One colour channel.** Albedo now lives in the `Col` vertex-colour attribute instead of
  a material per fabric. The glTF materials keep a white base colour, so `COLOR_0` drives
  the visible colour and Three.js needs no material swapping.
- **11 → 4 materials.** `Mat_Cloth` covers robe, lining, trim, tunic, scarf, rope, leather,
  veil and wraps; only roughness/emission differences keep a material separate
  (`Mat_Body` 0.78, `Mat_EyeGlow` emissive, `Mat_TrimPattern` textured).
- **Baked AO.** A 16-ray hemispherical trace per vertex darkens creases and contact areas
  (0.45–1.0) and is multiplied into `Col`. Pattern faces are excluded.
- **Two geometry fixes** the smoother surface exposed: leg wraps now sit 6–8 mm proud of the
  calf (they were inside it), and the hood peak is capped instead of an open hole.
- **Shoulders and hood length (review pass).** The sleeve used to start as a flat-capped
  tube at the shoulder joint, so the silhouette had no deltoid; it now rises in a raglan
  curve from the collar and closes with a rounded peak. The hood's back hem was also 7 cm
  too long and ended in a floating edge, so the lowest ring was removed and the new hem is
  tucked inside the robe where the hood emerges.

## v4 — base mannequin

The body was rebuilt from 1,684 to 2,216 triangles, using the same rig and outfit
envelope, and is flat-shaded to match the mannequin sheet:

- **Anatomy from the loft.** The torso gained clavicles, pecs with a sternum groove,
  abs and linea alba, obliques, lats, scapulae, a spine groove and glutes. The arms
  gained biceps, triceps and forearm mass; the legs gained quads, hamstrings, kneecaps,
  calves and a shin ridge.
- **Hands with fingers.** Mittens replaced by a palm plus four fanned fingers and a
  thumb, weighted to the existing hand bone.
- **Real pelvis.** The torso now carries down to a small crotch cap hidden inside the
  thighs, so the old flat disc and its ragged intersection are gone; the hip reads as a
  joint crease, though it is still a two-shell seam rather than continuous topology.
- **Shoulders.** Wider traps and a deltoid shelf on the torso meet the arm mass, so the
  sleeve's raglan no longer sits on a ball.
- **Matte body.** Roughness 0.52 to 0.78, inside the art-direction 0.75-0.95 range.
- **Eyes.** Almond slits instead of trapezoids. The bare head carries a pair on the
  skull; the veil carries its own pair on the black shell, so both the naked and dressed
  states read correctly without z-fighting or floating.
- **Facet density.** Torso 12 sides, legs 10, head 10, arms and feet 8, with fewer rings
  than the smooth pass (2,216 tris). Flat shading turns those into the sheet's large
  deliberate planes instead of a dense triangle field. The cloth stays smooth, so the
  mannequin reads as the faceted body inside soft garments.

## Use in three.js

```js
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const gltf = await new GLTFLoader().loadAsync('/models/caravaner.glb');
gltf.scene.traverse((o) => {
  if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
});
scene.add(gltf.scene);

const mixer = new THREE.AnimationMixer(gltf.scene);
mixer.clipAction(gltf.animations[0]).play();   // 'Idle'

renderer.setAnimationLoop(() => {
  mixer.update(clock.getDelta());
  renderer.render(scene, camera);
});
```

Notes:

- **Vertex colour is the albedo.** `GLTFLoader` sets `vertexColors` from `COLOR_0`
  automatically. Keep `MeshStandardMaterial`; multiplying by the white base colour is what
  preserves the palette.
- **Face is a void.** The head sits inside a near-black shell, so only the two emissive eye
  slits read, as on the sheet. The eyes use `KHR_materials_emissive_strength`.
- **Outfit is one node** (`Character_Outfit`) sharing the body's skeleton. Hide it for the
  bare mannequin; pieces: robe, under-tunic, sleeves, hood, veil, scarf, belt, leg wraps,
  sandals, pattern bands.
- **Pattern bands** are strips riding just outside the garment, UV-mapped to the tile.
  Swap `trim_pattern.png` and rebuild to change the motif; the sampler is NEAREST.
- **Skirt weighting:** robe and tunic follow hips *and* thighs (up to 55 % at the hem), so a
  walk cycle doesn't slice through them. Still a rigid skirt, not cloth sim.
- **Sleeves end mid-forearm**, like the sheet, so the mannequin's own arms and hands show.

## Preview locally

Serve the repo root, then open the viewer:

```powershell
py -m http.server 8777
# http://localhost:8777/assets/characters/preview.html
```

The viewer tries `?model=` first, then `../../public/models/caravaner.glb` (repo root
served), then `/models/caravaner.glb` (site root = `public/`), then `./caravaner.glb`.

Keys: `drag` orbit · `scroll` zoom · `W` wireframe · `O` outfit · `S` skeleton ·
`P` pause · `R` auto-rotate.

## Rebuilding

Everything is generated by script — no manual modelling.

```powershell
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python blender/src/build_all.py
```

`build_all.py` runs body → outfit → rig, then `blender/scripts/export_character.py`, which
writes `assets/characters/caravaner.blend` and `public/models/caravaner.glb`.

| Script | Builds |
| --- | --- |
| `blender/src/lib_character.py` | Mesh helpers, vertex-colour painting, 60° smooth shading, vertex AO |
| `blender/src/build_body.py` | Mannequin: torso, limbs, head, glowing eye slits, studio lighting |
| `blender/src/build_outfit.py` | Robe, under-tunic, sleeves, pointed hood, veil, scarf, braided belt, leg wraps, sandals, pattern bands |
| `blender/src/build_rig.py` | Armature, skinning, cleanup, material dedupe, smooth shading, AO, `Idle` action |
| `blender/scripts/export_character.py` | Validation pass, `.blend` + `.glb` export (`COLOR_0`, normals, skins) |

## Palette

All of these are authored as sRGB hex in `Col`; the material base colour stays white.

| Role | Hex | Where |
| --- | --- | --- |
| Body / mannequin | `#353A42` | body mesh, roughness 0.78 |
| Eye light | `#FFE7AE` | emissive material, strength 3 |
| Robe / terracotta | `#A9614B` | robe, sleeves, hood |
| Robe trim edge | `#D9C0A2` | robe opening facing |
| Robe lining | `#6B3428` | inside robe, hood, cuffs |
| Tunic / cream | `#E3D2B4` | under-tunic, leg wraps |
| Scarf | `#D3AE80` | neck wrap and tails |
| Rope | `#9A7444` | braided belt |
| Leather | `#95704F` | sandal soles and straps |
| Face void | `#0A0B0D` | veil shell |
| Pattern | `#C9A882` base, `#8E4A38` / `#EFE2C8` motifs | texture atlas |

## QA

Passed `blender-asset-qa` (`--profile game`) on `caravaner.blend`:

- 0 errors: no z-fighting, no inside-out islands, no degenerate faces, no duplicate verts,
  no n-gons, scale applied, UVs present, every vertex weighted, max 4 influences.
- Accepted warnings, with reasons:
  - **UV overlap** — only the pattern bands sample a texture and the tile repeats by design
    (sampler REPEAT). Everything else is vertex-coloured, so a bake would still need a
    fresh unwrap.
  - **146 hidden back-to-back face pairs** — deliberate layered construction (tunic inside
    robe, sleeves through the shoulder). Removing them would open the shells.
  - **8 hidden back-to-back face pairs on the body** — cap overlaps at the palm/finger
    joins; hidden inside the hand.
  - **ground_z = −1.7 mm** — sandal soles sit fractionally below zero; invisible in game.

Review renders: `versions/qa/v4_dressed_sheet.png` (front, right, back, three-quarter,
EEVEE), `versions/qa/v4_body_faceted_sheet.png` and `v4_body_faceted_hard.png` for
the bare mannequin, plus the four `v4_body_*.png` views. The older `v3_*.png` and
`review_sheet*.png` files are the previous passes.