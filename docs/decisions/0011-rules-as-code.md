# 0011 – Rules as modules, configured in code

- Status: accepted
- Date: 2026-12-22
- Deciders: COVA QA

## Context and problem

The rules for test cases, test plans and specs were spread over the code: values and checks in the engine, tags in an
ESLint rule, Gherkin only as a sentence in a prompt. A team that needs one more field, another limit or a stricter
Gherkin had to change the framework, and the AI assistant did not know about it.

## Options

1. **A YAML file with switches** – easy to edit, but a rule of a project itself needs code anyway.
2. **More ESLint rules** – one tool, but it does not fit Markdown artefacts and Studio could not use it.
3. **Rules as modules in TypeScript, configured in `cova.rules.ts`** – like `playwright.config.ts`.

## Decision

Option 3. A rule is one module with its check, default level, options and a sentence that explains it
(`@comdirect-qa/cova-core/rules`). `cova.rules.ts` in the root applies to all projects, one in a project on top of it.
`cova qa check`, ESLint, COVA Studio and the prompt for test cases read the same resolved rules. The standard gives the
results of before; the new Gherkin checks and the one for business language start as warnings.

Fixed are the parts COVA, Octane and Jenkins work with (ids, statuses, folders) and the rules that protect credentials,
environments and the limits of the AI agents. `cova.rules.ts` is a guard-rail file: agents can't change it.

## Consequences

- Good: a project changes its rules without a change of the framework, checked by types and tests.
- Good: `cova qa rules` answers which rules apply and who set them.
- Bad: two layers of files; a finding names its rule so that it can be found.
- Bad: the automation criteria have two places – `requirements/automation-criteria.md` for all, `automation` in
  `cova.rules.ts` for the exception of a project.
