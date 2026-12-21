# @comdirect-qa/cova-cli

The `cova` command of [COVA](../../README.md): COVA Studio (the local web app), run, debug, record, reports, scaffolding, setup check,
`cova browser` and the AI agents.

`npx cova --help` lists every command. Documentation: [CLI](../../docs/cli.md), or `npx cova docs cli`.

## Packages

`cova` is three packages. ESLint (`eslint.config.mjs`) keeps the direction:

| Package                         | Content                                                                               | Imports                     |
| ------------------------------- | ------------------------------------------------------------------------------------- | --------------------------- |
| `@comdirect-qa/cova-cli` (here) | terminal front end: `bin/cova.js`, `cli.ts`, `help.ts`, `interactive.ts`, `handlers/` | engine, server (`cova app`) |
| [`cova-server`](../server)      | COVA Studio's local server                                                            | engine                      |
| [`cova-engine`](../engine)      | the command layer: `commands/`, `quality/`, `acp/`, `ai/`, …                          | neither front end           |

A command is declared in `commandSpec.ts` of the engine (arguments, help, completion), parsed in `handlers/` and
does its work in the engine's `commands/` – the Studio server calls the same functions.
