# @comdirect-qa/cova-cli

The `cova` command of [COVA](../../README.md): COVA Studio (the local web app), run, debug, record, reports, scaffolding, setup check,
`cova browser` and the AI agents.

`npx cova --help` lists every command. Documentation: [CLI](../../docs/cli.md), or `npx cova docs cli`.

## Layers

One command layer, two front ends. ESLint (`eslint.config.mjs`) keeps the direction:

| Layer         | Folders in `src/`                                                     | May import        |
| ------------- | --------------------------------------------------------------------- | ----------------- |
| Terminal      | `cli.ts`, `commandSpec.ts`, `help.ts`, `interactive.ts`, `handlers/`  | the command layer |
| COVA Studio   | `server/` (HTTP API, chat, sync, `cova app` in `server/app.ts`)       | the command layer |
| Command layer | `commands/`, `quality/`, `acp/`, `ai/`, `model/`, `ui/`, other `*.ts` | only itself       |

A command is declared in `commandSpec.ts` (arguments, help), parsed in `handlers/` and does its work in `commands/` –
the Studio server calls the same `commands/` functions. Only `handlers/app.ts` reaches into `server/`, to start it.
