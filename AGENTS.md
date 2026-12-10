## Agent skills

### Issue tracker

Issues and specs live as GitHub Issues in `Aidonis/Caravanserai` (via `gh` CLI). See `docs/agents/issue-tracker.md`.
When reading or editing issue bodies on Windows, always preserve UTF-8 (`--body-file` written as UTF-8 without BOM; never round-trip through PowerShell string variables) to avoid mojibake.

### Triage labels

Uses the five default triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` and `docs/adr/` at the repo root). See `docs/agents/domain.md`.
