import { test as plain } from '@playwright/test';

import { expect, startStudio } from './studio';

// starts from the real Studio of this repository, which it only looks at
plain('opens the practice mode from Studio, ends it, and ends it with Studio', async ({ page, context }) => {
  const studio = await startStudio(false);
  try {
    await page.goto(studio.loginUrl);
    await page.goto('about:blank');
    await page.goto(`${new URL(studio.loginUrl).origin}/start`);
    const open = async () => {
      await page.getByRole('button', { name: 'Start practice mode' }).click();
      const popup = context.waitForEvent('page');
      await page.getByRole('link', { name: 'Open the practice mode' }).click();
      const practice = await popup;
      await expect(practice.getByText('Practice data')).toBeVisible();
      return practice;
    };
    const ended = 'The practice mode has ended.';

    const first = await open();
    await first.getByRole('button', { name: 'End practice' }).click();
    await expect(first.getByText(ended)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('COVA Studio was stopped.')).toHaveCount(0);

    await page.reload();
    const second = await open();
    studio.process.kill();
    await expect(second.getByText(ended)).toBeVisible({ timeout: 20_000 });
  } finally {
    studio.process.kill();
  }
});
