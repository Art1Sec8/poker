import { test, expect } from '@playwright/test';

// The coach feed is a local-dev tool. A production build must not accept
// unauthenticated writes to disk or expose the feed.
test('coach feed is closed in production', async ({ request }) => {
  const post = await request.post('/api/coach-feed', { data: { kind: 'probe' } });
  expect(post.status()).toBe(404);
  const get = await request.get('/api/coach-feed');
  expect(get.status()).toBe(404);
});

test('usage stats accept clean events, drop junk and summarise', async ({ request }) => {
  test.skip(!!process.env.PLAYWRIGHT_BASE_URL, 'needs the local test server, which has usage stats on');
  const name = `probe-${Date.now()}-${Math.random()}`;
  const post = await request.post('/api/usage', {
    data: { events: [
      { kind: 'event', path: '/train', name, value: 0, device: 'e2e' },
      { kind: 'bogus', path: '/train', name: 'dropped' },
      { kind: 'view', path: 'https://elsewhere', name: 'dropped' },
    ] },
  });
  expect(post.ok()).toBe(true);

  const summary = await (await request.get('/api/usage')).json();
  expect(summary.enabled).toBe(true);
  expect(summary.features.find((f: { name: string }) => f.name === name)?.count).toBe(1);
  expect(summary.features.some((f: { name: string }) => f.name === 'dropped')).toBe(false);

  const tooBig = await request.post('/api/usage', { data: { events: [{ kind: 'event', path: '/', name: 'x'.repeat(20_000) }] } });
  expect(tooBig.status()).toBe(413);
});
