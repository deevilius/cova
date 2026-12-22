# Rules

What a test case looks like, how Gherkin is written, what a test plan needs, which tags exist: these are rules, and
every rule is a small module of its own. `cova.rules.ts` switches them on and off, sets their limits, describes the
test case of your team and adds rules of your own. Why it is built this way:
[decision 0011](../decisions/0011-rules-as-code.md).

```sh
npx cova qa rules -p demo          # the rules that apply, with level, limits and the file that set them
npx cova qa check -p demo          # checks the test artefacts; every finding ends with its rule, e.g. (gherkin/max-steps)
npm run lint                       # checks the code of the tests (cova/…)
```

## Where rules are set

1. the **standard** of COVA,
2. `cova.rules.ts` in the root of the repository – for all projects,
3. `projects/<name>/cova.rules.ts` – for one project.

Each layer changes only what it names; the rest stays. A new file for a project:

```ts
// projects/shop/cova.rules.ts
import { defineRules } from '@comdirect-qa/cova-core/rules';

export default defineRules({
  rules: {
    'gherkin/given-when-then': 'error',
    'gherkin/max-steps': ['error', { max: 8 }],
    'case/title-length': 'warning',
    'library/case-lists-spec': 'off',
  },
});
```

| Level     | Effect                                                               |
| --------- | -------------------------------------------------------------------- |
| `off`     | not checked                                                          |
| `warning` | shown, the build stays green                                         |
| `error`   | `cova qa check` or `npm run lint` fails; Studio does not save a case |

A mistake in the file, such as an unknown rule or option, stops the command with a message that names it.

## What a test case looks like

`testCase` describes it. Without it a case looks as in [Test library](test-library.md).

```ts
export default defineRules({
  testCase: {
    priorities: ['high', 'critical'],
    fields: {
      requirement: {
        label: 'FA',
        description: 'number of the business requirement',
        pattern: /^FA-\d+$/,
        list: true,
        required: ['reviewed', 'published'],
      },
      risk: { values: ['A', 'B', 'C'] },
    },
    sections: {
      preconditions: { required: true },
      testData: { heading: 'Test data', description: 'customers and accounts of the case' },
    },
  },
});
```

| Key                   | Meaning                                                                                                                                                             |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kinds`, `priorities` | the values the project uses, out of the standard ones                                                                                                               |
| `fields`              | additional front matter fields: `label`, `description`, `required`, `list`, `values`, `pattern`                                                                     |
| `sections`            | additional sections (`## …`), and changes to `preconditions`, `steps`, `expectedResults` and `gherkin`: `heading`, `aliases`, `numbered`, `description`, `required` |
| `required`            | `true`, or the statuses in which it is needed – a draft may be incomplete                                                                                           |

COVA Studio shows the additional fields and sections in the form of a case. Sections go to Octane with the
description of the test and count as a change of the case; fields stay in Git. A section with a new `heading` is still
read under its former one. Remove a section from the definition only when no case has it any more: Studio does not
write sections it does not know.

## The rules

`cova qa rules` prints the current list with levels and limits. The groups:

| Group        | Checks                                                                                                   | Run by          |
| ------------ | -------------------------------------------------------------------------------------------------------- | --------------- |
| `case/…`     | a test case: steps, expected results, linked spec, length, business language                             | `cova qa check` |
| `gherkin/…`  | the `## Gherkin` section: syntax, one scenario, Given → When → Then, number of steps, Examples, language | `cova qa check` |
| `library/…`  | cases and specs that name each other, changes since the publish to Octane                                | `cova qa check` |
| `plan/…`     | test plans                                                                                               | `cova qa check` |
| `session/…`  | exploration reports                                                                                      | `cova qa check` |
| `artefact/…` | size of evidence, age of page snapshots                                                                  | `cova qa check` |
| `cova/…`     | the code of the tests                                                                                    | `npm run lint`  |

Gherkin rules understand English and German keywords. They are warnings in the standard; raise them to `error` when the
existing cases are clean.

## A rule of your own

One file per rule, for example in `projects/<name>/rules/`, or in `rules/` of the repository for all projects:

```ts
// projects/demo/rules/titleWithoutTechnique.ts
import { caseRule } from '@comdirect-qa/cova-core/rules';

export const titleWithoutTechnique = caseRule<{ words: string[] }>({
  id: 'demo/title-without-technique',
  options: { words: ['button', 'field', 'click', 'page'] },
  describe: ({ words }) =>
    `The title says what the user can do, without words for the technique (${words.join(', ')}).`,
  check: ({ title }, { words }) => {
    const word = words.find((entry) => title.toLowerCase().split(/\W+/).includes(entry));
    return word && `the title says "${word}" – write what the user can do or sees`;
  },
});
```

`check` returns a message, several, or nothing when all is well. `describe` explains the rule: `cova qa rules` prints it,
and the AI assistant gets it when it writes test cases. Then add it:

```ts
export default defineRules({
  customRules: [titleWithoutTechnique],
  rules: { 'demo/title-without-technique': ['warning', { words: ['button'] }] },
});
```

| Made with     | Sees                                                             |
| ------------- | ---------------------------------------------------------------- |
| `caseRule`    | the test case: title, steps, fields, sections …                  |
| `gherkinRule` | the scenarios with their steps, and the test case they belong to |
| `planRule`    | front matter and text of a test plan                             |
| `sessionRule` | front matter and text of an exploration report                   |

The reference is `projects/demo/cova.rules.ts`.

## Sharing a set

A set of rules is a value. Keep it in a file and build on it with `extends`; what the project sets itself wins:

```ts
export default defineRules({ extends: [strictGherkin, tradingCases], rules: { 'case/max-steps': 'off' } });
```

## Tags and automation

```ts
import { defineRules, standardTags } from '@comdirect-qa/cova-core/rules';

export default defineRules({
  tags: [...standardTags, '@nightly'], // for cova/require-test-tag
  automation: { threshold: 7 }, // overrides requirements/automation-criteria.md for this project
});
```

## What stays fixed

- **What COVA works with**: the form of the ids, the statuses, the fields every case has, the folders, links that must
  exist. Octane, Jenkins and Studio rely on them.
- **What protects**: `cova/no-hardcoded-credentials`, `cova/no-define-environment`, the limits of the
  [environments](environments.md) and the guard rails of the AI agents ([AI harness](../security/ai-harness.md)).

AI agents can't change `cova.rules.ts` or the files in `rules/`: they would set their own limits. A person changes them
through a pull request, or an agent in a maintenance session.

The criteria for requirements are a rule set of their own, written for people and the AI: `requirements/catalog.md`, see
[Checking requirements](requirements-review.md).
