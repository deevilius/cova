import { type Answerable, Check, Task } from '@serenity-js/core';
import { Click, isVisible, type PageElement } from '@serenity-js/web';

/**
 * Clicks an element (cookie banner, newsletter popup, …) only if it is visible.
 *
 * @example
 * DismissIfPresent.the(PageElement.located(By.css('#accept-cookies')).describedAs('cookie banner'))
 */
export class DismissIfPresent {
  static the(element: Answerable<PageElement>): Task {
    return Task.where(
      `#actor dismisses ${element} if present`,
      Check.whether(element, isVisible()).andIfSo(Click.on(element)),
    );
  }
}
