# Contributing

```sh
npm install
npx playwright install chromium
npm run build && npm run test:unit   # unit tests of every package
npm run test:coverage                # the same with coverage (packages/*/coverage/index.html)
npm test                             # end-to-end tests of the demo project
npm run docs                         # documentation with live reload
```

- **Build**: `npm run build` is `tsc -b tsconfig.build.json` – TypeScript project references. The root
  `tsconfig.build.json` lists the framework packages; each package's `tsconfig.build.json` names the packages it
  imports (`references`), so they are built first and only when something changed (`dist/.tsbuildinfo`). A new
  package goes into both lists. `npm run build:clean` removes all outputs; `npm run build -w <package>` builds one
  package with what it needs. In a git checkout `cova` checks on every start whether a package's `src/` or
  `tsconfig.build.json` is newer than its `dist/.tsbuildinfo` and then runs the same build
  (`packages/cli/bin/ensure-build.js`; `COVA_SKIP_BUILD_CHECK=1` turns it off).
- **Coverage**: `npm run test:coverage` measures the unit tests of each package (V8) and fails when a package falls
  below its thresholds in `vitest.config.mts` (shared settings: `vitest.coverage.mjs`). It is part of
  `npm run verify`, so Jenkins, GitHub CI and the pre-push hook all check the thresholds. Raise a threshold when coverage grows; never
  lower it to make a build green – write the missing test.
- Code style: `npm run lint` and `npm run format` (ESLint + Prettier); `npm run format:check` checks without writing.
- **Commit messages follow Conventional Commits** (`feat(cli): …`, `fix(core): …`) – the `commit-msg` hook checks
  them. Versions and the changelog are generated from them by `npm run release`; see
  [docs/contributing/releasing.md](docs/contributing/releasing.md).
- Document new public building blocks with TSDoc comments; they appear in the generated API reference.
- Add or update guides in `docs/guide/` when behaviour changes.
- **No real customer data, no credentials, no internal addresses in the repository** – credentials only via
  `secret()` and `.env.<stage>` (git-ignored) or Jenkins credentials.

## Branches

One shared `main`, changed only through pull requests, and a short-lived branch per piece of work, deleted after the
merge – see [docs/contributing/branching.md](docs/contributing/branching.md) and decision 0008. `cova` fast-forwards a
clean `main` on start (`packages/cli/bin/self-update.js`; `git config cova.autoUpdate false` or `COVA_SKIP_UPDATE=1`
turns it off).

## Git hooks

`npm install` activates the Git hooks in `.husky/` (Husky + lint-staged):

- **pre-commit** – ESLint (`--fix`) and Prettier on the staged files only. Fixes are committed with them; an
  error that can't be fixed automatically stops the commit.
- **pre-push** – `npm run verify` (lint, format check, build, typecheck, unit tests with coverage), the same script as the
  Jenkins `Verify` stage and the GitHub CI.

Skip them with `git commit --no-verify` / `git push --no-verify` only in an emergency – Jenkins runs the same
checks and turns the build red anyway. Set `HUSKY=0` to disable the hooks for a
shell session.

## AI assistant rules

The rules for GitHub Copilot live in `.github/` (see [docs/guide/ai-assistant.md](docs/guide/ai-assistant.md)).
To change `packages/*` with Copilot, pick the **cova-framework** agent – the default mode and the test agents refuse.
When you change a convention, change these together so they stay in sync:

- the rulebook `.github/copilot-instructions.md` and the matching `.github/instructions/*.instructions.md`
- the rule that enforces it, if it can be checked mechanically: `packages/core/src/rules/standard/` for test artefacts,
  `eslint/cova-rules` for code – or only its level in `cova.rules.ts` ([docs/guide/rules.md](docs/guide/rules.md))
- the reference code in `projects/demo`
