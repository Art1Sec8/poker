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
  for (const name of ['Nuts', 'Outs', 'Equity', 'Price', 'Preflop']) {
    await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
    await expect(page.getByTestId('drill-card')).toContainText(name, { timeout: 20_000 });
    await expect(page.getByTestId('drill-option').first()).toBeEnabled({ timeout: 20_000 });
    await page.getByTestId('drill-option').first().click();
    await expect(page.getByTestId('drill-feedback')).toBeVisible();
  }
  await page.reload();
  await expect(page.getByText('Answered', { exact: true }).locator('..')).toContainText('5');
});

test('mistakes from real hands come back as drills and clear when fixed', async ({ page }) => {
  // A flush draw facing a pot-sized river bet that was called: the fix is to fold.
  const mistake = {
    id: 'seeded', time: 1, suggested: 'fold', action: 'Call $100',
    title: 'Called without the price', detail: 'You needed 33% and had about 10%.',
    spot: { variant: 'plo', street: 'river', hero: [48, 44, 1, 5], board: [51, 38, 26, 13, 2], pot: 200, toCall: 100, opponents: 1, aggressors: 1 },
  };
  await page.addInitScript(m => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('poker-mistakes', JSON.stringify([m]));
      sessionStorage.setItem('seeded', '1');
    }
  }, mistake);
  await page.goto('/train?mode=review');

  await expect(page.getByTestId('drill-prompt')).toContainText('From your own hands');
  await expect(page.getByTestId('review-mode')).toContainText('1 spot');
  await page.getByTestId('drill-option').filter({ hasText: 'Fold' }).click();
  await expect(page.getByTestId('drill-feedback')).toContainText('Correct');
  await expect(page.getByTestId('drill-feedback')).toContainText('Call $100');

  await page.getByTestId('drill-next').click();
  await expect(page.getByTestId('drill-card')).toContainText('All fixed');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('poker-mistakes') || '[]').length)).toBe(0);
});

test('history shows results over time', async ({ page }) => {
  await page.addInitScript(() => {
    const results = Array.from({ length: 30 }, (_, i) => ({ t: i, net: i % 3 === 0 ? 60 : -10, bb: 10, variant: 'plo' }));
    localStorage.setItem('poker-results', JSON.stringify(results));
  });
  await page.goto('/history');
  const card = page.getByTestId('results-card');
  await expect(card).toContainText('30 hands');
  await expect(card).toContainText('+40 bb');
});

test('home shows what to pick up: mistakes to fix and the win rate', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('poker-results', JSON.stringify(Array.from({ length: 50 }, (_, i) => ({ t: i, net: 20, bb: 10, variant: 'plo' }))));
    localStorage.setItem('poker-mistakes', JSON.stringify([{
      id: 'm', time: 1, suggested: 'fold', action: 'Call $100', title: 't', detail: 'd',
      spot: { variant: 'plo', street: 'river', hero: [48, 44, 1, 5], board: [51, 38, 26, 13, 2], pot: 200, toCall: 100, opponents: 1, aggressors: 1 },
    }]));
  });
  await page.goto('/');
  const strip = page.getByTestId('home-progress');
  await expect(strip).toContainText('Mistake to fix');
  await expect(strip).toContainText('+200.0');
  await strip.getByRole('link', { name: /Mistake to fix/ }).click();
  await expect(page.getByTestId('drill-prompt')).toContainText('From your own hands');
});
