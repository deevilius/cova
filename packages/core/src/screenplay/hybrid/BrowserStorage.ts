import { type Answerable, d, Interaction, type PerformsActivities } from '@serenity-js/core';
import { type CookieData, ExecuteScript, Page } from '@serenity-js/web';

/**
 * Hybrid building blocks: transfer state obtained via the API (tokens, sessions, seeded data)
 * into the browser to skip slow UI set-up steps.
 */
export class SetLocalStorageItem {
  static called(key: Answerable<string>) {
    return {
      to: (value: Answerable<unknown>): Interaction =>
        Interaction.where(d`#actor sets local storage item ${key}`, async (actor) => {
          const name = await actor.answer(key);
          const answered = await actor.answer(value);
          const serialised = typeof answered === 'string' ? answered : JSON.stringify(answered);
          await (actor as unknown as PerformsActivities).attemptsTo(
            ExecuteScript.sync(`window.localStorage.setItem(arguments[0], arguments[1]);`).withArguments(
              name,
              serialised,
            ),
          );
        }),
    };
  }
}

export class AddCookie {
  static with(cookie: Answerable<CookieData>): Interaction {
    // the description never includes the cookie: its value is typically a session id or token
    return Interaction.where(`#actor adds a cookie`, async (actor) => {
      const page = await actor.answer(Page.current());
      await page.setCookie(await actor.answer(cookie));
    });
  }
}
