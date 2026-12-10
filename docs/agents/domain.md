# Domain Docs

How engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read this

- **`GLOSSARY.md`** at the repo root. It is the single source of domain vocabulary.

There is currently no `docs/adr/` directory. Do not assume ADRs exist or suggest creating them upfront; resolved decisions live in `GLOSSARY.md` and the originating GitHub issue.

## File structure

This is a single-context repo:

```
/
├── GLOSSARY.md
├── docs/
│   └── agents/
└── src/
    ├── client/
    ├── shared/
    └── worker/
```

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `GLOSSARY.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag glossary conflicts

If your output needs an `_Avoid_` term, surface the conflict explicitly rather than silently overriding the glossary:

> _Uses "pomodoro", which GLOSSARY.md avoids for "Sit Together", but worth reopening because…_
