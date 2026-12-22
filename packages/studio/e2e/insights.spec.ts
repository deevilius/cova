import { expect, test } from './studio';

test('judges a failure and drafts the bug ticket', async ({ page }) => {
  await page.goto('/results');
  await page.getByRole('button', { name: /adds? products to the cart Product/ }).click();
  await expect(page.getByText('Probably: product.')).toBeVisible();
  await page.getByText('Draft of a Jira ticket').click();
  await expect(page.getByText(/h3\. Steps/)).toContainText('Test case SAUCE-TC-0003');
  await expect(page.getByRole('button', { name: /first name when it is missing Test/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /stores a new booking .* Environment/ })).toBeVisible();
});

test('gives an unstable test a rest', async ({ page }) => {
  await page.goto('/insights');
  const unstable = page.getByRole('region', { name: 'Unstable tests' });
  await unstable.getByRole('button', { name: 'Quarantine …' }).click();
  await unstable.getByLabel('Why is it unstable?').fill('The page loads slowly');
  await unstable.getByRole('button', { name: 'Take it out of the runs' }).click();
  await expect(unstable.getByText('in quarantine', { exact: true })).toBeVisible();
  // the entry is a file of the project: it is still there after a reload
  await page.reload();
  await expect(unstable).toContainText('The page loads slowly');
  await unstable.getByRole('button', { name: 'Run it again' }).click();
  await expect(unstable.getByRole('button', { name: 'Quarantine …' })).toBeVisible();
});
