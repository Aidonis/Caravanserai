## Agent skills

### Issue tracker

Issues and specs live as GitHub Issues in `Aidonis/Caravanserai` (via `gh` CLI). See `docs/agents/issue-tracker.md`.
When reading or editing issue bodies on Windows, always preserve UTF-8 (`--body-file` written as UTF-8 without BOM; never round-trip through PowerShell string variables) to avoid mojibake.

### Triage labels

Uses the five default triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout: read `GLOSSARY.md` at the repo root. See `docs/agents/domain.md`.

## Codebase map

- `src/client/` — browser UI, sheets, dock, Three.js scenes, client state.
- `src/shared/` — pure domain logic, copy, protocol, validation and layout constants shared with the worker.
- `src/worker/` — Cloudflare Worker, Durable Objects and D1 access.
- `tests/unit/`, `tests/worker/`, `tests/e2e/` — Vitest unit, workerd worker and Playwright suites.
- `migrations/` — append-only local D1 schema.
- `CODING_STANDARDS.md` — read it before changing validation, DOM state attributes, clocks, layout math, UI copy or migrations.

## Commands

See `package.json` for the full list. The useful entry points are:

- `npm run dev` — Vite plus Wrangler with local D1.
- `npm run check` — the full gate: typecheck, Biome lint, glossary and unit + worker tests.
- `npm run test:e2e` — Playwright through the worktree-lock wrapper.
- `npm run build` — production build.

Run `/code-review` against the branch base before handing work back.

## Worktrees and ports

The `integration` worktree owns `feat/spec-22-caravan`; keep feature work here and leave other worktrees alone.

Every worktree gets its own `VITE_PORT` and `WORKER_PORT` (and therefore its own `WRANGLER_PERSIST_TO` state directory) so parallel dev servers and e2e runs do not share a database or ports. `.worktree.lock` serialises dev/e2e work inside one worktree; if it is held, wait for that process rather than deleting it blindly.
