import { test, expect } from './fixtures';

test('a solved river spot can be answered and shows the solver strategy', async ({ page }) => {
  await page.goto('/solver');
  const options = page.getByTestId('solver-option');
  await expect(options.first()).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByTestId('solver-prompt')).toContainText(/first to act|opponent (checks|bets)/);

  await options.first().click();
  const feedback = page.getByTestId('solver-feedback');
  await expect(feedback).toContainText(/Solver play|Fine|Inaccuracy|Mistake/);
  await expect(feedback).toContainText('of a perfect solution');
  // Every option now shows how often the solver takes it and what it earns.
  await expect(options.first()).toContainText(/\d+%/);
  await expect(options.first()).toContainText('EV');

  await feedback.getByRole('button', { name: 'Next spot' }).click();
  await expect(feedback).toBeHidden();
  await expect(options.first()).toBeEnabled({ timeout: 30_000 });

  await page.reload();
  await expect(page.getByTestId('solver-progress')).toContainText('1');
});

test('turn spots show four board cards and are solved through the river', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/solver');
  await page.getByRole('tab', { name: 'turn' }).click();
  await page.getByRole('tab', { name: "Hold'em" }).click();
  const card = page.getByTestId('solver-card');
  await expect(card).toContainText('Turn ·', { timeout: 90_000 });
  const options = page.getByTestId('solver-option');
  await options.first().click();
  await expect(page.getByTestId('solver-feedback')).toContainText('then every river card');
});

test('the home page links to the solver trainer', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /Solver Trainer/ }).click();
  await expect(page.getByRole('heading', { name: 'Solver Trainer' })).toBeVisible();
});
