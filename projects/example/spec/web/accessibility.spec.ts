import { Ensure, equals } from '@serenity-js/assertions';
import { Accessibility, describe, EnsureAccessible, it } from '@comdirect-qa/tyrell-core';

import { AddTodos, StartWithAnEmptyList } from '../../src/screenplay/todos';

/**
 * Accessibility checks with axe-core. Defaults (standard, minimum impact, excluded areas,
 * disabled rules) come from the `accessibility` section of the environment.
 */
describe('Accessibility', () => {
  it('has no critical violations', { tag: ['@a11y', '@smoke'] }, async ({ actor }) => {
    await actor.attemptsTo(
      StartWithAnEmptyList(),
      AddTodos('Check accessibility'),
      EnsureAccessible.page({ minImpact: 'critical' }),
    );
  });

  it('has an accessible input for new todos', { tag: ['@a11y'] }, async ({ actor }) => {
    await actor.attemptsTo(
      StartWithAnEmptyList(),
      EnsureAccessible.within('.new-todo', { standard: 'wcag22aa' }),
    );
  });

  // A baseline of known issues: fails on new kinds of violations – and when a known one is fixed,
  // reminding you to tighten the baseline.
  it('only has known violations', { tag: ['@a11y'] }, async ({ actor }) => {
    await actor.attemptsTo(
      StartWithAnEmptyList(),
      AddTodos('Check accessibility'),
      Ensure.that(Accessibility.violatedRules(), equals(['color-contrast'])),
    );
  });
});
