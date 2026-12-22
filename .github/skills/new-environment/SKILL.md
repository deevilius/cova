---
name: new-environment
description: 'Add a new environment to a COVA project. Use when the user wants to add a stage or environment to a test project.'
argument-hint: 'project, environment name, base URL, roles'
---

# New environment

Follow [the rulebook](../../copilot-instructions.md) and [the environment rules](../../instructions/environments.instructions.md).

Input: what the user wrote after `/new-environment` – project, environment name, base URL (and API URL, roles). If it is missing, ask for it.

0. comdirect projects (`comdirectEnvironments` in `environments/index.ts`): there is nothing to add – `--stage test21`
   works for every devxx, featxx and testxx. Credentials go into `.env.test21`, addresses into Studio (Connections).
1. Ask for anything missing: project, name, `baseUrl`, `apiUrl`, roles, whether it is production.
2. Run `npx cova new stage <name> --base-url <url> -p <project>` and adjust the generated file.
3. Credentials only as `secret('<ENV>_<ROLE>_PASSWORD')`; add the variable **names** to `.env.example`.
   Tell the tester to put the values into the git-ignored `.env.<name>` – never ask for the values in the chat.
4. Production: `production: true`, `onlyTags`, `excludeTags: ['@destructive']`.
5. Verify: `npm run typecheck`, `npx cova doctor -p <project> --stage <name>`, `npx cova list --stages -p <project> --stage <name> --json`.
