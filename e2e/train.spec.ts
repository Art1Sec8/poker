import { test, expect } from './fixtures';

test('a drill can be answered, explained and replaced with a new one', async ({ page }) => {
  await page.goto('/train');
  const options = page.getByTestId('drill-option');
  await expect(options.first()).toBeVisible({ timeout: 20_000 });

  await options.first().click();
  const feedback = page.getByTestId('drill-feedback');
  await expect(feedback).toBeVisible();
  await expect(feedback).toContainText(/Correct|Not quite/);
  await expect(page.getByText('Answered', { exact: true }).locator('..')).toContainText('1');

  await page.getByTestId('drill-next').click();
  await expect(feedback).toBeHidden();
  await expect(options.first()).toBeEnabled({ timeout: 20_000 });
});

test('each drill type deals a spot and progress survives a reload', async ({ page }) => {
  await page.goto('/train');
  for (const name of ['Nuts', 'Equity', 'Price', 'Preflop']) {
    await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
    await expect(page.getByTestId('drill-card')).toContainText(name, { timeout: 20_000 });
    await expect(page.getByTestId('drill-option').first()).toBeEnabled({ timeout: 20_000 });
    await page.getByTestId('drill-option').first().click();
    await expect(page.getByTestId('drill-feedback')).toBeVisible();
  }
  await page.reload();
  await expect(page.getByText('Answered', { exact: true }).locator('..')).toContainText('4');
});
