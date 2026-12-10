import { type Answerable, Task } from '@serenity-js/core';
import { By, PageElement } from '@serenity-js/web';
import { DismissIfPresent } from '@comdirect-qa/tyrell-core';

/**
 * Accepts the cookie consent banner if it is shown.
 *
 * TODO(work PC): set the real selector of the consent button of the comdirect website and Protrader
 * in {@link CookieConsent.acceptButton} (or pass it with `AcceptCookieConsent.using(...)`).
 */
export class CookieConsent {
  /** Selector of the "accept" button. Placeholder until the real one is known. */
  static selector = '[data-testid="cookie-consent-accept"]';

  static acceptButton = () =>
    PageElement.located(By.css(CookieConsent.selector)).describedAs('cookie consent button');
}

export class AcceptCookieConsent {
  /** Accepts the banner using {@link CookieConsent.acceptButton}. */
  static ifShown(): Task {
    return AcceptCookieConsent.using(CookieConsent.acceptButton());
  }

  static using(button: Answerable<PageElement>): Task {
    return Task.where(`#actor accepts the cookie consent`, DismissIfPresent.the(button));
  }
}
