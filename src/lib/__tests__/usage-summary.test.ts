import { describe, it, expect } from 'vitest';
import { cleanEvent, summarizeUsage, UsageEvent } from '../usage-summary';

const NOW = Date.UTC(2026, 0, 15, 12);
const ev = (over: Partial<UsageEvent>): UsageEvent => ({ ts: NOW, kind: 'view', path: '/play', name: '', value: 0, device: 'd1', ...over });

describe('usage log', () => {
  it('rejects junk and trims what it keeps', () => {
    expect(cleanEvent(null, NOW)).toBeNull();
    expect(cleanEvent({ kind: 'nope', path: '/' }, NOW)).toBeNull();
    expect(cleanEvent({ kind: 'view', path: 'http://evil' }, NOW)).toBeNull();
    const kept = cleanEvent({ kind: 'error', path: '/play', name: 'x'.repeat(500), value: 1e12, device: 7, extra: 'dropped' }, NOW)!;
    expect(kept.name).toHaveLength(160);
    expect(kept.value).toBe(600_000);
    expect(kept.device).toBe('');
    expect(Object.keys(kept).sort()).toEqual(['device', 'kind', 'name', 'path', 'ts', 'value']);
  });

  it('summarises views, load times, features, errors and devices per day', () => {
    const s = summarizeUsage([
      ev({ value: 300 }), ev({ value: 900 }), ev({ value: 500, device: 'd2' }),
      ev({ path: '/train', value: 200 }),
      ev({ kind: 'event', name: 'drill:nuts:right' }), ev({ kind: 'event', name: 'drill:nuts:right' }), ev({ kind: 'event', name: 'solo-hand' }),
      ev({ kind: 'error', name: 'boom' }), ev({ kind: 'error', name: 'boom', ts: NOW - 1000 }),
      ev({ ts: NOW - 30 * 86_400_000 }), // outside the window
    ], NOW);

    expect(s.totalEvents).toBe(9);
    expect(s.pages[0]).toEqual({ path: '/play', views: 3, medianLoadMs: 500 });
    expect(s.features[0]).toEqual({ name: 'drill:nuts:right', count: 2 });
    expect(s.errors).toEqual([{ name: 'boom', path: '/play', count: 2, last: NOW }]);
    expect(s.days).toHaveLength(14);
    expect(s.days[13]).toEqual({ day: '2026-01-15', views: 4, events: 3, devices: 2 });
  });
});
