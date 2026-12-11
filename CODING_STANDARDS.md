# Coding standards

Judgement-call rules for Project: Caravan. Biome covers mechanical style; this
file covers the decisions a linter cannot make. Run `npm run check` before
handing work back.

## One source of truth for validation and state

- Runtime guards live in `src/shared/validation.ts` (`isRecord`) and the shared
  domain modules. Import them; do not copy a local `isRecord` or an ad-hoc
  shape check into a client, worker or test file.
- Derive state once in a shared pure function, then let the client, worker and
  tests consume that result. If two files need the same predicate, move it to
  `src/shared/` instead of keeping two versions in sync.

## One writer per DOM state attribute

- Each `data-*` state attribute (for example `data-online`,
  `data-avatar-state`, `data-inspect-open`) has exactly one writer: the render
  or update function that owns that element.
- Event handlers request a state change; they do not reach into another
  module's element and set the same attribute. Conflicting writers are how
  "online" and avatar-state UI drift out of sync.

## Inject time; never sleep through it

- Worker and domain logic receive a `Clock` (see `src/worker/env.ts`) and call
  `clock.now()`. Do not call `Date.now()` inside business rules.
- Tests use a `FakeClock` and advance it explicitly. Do not use
  `sleep()`, real timers or wall-clock waits to make a time-dependent test
  pass.
- Client presentation code may use frame time (`performance.now()`); that is
  rendering, not domain time.

## Share projection and layout constants

- Seat geometry, Majlis slots, projection values and other spatial constants
  live in `src/shared/constants.ts`, `src/shared/courtyard-layout.ts` and
  `src/shared/caravan-layout.ts`.
- Scenes, diegetic hit targets and UI overlays consume those exports. Do not
  re-derive seat positions, scales or projection math in a scene or test.

## UI copy follows GLOSSARY.md

- User-visible strings belong in the copy modules (`COPY`, `AUTH_COPY`,
  `CARAVAN_COPY`) or the shared metadata that feeds them.
- Use the glossary's terms and never its `_Avoid_` synonyms.
  `npm run check:glossary` enforces the high-signal bans on client and shared
  copy.
- Add `// glossary-ok` only when a literal genuinely must contain an avoided
  phrase (for example a regression fixture), never to silence normal copy.

## D1 migrations are append-only

- Never rename or remove a column inside an existing
  `CREATE TABLE IF NOT EXISTS`. Databases that already ran the migration keep
  the old shape and silently skip the new one.
- Add a new migration for every schema change; use `ALTER TABLE` for columns on
  tables that may already exist. Never edit a migration that has shipped.
- Keep timestamps as epoch milliseconds and follow the existing local D1
  workflow (`npm run db:migrate`).
