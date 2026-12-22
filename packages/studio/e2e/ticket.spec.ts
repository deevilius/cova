import type { Page } from '@playwright/test';

import { expect, test } from './studio';

/** Allows every step the agent asks for, until it is the tester's turn again. */
async function allowAll(page: Page): Promise<void> {
  const allow = page.getByRole('button', { name: 'Allow once' });
  const yourTurn = page.getByRole('status').filter({ hasText: 'Your turn' });
  await expect(async () => {
    if (await allow.isVisible()) {
      await allow.click();
    }
    await expect(yourTurn).toBeVisible({ timeout: 250 });
  }).toPass({ intervals: [100] });
}

/** Ends the session with the agent and goes back to the ticket. */
async function backToTicket(page: Page, key: string): Promise<void> {
  await page.getByRole('button', { name: 'End session' }).click();
  await page.getByRole('button', { name: `Back to ${key}` }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(key);
}

test('takes a ticket from its requirement to automated tests', async ({ page }) => {
  await page.getByRole('button', { name: 'Start with SHOP-101' }).click();
  const lifecycle = page.getByRole('list', { name: 'Lifecycle' });

  await test.step('analyze: questions to the author, then none are left', async () => {
    await page.getByRole('button', { name: 'Check with the analyst' }).click();
    await allowAll(page);
    await expect(page.getByRole('list', { name: 'Conversation' })).toContainText('I have 3 questions');
    await page.getByLabel('Your message to the agent').fill('post');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByRole('list', { name: 'Conversation' })).toContainText('cova confluence comment');
    await allowAll(page);
    await backToTicket(page, 'SHOP-101');
    await page.getByRole('button', { name: 'Check with the analyst' }).click();
    await allowAll(page);
    await backToTicket(page, 'SHOP-101');
    await expect(lifecycle.getByRole('listitem').first()).toHaveClass(/done/);
  });

  const cases = page.getByRole('table', { name: 'Test cases of the ticket' });
  await test.step('design: three drafts, reviewed one by one', async () => {
    await page.getByRole('button', { name: 'Generate test cases with AI' }).click();
    await allowAll(page);
    await backToTicket(page, 'SHOP-101');
    await expect(cases.getByRole('row')).toHaveCount(4);
    await expect(lifecycle.locator('[aria-current=step]')).toContainText('Design');
    for (const left of [2, 1, 0]) {
      await cases.getByRole('button', { name: 'Mark reviewed' }).first().click();
      await expect(cases.getByRole('button', { name: 'Mark reviewed' })).toHaveCount(left);
    }
  });

  await test.step('publish: the manual cases go to Octane', async () => {
    await expect(lifecycle.locator('[aria-current=step]')).toContainText('Publish');
    const choice = page.getByRole('list', { name: 'Cases to publish' }).getByRole('checkbox');
    for (const box of await choice.all()) {
      await box.check();
    }
    await page.getByRole('button', { name: 'Publish 3 cases to Octane' }).click();
    await expect(
      page.getByRole('list', { name: 'Publish result' }).getByText('created in Octane'),
    ).toHaveCount(3);
  });

  await test.step('automate: two are suggested, the layout stays manual', async () => {
    await expect(lifecycle.locator('[aria-current=step]')).toContainText('Automate');
    const suggestions = page.getByRole('table', { name: 'Automation suggestions' });
    await expect(suggestions.getByText('suggested', { exact: true })).toHaveCount(2);
    await expect(suggestions).toContainText('a judgement, not a check ("layout")');
    await page.getByRole('button', { name: 'Plan the automation of 2 cases' }).click();
    await allowAll(page);
    await page.getByRole('button', { name: 'End session' }).click();
    await page.getByRole('button', { name: /^Write the tests of/ }).click();
    await page.getByRole('button', { name: /^Start/ }).click();
    await allowAll(page);
    await backToTicket(page, 'SHOP-101');
    await expect(cases.getByRole('cell', { name: '1 spec' })).toHaveCount(2);
  });

  await test.step('publish again: the automated cases get automated tests', async () => {
    const changed = page.getByRole('list', { name: 'Cases to publish' }).getByRole('checkbox');
    await expect(changed).toHaveCount(2);
    await changed.first().check();
    await page.getByRole('button', { name: 'Publish 1 case to Octane' }).click();
    await expect(page.getByRole('list', { name: 'Publish result' })).toContainText('as automated test');
  });

  await expect(page.getByRole('button', { name: 'Run 1 spec on demo' })).toBeEnabled();
});

test('shows for every kind of ticket what comes next', async ({ page }) => {
  const tickets = page.getByRole('table', { name: 'My tickets' });
  const row = (key: string) => tickets.getByRole('row').filter({ hasText: key });
  await expect(row('SHOP-101').getByRole('button')).toHaveText('Design test cases');
  // a bug without a requirement whose case nobody has reviewed yet
  await expect(row('SHOP-102')).toContainText('none');
  await expect(row('SHOP-102').getByRole('button')).toHaveText('Review test cases');
  await expect(row('SHOP-103').getByRole('button')).toHaveText('Verify results');
  await expect(row('SHOP-105').getByRole('button')).toHaveText('Publish to Octane');
  await expect(row('SHOP-106')).toContainText('none linked in SHOP-120');

  await page.getByRole('combobox', { name: 'Fix version' }).selectOption('2.5');
  await expect(row('SHOP-101')).toHaveCount(0);
  await expect(row('SHOP-105')).toBeVisible();

  await page.goto('/tickets/SHOP-104');
  await expect(page.getByRole('list', { name: 'Cases to publish' })).toContainText('changed since publish');
});

test('leads to the connection that is missing, and back to work once it is there', async ({ page }) => {
  await page.goto('/connections');
  const jira = page.getByRole('region', { name: 'Jira' });
  await jira.getByRole('button', { name: 'Test connection' }).click();
  await expect(jira.getByRole('status')).toHaveText('signed in as Pat Practice');
  await jira.getByRole('button', { name: 'Remove token' }).click();
  await expect(jira.getByText('not configured')).toBeVisible();

  await page.goto('/tickets/SHOP-101');
  await expect(page.getByText('Jira is not connected yet')).toBeVisible();
  await page.getByRole('button', { name: 'Connect Jira' }).click();
  await jira.getByLabel('Personal access token').fill('wrong');
  await jira.getByRole('button', { name: 'Save' }).click();
  await jira.getByRole('button', { name: 'Test connection' }).click();
  await expect(jira.getByRole('status')).toContainText('check your Jira token');
  await jira.getByLabel('Personal access token').fill('practice-token');
  await jira.getByRole('button', { name: 'Save' }).click();
  await jira.getByRole('button', { name: 'Test connection' }).click();
  await expect(jira.getByRole('status')).toHaveText('signed in as Pat Practice');
  await page.goto('/tickets/SHOP-101');
  await expect(page.getByRole('list', { name: 'Lifecycle' })).toBeVisible();
});
