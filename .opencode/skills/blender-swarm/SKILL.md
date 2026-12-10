---
name: blender-swarm
description: Use only when the user explicitly asks to swarm Blender assets, compare best-of-N 3D variants, or run a 3D visual critique loop. Generates isolated variant scripts and 512 px clay previews, then promotes one winning GLB after at most two adversarial art-direction reviews.
---

# Blender Swarm

Opt-in quality loop. The default single-asset path is unchanged. Read `journey-art-direction` first; this skill adds process, not a second art direction. Builds and previews run through `blender-headless`.

## Contract

Freeze the brief before spawning:

- `<asset>` slug, dimensions, triangle budget, palette, camera, and target Three.js scene.
- N variants, default 3, hard cap 5.
- Exactly one winner may reach `public/models/<asset>.glb`.

| Role | Path |
| --- | --- |
| Variant scripts | `blender/scripts/<asset>_v1.py`, `_v2.py`, `_v3.py` ... up to `_vN.py` |
| Variant GLBs | `blender/tmp/<asset>/<asset>_v1.glb` ... |
| Previews | `blender/previews/<asset>_v1_3q.png`, `_v1_side.png` ... |
| Winner | `public/models/<asset>.glb` |

Every variant owns its script, GLB, and preview paths. No variant writes `public/models/`. The promoter is the only writer of the winner.

## 1. Generate

Write N isolated scripts from the frozen brief. Each script:

- uses the `blender-headless` invocation and three-line report;
- builds a complete asset, not a partial mesh;
- writes its own GLB under `blender/tmp/<asset>/`;
- reaches `QA_STATUS: PASS` before it can be judged.

Run at most 3 variants in parallel, one process each. Drop any variant that fails QA with its report; do not critique it.

## 2. Preview

For each surviving variant, render two 512x512 clay images:

- `blender/previews/<asset>_vN_3q.png` — three-quarter view;
- `blender/previews/<asset>_vN_side.png` — side silhouette.

Use Workbench solid with cavity, or EEVEE with a neutral clay material and one key light. No textures, vertex-color rainbow, or ground clutter. Fix the camera and framing across variants so the comparison is fair. The silhouette must read at 512 px.

```python
scene.render.engine = 'BLENDER_WORKBENCH'
scene.display.shading.light = 'STUDIO'
scene.display.shading.show_cavity = True
scene.render.resolution_x = scene.render.resolution_y = 512
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
```

Set `scene.render.filepath` per view and call `bpy.ops.render.render(write_still=True)`. If Workbench cannot initialize headless, fall back to EEVEE.

Previews are disposable: `blender/previews/*.png` is gitignored.

## 3. Critique

Spawn one **Art-Director Critic** subagent per round. Give it:

- the frozen brief;
- `journey-art-direction`;
- every surviving variant's three-line report and both previews;
- the instruction to be adversarial, not polite.

Require exactly three bullets, max 60 words:

```text
- WINNER: <asset>_vN | NO WINNER
- REASON: <strongest visual or technical reason>
- BLOCKER: <one fix that would change the verdict>
```

The critic compares silhouette first, then palette and form, then normals, vertex color, and glTF budget. It must name one winner or `NO WINNER`; ties are not allowed.

## 4. Revise

Max two revision loops:

1. Revise the leading variant or variants against `BLOCKER`.
2. Re-render, rerun QA, and re-critique with a fresh critic.

Stop when the critic names a winner, two loops are spent, or no variant passes QA. On `NO WINNER`, promote nothing and report the blocking issue. Revise the variant script, never the promoted file.

## 5. Promote

Promote only after `QA_STATUS: PASS` and a critic `WINNER`:

- copy `blender/tmp/<asset>/<asset>_vN.glb` to `public/models/<asset>.glb`;
- keep the winning script as `blender/scripts/<asset>.py`, or leave the `_vN` script and record the mapping;
- leave or delete losers in `blender/tmp/`; never copy them to `public/models/`.

Report a compact table: variant, `TRIS`, QA, critic verdict. End with one winner line.

## Boundaries

- Default single-asset work never invokes this skill.
- One critic per round; no nested swarms.
- No MCP dependency; builds and previews are headless.
- If the user asks for more than two revision loops, confirm before spending them.
