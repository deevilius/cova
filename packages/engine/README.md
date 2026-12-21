# @comdirect-qa/cova-engine

The command layer of [COVA](../../README.md): workspace and projects, runs and reports, scaffolding, the setup check,
the test library and `qa/` checks, Jira/Octane/Jenkins/Confluence integration, `cova browser` and the AI sessions
with their guard rails. Two front ends build on it: the terminal ([`cova-cli`](../cli)) and COVA Studio
([`cova-server`](../server)).

The public API is `src/index.ts` (re-exported by `@comdirect-qa/cova-cli`). The front ends import other modules by
path, e.g. `@comdirect-qa/cova-engine/commands/run.js`. This package never imports a front end – ESLint checks it.
`npm run copy-docs` bundles the built documentation into `docs/`, for `cova docs` where COVA is installed.
