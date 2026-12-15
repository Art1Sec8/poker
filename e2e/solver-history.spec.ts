import { test, expect } from './fixtures';

// One Regular opponent and a seed where the hand checks down, so the river is
// a heads-up decision the solver can review.
const SEED = 3;

test('a heads-up river and turn from hand history can be solved', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(`/play?seed=${SEED}`);
  await page.getByRole('button', { name: "Hold'em" }).click();
  await page.getByRole('button', { name: '1', exact: true }).click();
  await page.getByRole('button', { name: 'regular', exact: true }).click();
  await page.getByRole('button', { name: 'Start Game' }).click();
  for (const street of ['preflop', 'flop', 'turn', 'river']) {
    await expect(page.getByTestId('street')).toHaveText(street);
    const check = page.getByRole('button', { name: /^Check/ });
    await expect(check).toBeEnabled();
    await check.click();
  }
  await expect(page.getByText('Hand Complete')).toBeVisible();

  await page.goto('/history');
  await page.getByRole("button", { name: /#1/ }).click();
  const panel = page.getByTestId('river-solve');
  await panel.getByRole('button', { name: 'Solve the river' }).click();
  await expect(panel).toContainText('Solver · River', { timeout: 30_000 });
  await expect(panel).toContainText('You');
  await expect(panel).toContainText(/EV/);

  // The turn was heads-up too, and is solved with every river still to come.
  const turn = page.getByTestId('turn-solve');
  await turn.getByRole('button', { name: 'Solve the turn' }).click();
  await expect(turn).toContainText('Solver · Turn', { timeout: 60_000 });
  await expect(turn).toContainText('You');
});
