'use client';

import { useEffect, useState } from 'react';
import type { UsageSummary } from '@/lib/usage-summary';

type Loaded = ({ enabled: true } & UsageSummary) | { enabled: false };

const FEATURE_NAMES: Record<string, string> = {
  'solo-hand': 'Hands against the AI',
  'family-hand': 'Family table hands',
  'room-created': 'Family tables opened',
  rebuy: 'Rebuys',
  'coach-mistake': 'Mistakes the coach flagged',
  'drill:review:right': 'Own mistakes fixed',
  'drill:review:wrong': 'Own mistakes missed again',
};

function featureName(name: string): string {
  if (FEATURE_NAMES[name]) return FEATURE_NAMES[name];
  const drill = name.match(/^drill:(\w+):(right|wrong)$/);
  if (drill) return `${drill[1][0].toUpperCase()}${drill[1].slice(1)} drill, ${drill[2]}`;
  return name;
}

export default function StatsPage() {
  const [data, setData] = useState<Loaded | null>(null);

  useEffect(() => {
    fetch('/api/usage')
      .then(res => (res.ok ? res.json() : { enabled: false }))
      .then(setData, () => setData({ enabled: false }));
  }, []);

  return (
    <main className="min-h-screen pb-28 pt-6">
      <div className="max-w-lg mx-auto px-4">
        <p className="text-[10px] font-medium uppercase tracking-[0.32em] text-accent">Private to this server</p>
        <h1 className="mt-1 text-2xl font-semibold text-white">Usage</h1>

        {data === null ? (
          <p className="mt-6 text-sm text-white/40">Loading…</p>
        ) : !data.enabled ? (
          <div className="glass mt-4 rounded-[14px] p-4" data-testid="usage-off">
            <p className="text-sm font-semibold text-white">Usage stats are switched off</p>
            <p className="mt-1.5 text-xs leading-relaxed text-white/55">
              Start the server with <span className="font-mono text-accent">USAGE_STATS=1</span> to record page views, load
              times, feature use and errors. Everything stays in a file on the server; nothing is sent anywhere else, and no
              names, cards or chat are recorded.
            </p>
          </div>
        ) : (
          <Summary s={data} />
        )}
      </div>
    </main>
  );
}

function Summary({ s }: { s: UsageSummary }) {
  const peak = Math.max(1, ...s.days.map(d => d.views + d.events));
  return (
    <div className="mt-4 space-y-3" data-testid="usage-summary">
      <section className="glass rounded-[14px] p-3.5">
        <Heading right={`${s.totalEvents} events`}>Last 14 days</Heading>
        <div className="mt-3 flex h-24 items-end gap-1" role="img" aria-label="Activity per day">
          {s.days.map(d => (
            <div key={d.day} className="flex h-full flex-1 flex-col justify-end" title={`${d.day}: ${d.views} views, ${d.events} actions, ${d.devices} devices`}>
              <div className="rounded-t-[3px] bg-accent/80" style={{ height: `${((d.views + d.events) / peak) * 100}%`, minHeight: d.views + d.events > 0 ? 3 : 0 }} />
            </div>
          ))}
        </div>
        <div className="mt-1 flex justify-between text-[9px] font-mono text-white/35">
          <span>{s.days[0]?.day.slice(5)}</span>
          <span>{s.days[s.days.length - 1]?.day.slice(5)}</span>
        </div>
        <p className="mt-2 text-[11px] text-white/45">
          Devices today: <span className="font-mono text-white/80">{s.days[s.days.length - 1]?.devices ?? 0}</span>
        </p>
      </section>

      <section className="glass rounded-[14px] p-3.5">
        <Heading right="views · load time">Pages</Heading>
        <Rows
          empty="No page views yet."
          rows={s.pages.map(p => ({
            key: p.path,
            label: p.path,
            value: `${p.views} · ${p.medianLoadMs === null ? '–' : (p.medianLoadMs / 1000).toFixed(1) + 's'}`,
            warn: (p.medianLoadMs ?? 0) > 3000,
          }))}
        />
      </section>

      <section className="glass rounded-[14px] p-3.5">
        <Heading right="times">What gets used</Heading>
        <Rows empty="Nothing yet." rows={s.features.map(f => ({ key: f.name, label: featureName(f.name), value: `${f.count}` }))} />
      </section>

      <section className="glass rounded-[14px] p-3.5">
        <Heading right="times">Errors</Heading>
        <Rows
          empty="No errors recorded."
          rows={s.errors.map(e => ({ key: e.path + e.name, label: `${e.path}  ${e.name}`, value: `${e.count}`, warn: true }))}
        />
      </section>
    </div>
  );
}

function Heading({ children, right }: { children: React.ReactNode; right?: string }) {
  return (
    <div className="flex items-baseline justify-between">
      <p className="text-[10px] font-semibold uppercase tracking-widest text-accent/70">{children}</p>
      {right && <p className="text-[10px] text-white/40">{right}</p>}
    </div>
  );
}

function Rows({ rows, empty }: { rows: { key: string; label: string; value: string; warn?: boolean }[]; empty: string }) {
  if (rows.length === 0) return <p className="mt-2 text-xs text-white/45">{empty}</p>;
  return (
    <ul className="mt-2 space-y-1.5">
      {rows.map(r => (
        <li key={r.key} className="flex items-baseline justify-between gap-3 text-xs">
          <span className={`min-w-0 truncate ${r.warn ? 'text-[#ff9aab]' : 'text-white/75'}`}>{r.label}</span>
          <span className="shrink-0 font-mono text-white/50">{r.value}</span>
        </li>
      ))}
    </ul>
  );
}
