import { expect, test } from './studio';

test('asks for the fields a project made mandatory', async ({ page }) => {
  await page.goto('/library');
  await page.getByRole('button', { name: 'New case' }).click();
  const form = page.getByRole('form', { name: 'Edit test case' });
  await form.getByLabel(/^Title/).fill('A customer can empty the cart');
  await form.getByLabel('Capability').selectOption({ label: 'Cart' });
  await form.getByLabel(/^Steps/).fill('Open the cart\nRemove every product');
  await form.getByLabel(/^Expected results/).fill('the cart is empty');
  await form.getByLabel(/^Test data/).fill('customer with two products');

  // a draft may leave the risk open, a reviewed case may not
  await expect(form.getByText('(required when reviewed or published)')).toBeVisible();
  await form.getByLabel('Status').selectOption('reviewed');
  await expect(form.getByText('(required)', { exact: true })).toBeVisible();
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByLabel(/^Risk/)).toBeFocused();
  await form.getByLabel(/^Risk/).selectOption('medium');
  await form.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByRole('status')).toContainText('saved');
  const detail = page.getByRole('article');
  await expect(detail).toContainText('customer with two products');
  await expect(detail.getByText('medium')).toHaveCount(2);
});

test('says how to get back to the cases when none matches', async ({ page }) => {
  await page.goto('/library');
  await page.getByRole('searchbox', { name: 'Filter cases' }).fill('nothing like this');
  await page.getByRole('button', { name: 'Clear the filter' }).click();
  await expect(page.getByRole('button', { name: /SAUCE-TC-0001/ })).toBeVisible();
});
