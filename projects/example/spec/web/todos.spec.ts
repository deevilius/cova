import { Ensure, equals, includes } from '@serenity-js/assertions';
import { describe, it } from '@comdirect-qa/tyrell-core';

import { AddTodos, CompleteTodo, StartWithAnEmptyList, TodoList } from '../../src/screenplay/todos';

describe('Todo list (web)', () => {
  it('lets the user record new todos', { tag: ['@smoke'] }, async ({ actor }) => {
    await actor.attemptsTo(
      StartWithAnEmptyList(),
      AddTodos('Write the test strategy', 'Automate the smoke tests'),
      Ensure.that(TodoList.itemTitles(), equals(['Write the test strategy', 'Automate the smoke tests'])),
      Ensure.that(TodoList.remainingCount(), includes('2')),
    );
  });

  it('counts only the todos that are still open', { tag: ['@regression'] }, async ({ actor }) => {
    await actor.attemptsTo(
      StartWithAnEmptyList(),
      AddTodos('Plan', 'Build', 'Ship'),
      CompleteTodo('Build'),
      Ensure.that(TodoList.remainingCount(), includes('2 items left')),
    );
  });
});
