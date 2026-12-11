import { Task } from '@serenity-js/core';
import { Click, Enter, Key, Press } from '@serenity-js/web';
import { NavigateTo, SetLocalStorageItem } from '@comdirect-qa/voight-core';

import { TodoList } from './TodoList';

export interface TodoItem {
  id: string;
  title: string;
  completed: boolean;
}

export const StartWithAnEmptyList = () =>
  Task.where('#actor starts with an empty todo list', NavigateTo.homePage());

export const AddTodo = (title: string) =>
  Task.where(
    `#actor adds a todo "${title}"`,
    Enter.theValue(title).into(TodoList.newTodoInput()),
    Press.the(Key.Enter).in(TodoList.newTodoInput()),
  );

export const AddTodos = (...titles: string[]) =>
  Task.where(`#actor adds ${titles.length} todos`, ...titles.map(AddTodo));

export const CompleteTodo = (title: string) =>
  Task.where(`#actor completes "${title}"`, Click.on(TodoList.toggleOf(title)));

/** Hybrid: put todos straight into the app's local storage instead of typing them in. */
export const StartWithTodos = (todos: TodoItem[]) =>
  Task.where(
    `#actor starts with ${todos.length} todos`,
    NavigateTo.homePage(),
    SetLocalStorageItem.called('react-todos').to(todos),
    NavigateTo.homePage(),
  );
