import { NextRequest, NextResponse } from 'next/server';
import { appendFile, readFile, stat } from 'fs/promises';
import path from 'path';
import { UsageEvent, cleanEvent, summarizeUsage } from '@/lib/usage-summary';

// Node runtime so we can write to the local filesystem.
export const runtime = 'nodejs';

// Private usage stats: page views, load times, feature use and errors, kept in a
// file next to the app and never sent anywhere else. Off unless the server sets
// USAGE_STATS=1, so a public deploy does not accept anonymous writes to disk.
const enabled = process.env.USAGE_STATS === '1';
const FILE = process.env.USAGE_STATS_FILE || path.join(process.cwd(), 'usage.jsonl');
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_BODY_BYTES = 8 * 1024;
const off = () => NextResponse.json({ enabled: false }, { status: 404 });

export async function POST(request: NextRequest) {
  if (!enabled) return off();
  try {
    const body = await request.text();
    if (body.length > MAX_BODY_BYTES) return NextResponse.json({ ok: false }, { status: 413 });
    const size = await stat(FILE).then(s => s.size, () => 0);
    if (size > MAX_FILE_BYTES) return NextResponse.json({ ok: true, full: true });

    const parsed = JSON.parse(body);
    const now = Date.now();
    const events = (Array.isArray(parsed?.events) ? parsed.events : [])
      .slice(0, 20)
      .map((raw: unknown) => cleanEvent(raw, now))
      .filter((e: UsageEvent | null): e is UsageEvent => e !== null);
    if (events.length > 0) {
      await appendFile(FILE, events.map((e: UsageEvent) => JSON.stringify(e)).join('\n') + '\n', 'utf8');
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
}

export async function GET() {
  if (!enabled) return off();
  const raw = await readFile(FILE, 'utf8').catch(() => '');
  const events: UsageEvent[] = [];
  for (const line of raw.split('\n')) {
    if (!line) continue;
    try { events.push(JSON.parse(line)); } catch { /* skip a torn line */ }
  }
  return NextResponse.json({ enabled: true, ...summarizeUsage(events, Date.now()) });
}
