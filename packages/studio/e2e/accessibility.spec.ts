import AxeBuilder from '@axe-core/playwright';

import { expect, test } from './studio';

const SCREENS = [
  '/',
  '/tickets/SHOP-101',
  '/tickets/SHOP-104',
  '/library',
  '/insights',
  '/run',
  '/tests',
  '/results',
  '/ai',
  '/start',
  '/connections',
  '/setup',
  '/create',
  '/docs',
];

for (const theme of ['light', 'dark'] as const) {
  test(`every screen is accessible in the ${theme} theme`, async ({ page }) => {
    if (theme === 'dark') {
      await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    }
    await expect(page.locator(':root')).toHaveAttribute('data-theme', theme);
    for (const screen of SCREENS) {
      await test.step(screen, async () => {
        await page.goto(screen);
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeAttached();
        await page.waitForLoadState('networkidle').catch(() => {});
        const { violations } = await new AxeBuilder({ page }).analyze();
        expect
          .soft(
            violations.map(
              ({ id, nodes }) =>
                `${id}: ${nodes.map((node) => `${node.target.join(' ')} – ${node.any[0]?.message ?? ''}`).join('; ')}`,
            ),
            screen,
          )
          .toEqual([]);
      });
    }
  });
}
