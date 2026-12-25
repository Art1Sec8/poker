import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';

// /play?seed=N makes the deck and AI deterministic, so each seed replays the
// same hand. Setup: two "regular" AI opponents, 5/10 blinds, $1000 buy-in.
// The hero is the big blind on hand one.

async function startSeeded(page: Page, seed: number) {
  await page.goto(`/play?seed=${seed}`);
  // The app opens on Omaha; these seeds are Hold'em hands.
  await page.getByRole('button', { name: "Hold'em" }).click();
  // ...and were recorded against the Regular AI; the table defaults to Shark.
  await page.getByRole('button', { name: 'regular', exact: true }).click();
  await page.getByRole('button', { name: 'Start Game' }).click();
  await expect(page.getByText('Hand #1')).toBeVisible();
}

async function act(page: Page, name: RegExp) {
  const button = page.getByRole('button', { name });
  await expect(button).toBeEnabled();
  await button.click();
}

async function checkDown(page: Page) {
  for (const street of ['preflop', 'flop', 'turn', 'river']) {
    await expect(page.getByTestId('street')).toHaveText(street);
    await act(page, /^Check/);
  }
  await expect(page.getByText('Hand Complete')).toBeVisible();
}

test('checking down wins at showdown and the next hand deals', async ({ page }) => {
  await startSeeded(page, 4);
  await checkDown(page);
  await expect(page.getByText('You win with Pair of Aces')).toBeVisible();
  await expect(page.getByText('You won $10')).toBeVisible();

  await page.getByRole('button', { name: 'Deal Next Hand' }).click();
  await expect(page.getByText('Hand #2')).toBeVisible();
  await expect(page.getByTestId('street')).toHaveText('preflop');
});

test('losing at showdown names the winner and their hand', async ({ page }) => {
  await startSeeded(page, 1);
  await checkDown(page);
  await expect(page.getByText('Blaze wins with Two Pair, Queens and Nines')).toBeVisible();
  await expect(page.getByText('You lost $10')).toBeVisible();
});

test('leaving the table sums up the session', async ({ page }) => {
  await startSeeded(page, 1);
  await checkDown(page);
  await page.getByRole('button', { name: 'Exit' }).click();
  const summary = page.getByTestId('session-summary');
  await expect(summary).toContainText('\u22121.0');
  await expect(summary).toContainText('big blinds');
  await expect(summary.getByText('Hands').locator('..')).toContainText('1');
  await summary.getByRole('button', { name: 'New game' }).click();
  await expect(page.getByRole('button', { name: 'Start Game' })).toBeVisible();
});

test('the avatar picked at setup is the one shown at the table', async ({ page }) => {
  await page.goto('/play?seed=1');
  await page.getByRole('radio', { name: 'Crown' }).click();
  await page.getByRole('button', { name: 'Start Game' }).click();
  await expect(page.locator('[aria-label$="(Crown)"]')).toHaveCount(1);
  // AI seats get avatars of their own, never the player's.
  await expect(page.locator('[aria-label*="Blaze ("]')).toBeVisible();
});

test('folding to a turn bet forfeits only the big blind', async ({ page }) => {
  await startSeeded(page, 9);
  await act(page, /^Check/);
  await expect(page.getByTestId('street')).toHaveText('flop');
  await act(page, /^Check/);
  await expect(page.getByTestId('street')).toHaveText('turn');
  await expect(page.getByRole('button', { name: /^Call \$20/ })).toBeEnabled();
  await expect(page.getByTestId('pot-odds')).toContainText('$20 to win');
  await expect(page.getByTestId('pot-odds')).toContainText(/need \d+% to break even/);
  await act(page, /^Fold/);
  await expect(page.getByText('Hand Complete')).toBeVisible();
  await expect(page.getByText('You lost $10')).toBeVisible();
});

