# Accessibility

COVA checks pages against WCAG with [axe-core](https://github.com/dequelabs/axe-core).

::: info BFSG
Since 28 June 2025 the German Accessibility Strengthening Act (Barrierefreiheitsstärkungsgesetz, BFSG) requires accessible online banking and other
consumer banking services. It refers to EN 301 549, which in turn is based on **WCAG 2.1 level AA** – the default
standard of COVA. Automated checks find a large part, but not all, of the issues; they complement manual audits.
:::

```ts
import { Ensure, equals } from '@serenity-js/assertions';
import { Accessibility, EnsureAccessible } from '@comdirect-qa/cova-core';

await actor.attemptsTo(
  EnsureAccessible.page(), // defaults of the environment
  EnsureAccessible.page({ standard: 'wcag22aa', minImpact: 'serious' }),
  EnsureAccessible.within('main form', { disableRules: ['color-contrast'] }), // part of the page only
  Ensure.that(Accessibility.violatedRules(), equals(['color-contrast'])), // baseline of known issues
);
```

## Options

| Option         | Default    | Description                                                                                              |
| -------------- | ---------- | -------------------------------------------------------------------------------------------------------- |
| `standard`     | `wcag21aa` | `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`, `best-practice` (each includes the levels below) |
| `minImpact`    | `minor`    | ignore violations below `minor` / `moderate` / `serious` / `critical`                                    |
| `include`      | whole page | CSS selectors to scan (set by `EnsureAccessible.within`)                                                 |
| `exclude`      | `[]`       | CSS selectors to skip, e.g. third-party widgets                                                          |
| `disableRules` | `[]`       | axe rule ids to skip, e.g. known issues tracked in a ticket                                              |

Defaults per environment go into the `accessibility` section of `defineEnvironment`. Options of a single check are
merged with them: `exclude` and `disableRules` are combined, everything else is overridden.

## Failures

A failing check lists every violated rule with its impact, a link to the rule documentation and the affected
elements:

```
Found 1 accessibility rule violation(s) affecting 9 element(s) on https://… (wcag21aa, impact ≥ minor):
  [serious] color-contrast: Elements must meet minimum color contrast ratio thresholds (9 element(s))
      https://dequeuniversity.com/rules/axe/4.14/color-contrast?application=playwright
      - .todo-count
      …
```

Each scan – passed or failed – is attached to the report as JSON.

## Questions

| Question                               | Returns                                                  |
| -------------------------------------- | -------------------------------------------------------- |
| `Accessibility.violations(options)`    | violations with impact, help text, link and elements     |
| `Accessibility.violatedRules(options)` | sorted rule ids – handy for baselines                    |
| `Accessibility.scan(options)`          | full result incl. number of passed and incomplete checks |

## Baselines of known issues

When an application has known issues, assert on the exact list of violated rules. The test then fails for any
**new** kind of violation – and also when a known issue is fixed, reminding you to tighten the baseline.

Tag accessibility tests with `@a11y` and run them with `npx cova run --tag @a11y`.
