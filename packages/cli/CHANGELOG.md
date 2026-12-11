# @comdirect-qa/voight-cli

## 0.2.0

### Minor Changes

- First versioned release of Voight.

  - Typed, validated environment definitions with lazily resolved secrets, `TEST_ENV` selection and an environment × browser project matrix (`defineVoightConfig`)
  - Actors that browse the web, call the API of the environment, query Oracle databases, know their environment and clean up after themselves
  - Screenplay building blocks for web, API authentication, hybrid set-up and Zod contract checks
  - Oracle database ability with connection pools, multiple databases, rollback-by-default transactions and a read-only guard
  - Accessibility checks with axe-core (`EnsureAccessible`, `Accessibility`), configurable per environment
  - Serenity/JS HTML report (no Java), Playwright HTML and JUnit reports
  - `voight` CLI: `init`, `new env`, `new spec`, `doctor`, `run`, `report`

### Patch Changes

- Updated dependencies
  - @comdirect-qa/voight-core@0.2.0
