import { Interaction } from '@serenity-js/core';
import { BrowseTheWebWithPlaywright, type PlaywrightPage } from '@serenity-js/playwright';

/**
 * Waits until there are no network connections for at least 500 ms (Playwright `networkidle`).
 *
 * @deprecated Playwright discourages `networkidle`: pages with polling, analytics or web sockets never become idle,
 * and an idle network does not mean the page shows what the test needs. Wait for what the user sees instead:
 * `Wait.until(SomePage.element(), isVisible())` from `@serenity-js/core` and `@serenity-js/web`. Will be removed
 * in a later version.
 */
export class WaitForNetworkIdle {
  /** @deprecated Use `Wait.until(<element>, isVisible())` – see {@link WaitForNetworkIdle}. */
  static now(timeoutMs?: number): Interaction {
    return Interaction.where('#actor waits for the network to be idle', async (actor) => {
      const page = (await BrowseTheWebWithPlaywright.as(actor).currentPage()) as PlaywrightPage;
      const nativePage = await page.nativePage();
      await nativePage.waitForLoadState('networkidle', { timeout: timeoutMs });
    });
  }
}
