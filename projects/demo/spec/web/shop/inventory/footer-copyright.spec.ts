import { Ensure, equals } from '@serenity-js/assertions';
import { describe, it } from '@comdirect-qa/cova-core';

import { InventoryPage } from '../../../../src/screenplay/shop/inventory';
import { LogInAs } from '../../../../src/screenplay/shop/login';

describe('Footer copyright', () => {
  it(
    'shows the current-year copyright and policy text in the product overview footer',
    { tag: ['@regression'] },
    async ({ actor }) => {
      const currentYear = new Date().getFullYear();
      const expectedCopyright = `© ${currentYear} Sauce Labs. All Rights Reserved. Terms of Service | Privacy Policy`;

      await actor.attemptsTo(
        LogInAs('customer'),
        Ensure.that(InventoryPage.footerCopyright(), equals(expectedCopyright)),
      );
    },
  );
});
