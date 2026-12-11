---
'@comdirect-qa/tyrell-cli': minor
'@comdirect-qa/tyrell-core': minor
---

Interactive and graphical CLI: `tyrell` without a command opens a menu with wizards (run, debug, UI mode, codegen,
reports, overview, setup check, create). New commands `list`, `debug`, `ui`, `codegen` and `completion` (PowerShell,
bash), `--project` to work on projects from the repository root, `run --last-failed`, and a result summary after every
run. Core writes `target/results.json` for it. Questions are never asked in CI, when piped or with `--no-interactive`.
