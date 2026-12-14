'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Grade, LEAK_INFO, LeakKind, LeakTotals, Verdict, biggestLeak } from '@/engine/coach';

const GRADE_STYLE: Record<Grade, { dot: string; text: string }> = {
  good: { dot: 'bg-win', text: 'text-win' },
  ok: { dot: 'bg-[#e9c98a]', text: 'text-[#e9c98a]' },
  mistake: { dot: 'bg-crimson', text: 'text-crimson' },
};

/** One line that sums a hand's review up, e.g. "3 decisions · 1 mistake · about $34 given up". */
export function reviewSummary(review: Verdict[]): string {
  const mistakes = review.filter(v => v.grade === 'mistake');
  const cost = mistakes.reduce((n, v) => n + v.cost, 0);
  const parts = [`${review.length} decision${review.length === 1 ? '' : 's'}`];
  parts.push(mistakes.length === 0 ? 'no mistakes' : `${mistakes.length} mistake${mistakes.length === 1 ? '' : 's'}`);
  if (cost > 0) parts.push(`about $${cost} given up`);
  return parts.join(' · ');
}

/** The coach's verdict on each decision the player made in a hand. */
export function ReviewList({ review, startOpen = false }: { review: Verdict[]; startOpen?: boolean }) {
  const [open, setOpen] = useState<number | null>(() => {
    if (startOpen) return 0;
    const firstMistake = review.findIndex(v => v.grade === 'mistake');
    return firstMistake === -1 ? null : firstMistake;
  });

  return (
    <ul className="space-y-1" data-testid="hand-review">
      {review.map((v, i) => {
        const style = GRADE_STYLE[v.grade];
        const expanded = open === i;
        return (
          <li key={i}>
            <button
              onClick={() => setOpen(expanded ? null : i)}
              aria-expanded={expanded}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-white/[0.04]"
            >
              <span className={`h-2 w-2 shrink-0 rounded-full ${style.dot}`} />
              <span className="w-12 shrink-0 text-[9px] font-semibold uppercase tracking-wider text-white/40">{v.street}</span>
              <span className="shrink-0 text-xs font-semibold text-white/85">{v.action}</span>
              <span className={`ml-auto truncate text-xs font-semibold ${style.text}`}>{v.title}</span>
            </button>
            {expanded && (
              <p className="px-2 pb-1.5 pl-6 text-[11px] leading-relaxed text-white/55">
                {v.detail}
                {v.cost > 0 && <span className="text-crimson"> Cost: about ${v.cost}.</span>}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const DRILL_NAMES = { price: 'Price', equity: 'Equity', nuts: 'Nuts', preflop: 'Preflop' };

/** What the coach has seen across the player's real hands, with the drill that fixes the biggest leak. */
export function LeakReport({ totals, mistakes = 0 }: { totals: LeakTotals; mistakes?: number }) {
  if (totals.decisions === 0) {
    return (
      <div className="glass rounded-[14px] p-3.5">
        <p className="text-[10px] font-semibold uppercase tracking-widest text-accent/70">Your leaks</p>
        <p className="mt-1.5 text-xs leading-relaxed text-white/50">
          Play some hands against the AI. The coach grades every decision and your leaks show up here.
        </p>
      </div>
    );
  }

  const worst = biggestLeak(totals);
  const kinds = (Object.keys(totals.leaks) as LeakKind[])
    .filter(k => totals.leaks[k].count > 0)
    .sort((a, b) => totals.leaks[b].cost - totals.leaks[a].cost || totals.leaks[b].count - totals.leaks[a].count);
  const clean = Math.round(((totals.decisions - totals.mistakes) / totals.decisions) * 100);

  return (
    <div className="glass rounded-[14px] p-3.5" data-testid="leak-report">
      <div className="flex items-baseline justify-between">
        <p className="text-[10px] font-semibold uppercase tracking-widest text-accent/70">Your leaks</p>
        <p className="text-[10px] text-white/40">
          {totals.decisions} decisions · {clean}% without a mistake
        </p>
      </div>

      {kinds.length === 0 ? (
        <p className="mt-1.5 text-xs text-white/50">No leaks so far. Keep playing.</p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {kinds.map(kind => {
            const leak = totals.leaks[kind];
            return (
              <li key={kind} className="flex items-baseline justify-between gap-3 text-xs">
                <span className={kind === worst ? 'font-semibold text-white' : 'text-white/70'}>{LEAK_INFO[kind].name}</span>
                <span className="shrink-0 font-mono text-white/45">
                  {leak.count}×{leak.cost > 0 ? ` · $${Math.round(leak.cost)}` : ''}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {mistakes > 0 && (
        <Link href="/train?mode=review" className="mt-3 flex items-center justify-between rounded-[10px] border border-crimson/40 bg-crimson/[0.07] px-2.5 py-2 text-[11px] font-semibold text-white/85">
          <span>Fix my mistakes</span>
          <span className="font-mono text-white/50">{mistakes} spot{mistakes === 1 ? '' : 's'} to replay →</span>
        </Link>
      )}

      {worst && (
        <div className="mt-3 rounded-[10px] border border-accent/25 bg-accent/[0.06] p-2.5">
          <p className="text-[11px] leading-relaxed text-white/70">{LEAK_INFO[worst].fix}</p>
          <Link href="/train" className="mt-1 inline-block text-[11px] font-semibold text-accent">
            Practise the {DRILL_NAMES[LEAK_INFO[worst].drill]} drill →
          </Link>
        </div>
      )}
    </div>
  );
}
