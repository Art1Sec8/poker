import { test, expect } from './fixtures';

test('a second player joins by room code and chat relays', async ({ page, browser }) => {
  // The socket connects lazily on Create/Join, so the lobby shows
  // "Connecting..." until then. Don't wait on it.
  await page.goto('/multiplayer');
  await page.getByPlaceholder('Enter your name...').fill('Alice');
  await page.getByRole('button', { name: 'Create Room' }).click();
  await expect(page.getByRole('heading', { name: 'Room', exact: true })).toBeVisible({ timeout: 20_000 });

  const code = (await page.getByTestId('room-code').textContent())?.trim() ?? '';
  expect(code).toMatch(/^[A-Z0-9]{4,6}$/);

  const guestCtx = await browser.newContext();
  const guest = await guestCtx.newPage();
  try {
    await guest.goto('/multiplayer');
    await guest.getByPlaceholder('Enter your name...').fill('Bob');
    await guest.getByPlaceholder('Room code...').fill(code);
    await guest.getByRole('button', { name: 'Join', exact: true }).click();

    for (const p of [page, guest]) {
      await expect(p.getByText('Alice', { exact: true })).toBeVisible();
      await expect(p.getByText('Bob', { exact: true })).toBeVisible();
    }

    await guest.getByPlaceholder('Type a message...').fill('nh gl');
    await guest.getByPlaceholder('Type a message...').press('Enter');
    await expect(page.getByText('nh gl')).toBeVisible();

    await guest.getByRole('button', { name: 'Ready Up' }).click();
    await expect(page.getByRole('button', { name: 'Start Game' })).toBeEnabled();
  } finally {
    await guestCtx.close();
  }
});

test('a reloaded phone gets its seat back, and the table shows standings', async ({ page }) => {
  await page.goto('/multiplayer');
  await page.getByPlaceholder('Enter your name...').fill('Alice');
  await page.getByRole('button', { name: '1', exact: true }).click(); // one AI opponent
  await page.getByRole('button', { name: 'fish', exact: true }).click();
  await page.getByRole('button', { name: 'Create Room' }).click();
  await page.getByRole('button', { name: 'Start Game' }).click();
  await expect(page.getByTestId('pot')).toBeVisible({ timeout: 20_000 });

  await page.reload();
  await expect(page.getByTestId('pot')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('hero-hand').or(page.getByText('Hand Complete')).first()).toBeVisible();

  await page.getByRole('button', { name: 'Standings' }).click();
  const board = page.getByTestId('standings');
  await expect(board.getByText('Alice')).toBeVisible();
  await expect(board.getByText('Ace')).toBeVisible();
});

test('family hands are saved to hand history on this phone', async ({ page }) => {
  await page.goto('/multiplayer');
  await page.getByPlaceholder('Enter your name...').fill('Alice');
  await page.getByRole('button', { name: '1', exact: true }).click();
  await page.getByRole('button', { name: 'fish', exact: true }).click();
  await page.getByRole('button', { name: 'Create Room' }).click();
  await page.getByRole('button', { name: 'Start Game' }).click();
  await expect(page.getByTestId('pot')).toBeVisible({ timeout: 20_000 });

  // Folding ends a heads-up hand at once.
  const fold = page.getByRole('button', { name: /^Fold/ });
  await expect(fold).toBeEnabled({ timeout: 20_000 });
  await fold.click();

  await expect.poll(async () => page.evaluate(() => {
    const hands = JSON.parse(localStorage.getItem('poker-hand-history') || '[]');
    return hands.filter((h: { table?: string }) => h.table).length;
  }), { timeout: 15_000 }).toBeGreaterThan(0);

  await page.goto('/history');
  await expect(page.getByText('Family').first()).toBeVisible();
});

test('an invite link puts joining first and says what to do', async ({ page }) => {
  await page.goto('/multiplayer?room=ABCD');
  const join = page.getByTestId('join-card');
  await expect(join.getByPlaceholder('Room code...')).toHaveValue('ABCD');
  await expect(page.getByTestId('join-hint')).toContainText('Type your name above');
  await page.getByPlaceholder('Enter your name...').fill('Sam');
  await expect(page.getByTestId('join-hint')).toContainText('Ready to join table ABCD');
  await expect(join.getByRole('button', { name: 'Join', exact: true })).toBeEnabled();
});
