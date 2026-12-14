/** One line of the usage log. Nothing here identifies a person: no names, cards or chat. */
export interface UsageEvent {
  /** When the server received it (ms since epoch). */
  ts: number;
  /** 'view' a page was opened, 'event' a feature was used, 'error' the page threw. */
  kind: 'view' | 'event' | 'error';
  /** Page path. */
  path: string;
  /** Feature name or error message. */
  name: string;
  /** Page load time in ms for views; otherwise unused. */
  value: number;
  /** Random id kept by the browser, to count devices. */
  device: string;
}

const KINDS = new Set(['view', 'event', 'error']);
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

/** Keep only well-formed fields from whatever a browser sent. Returns null for junk. */
export function cleanEvent(raw: unknown, ts: number): UsageEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.kind !== 'string' || !KINDS.has(r.kind)) return null;
  const path = text(r.path, 60);
  if (!path.startsWith('/')) return null;
  const value = typeof r.value === 'number' && Number.isFinite(r.value) ? Math.max(0, Math.min(600_000, Math.round(r.value))) : 0;
  return { ts, kind: r.kind as UsageEvent['kind'], path, name: text(r.name, 160), value, device: text(r.device, 40) };
}

export interface UsageSummary {
  days: { day: string; views: number; events: number; devices: number }[];
  pages: { path: string; views: number; medianLoadMs: number | null }[];
  features: { name: string; count: number }[];
  errors: { name: string; path: string; count: number; last: number }[];
  totalEvents: number;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

const dayOf = (ts: number) => new Date(ts).toISOString().slice(0, 10);

export function summarizeUsage(events: UsageEvent[], now: number, windowDays = 14): UsageSummary {
  const since = now - windowDays * 86_400_000;
  const recent = events.filter(e => e.ts >= since);

  const byDay = new Map<string, { views: number; events: number; devices: Set<string> }>();
  for (let i = windowDays - 1; i >= 0; i--) byDay.set(dayOf(now - i * 86_400_000), { views: 0, events: 0, devices: new Set() });
  const pages = new Map<string, { views: number; loads: number[] }>();
  const features = new Map<string, number>();
  const errors = new Map<string, { name: string; path: string; count: number; last: number }>();

  for (const e of recent) {
    const day = byDay.get(dayOf(e.ts));
    if (day) {
      if (e.kind === 'view') day.views++;
      if (e.kind === 'event') day.events++;
      if (e.device) day.devices.add(e.device);
    }
    if (e.kind === 'view') {
      const page = pages.get(e.path) ?? { views: 0, loads: [] };
      page.views++;
      if (e.value > 0) page.loads.push(e.value);
      pages.set(e.path, page);
    } else if (e.kind === 'event') {
      features.set(e.name, (features.get(e.name) ?? 0) + 1);
    } else {
      const key = `${e.path}|${e.name}`;
      const err = errors.get(key) ?? { name: e.name, path: e.path, count: 0, last: 0 };
      err.count++;
      err.last = Math.max(err.last, e.ts);
      errors.set(key, err);
    }
  }

  return {
    days: [...byDay].map(([day, d]) => ({ day, views: d.views, events: d.events, devices: d.devices.size })),
    pages: [...pages].map(([path, p]) => ({ path, views: p.views, medianLoadMs: median(p.loads) })).sort((a, b) => b.views - a.views),
    features: [...features].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    errors: [...errors.values()].sort((a, b) => b.last - a.last).slice(0, 20),
    totalEvents: recent.length,
  };
}
