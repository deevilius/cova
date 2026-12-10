import { equals } from '@serenity-js/assertions';
import { By, PageElement, PageElements, Text } from '@serenity-js/web';

/** Lean page elements of the TodoMVC demo application. */
export class TodoList {
  static newTodoInput = () =>
    PageElement.located(By.css('.new-todo')).describedAs('the "What needs to be done?" input');

  static items = () => PageElements.located(By.css('.todo-list li')).describedAs('todo items');

  static itemTitles = () => Text.ofAll(TodoList.items());

  static itemCalled = (title: string) =>
    TodoList.items().where(Text, equals(title)).first().describedAs(`todo item "${title}"`);

  static toggleOf = (title: string) =>
    PageElement.located(By.css('.toggle')).of(TodoList.itemCalled(title)).describedAs(`toggle of "${title}"`);

  static remainingCount = () =>
    Text.of(PageElement.located(By.css('.todo-count')).describedAs('remaining items counter'));
}
