---
name: blender-headless
description: Use only when the user explicitly asks for a headless, batch, CI, or no-GUI Blender build. Runs one isolated asset script per process and reports exactly ASSET, TRIS, and QA_STATUS; no MCP or live Blender.
---

# Blender Headless

Opt-in execution path. The default single-asset workflow is unchanged; this skill only replaces the runner.

## Contract

One build is one process with one writer:

| Role | Path |
| --- | --- |
| Entry script | `blender/scripts/<asset>.py` |
| Runtime output | `public/models/<asset>.glb` |
| Scratch | `blender/tmp/<asset>/` |

`<asset>` is lower_snake_case and identical in all three paths. `blender/scripts/` is the per-asset headless entry point; `blender/src/` remains the shared generator library, which the script may import. It owns only its own row and never edits another asset's script, GLB, or scratch directory.

## Run

Base invocation: `blender --background --python <script>`. Add `--factory-startup` to ignore user preferences and startup files.

```powershell
$blender = if ($env:BLENDER_EXE) { $env:BLENDER_EXE } else { "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" }
& $blender --background --factory-startup --python "blender/scripts/<asset>.py" -- --out "public/models/<asset>.glb"
```

- Launch with `--background --factory-startup`; build an empty scene in the script. Do not depend on the user's startup file, addons, selection, or open file.
- One process per asset. For a batch, run at most 4 processes, each with a different `<asset>`.
- Prefer `bpy.data` and `bmesh`. Wrap operators in `bpy.context.temp_override(...)` when context is needed.
- Build into `blender/tmp/<asset>/`, validate there, then replace `public/models/<asset>.glb`. On failure, leave the previous runtime GLB untouched.
- Exit non-zero on an exception, missing output, zero-byte GLB, or failed QA.

## Report

The build's own stdout is exactly three lines:

```text
ASSET: <asset>
TRIS: <integer>
QA_STATUS: PASS|FAIL
```

Print nothing else. Send diagnostics to stderr. Blender's startup banner may be filtered by a wrapper, but the three report lines must survive unchanged.

`QA_STATUS: PASS` requires:

- the GLB exists and is non-zero;
- `TRIS` is counted from the generated meshes;
- no exception, NaN, missing material, or missing normal;
- the checks from `blender-asset-qa` ran and passed.

Anything else is `FAIL`. Exit 0 only on `PASS`; exit 1 otherwise. A failed build never promotes a GLB.

## Batch

Run assets independently, up to 4 at a time:

```powershell
$assets = @("dune_rock", "lantern_post", "camp_rug")
$assets | ForEach-Object -Parallel {
    & $using:blender --background --factory-startup --python "blender/scripts/$_.py" -- --out "public/models/$_.glb"
} -ThrottleLimit 4
```

Collect one three-line report per asset. A missing or malformed report is a failure. Never run two processes against the same `<asset>`.

## Boundary

This skill does not choose variants, render previews, or critique art. Use `blender-swarm` for that, with `journey-art-direction` as the look authority.
