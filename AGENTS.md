# Project: Caravan — agent guide

Blender → glTF → Three.js. Domain vocabulary: `GLOSSARY.md`.

## Structure

- `blender/src/` — Blender generator scripts
- `blender/scripts/` — export and QA automation
- `public/models/` — runtime `.glb` files
- `src/materials/` — Three.js material setup
- `assets/` — art source; `assets/characters/` is the current character
- `docs/agents/` — issue tracker, triage, and domain rules

## Commands

- Build: `& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python blender/src/<asset>.py`
- Pipeline/export: `& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python blender/scripts/<script>.py`
- Web app: no `package.json` yet; add `npm run dev` / `npm run build` when it lands.

## Domain Routing

- `journey-art-direction` — before generating Blender assets, editing `blender/`, or writing Three.js materials; owns palette, smooth normals, vertex colors, and glTF constraints.
- `blender-headless` — headless, batch, or CI builds.
- `blender-swarm` — swarm, variant exploration, or visual critique loops; load with `blender-headless` and `journey-art-direction`.

## Agent workflow

- Issues/specs: GitHub Issues in `Aidonis/Caravanserai` via `gh`; see `docs/agents/issue-tracker.md`. On Windows, preserve UTF-8 (`--body-file`, no PowerShell string round-trips).
- Triage: five default labels; see `docs/agents/triage-labels.md`.
- Domain: `GLOSSARY.md` + `docs/adr/`; see `docs/agents/domain.md`.
