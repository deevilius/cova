import { Interaction } from '@serenity-js/core';
import { BrowseTheWebWithPlaywright, type PlaywrightPage } from '@serenity-js/playwright';

/** Waits until there are no network connections for at least 500 ms (Playwright `networkidle`). */
export class WaitForNetworkIdle {
  static now(timeoutMs?: number): Interaction {
    return Interaction.where('#actor waits for the network to be idle', async (actor) => {
      const page = (await BrowseTheWebWithPlaywright.as(actor).currentPage()) as PlaywrightPage;
      const nativePage = await page.nativePage();
      await nativePage.waitForLoadState('networkidle', { timeout: timeoutMs });
    });
  }
}