test('the same seed replays the same hand', async ({ browser }) => {
  const results: string[] = [];
  for (let i = 0; i < 2; i++) {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await startSeeded(page, 12);
    await checkDown(page);
    results.push((await page.getByText(/ (win|wins|split) with /).textContent()) ?? '');
    await ctx.close();
  }
  expect(results[0]).toBe('You win with Two Pair, Aces and Jacks');
  expect(results[1]).toBe(results[0]);
});

test('coach shows advice from the coach API', async ({ page }) => {
  await page.route('**/api/coach', (route) =>
    route.fulfill({
      json: { recommendedAction: 'check', recommendedAmount: 0, reasoning: 'Mocked coach reasoning for e2e.', equity: 42 },
    }),
  );
  await startSeeded(page, 4);
  // Advice is requested when it is the hero's turn, so wait for that first.
  await expect(page.getByRole('button', { name: /^Check/ })).toBeEnabled();
  const advice = page.waitForRequest('**/api/coach');
  await page.getByTitle('Enable Coach').click();
  await advice;
  await expect(page.getByText('Mocked coach reasoning for e2e.').first()).toBeVisible();
});

test('the coach reviews every decision after the hand and saves it to history', async ({ page }) => {
  await startSeeded(page, 4);
  await checkDown(page);

  // Four checks, four verdicts. No API key or coach toggle is involved.
  const review = page.getByTestId('hand-review');
  await expect(review.getByRole('listitem')).toHaveCount(4);
  await expect(page.getByText(/4 decisions/)).toBeVisible();

  await page.goto('/history');
  await expect(page.getByTestId('leak-report')).toContainText('4 decisions');
  await page.getByRole('button', { name: /#1/ }).click();
  await expect(page.getByTestId('hand-review').getByRole('listitem')).toHaveCount(4);
});

test('the coach gives a live read without the coach API', async ({ page }) => {
  await page.route('**/api/coach', (route) => route.fulfill({ status: 500, json: { error: 'Coach unavailable' } }));
  await startSeeded(page, 4);
  await expect(page.getByRole('button', { name: /^Check/ })).toBeEnabled();
  await page.getByTitle('Enable Coach').click();
  await expect(page.getByTestId('coach-live')).toContainText(/% equity/);

  // The read must also arrive for the first decision of the next hand.
  await checkDown(page);
  await page.getByRole('button', { name: 'Deal Next Hand' }).click();
  await expect(page.getByText('Hand #2')).toBeVisible();
  await expect(page.getByRole('button', { name: /^(Check|Fold)/ }).first()).toBeEnabled();
  await expect(page.getByTestId('coach-live')).toContainText(/% equity/);
});

test('bet sizing shows the total, steps by a chip and stays within the pot limit', async ({ page }) => {
  await page.goto('/play?seed=3');
  // Start is pinned above the tab bar: no scrolling needed.
  await expect(page.getByRole('button', { name: 'Start Game' })).toBeInViewport();
  await page.getByRole('button', { name: 'Start Game' }).click();
  await page.getByRole('button', { name: /^Raise/ }).click();
  const amount = page.getByTestId('bet-amount');
  const first = Number((await amount.innerText()).replace('$', ''));
  await page.getByRole('button', { name: /^More/ }).click();
  expect(Number((await amount.innerText()).replace('$', ''))).toBeGreaterThan(first);
  await page.getByRole('button', { name: 'Pot', exact: true }).click();
  const pot = Number((await amount.innerText()).replace('$', ''));
  await expect(page.getByRole('button', { name: /^More/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: new RegExp(`^Raise to \\$${pot}`) })).toBeVisible();
});

test('the rules page explains the Omaha two-card rule', async ({ page }) => {
  await page.goto('/play');
  await page.getByRole('link', { name: 'How to play' }).click();
  await expect(page.getByRole('heading', { name: 'How to play' })).toBeVisible();
  await expect(page.getByText('not a flush')).toBeVisible();
  await expect(page.getByTestId('hand-rankings').getByRole('listitem')).toHaveCount(10);
});
