'use client';

import { HandResult, summarize } from '@/lib/results';

function signed(n: number, digits = 0): string {
  const abs = Math.abs(n).toFixed(digits);
  return n > 0 ? `+${abs}` : n < 0 ? `−${abs}` : abs;
}

/** Winnings over time against the AI, in big blinds so different stakes compare fairly. */
export function ResultsCard({ results }: { results: HandResult[] }) {
  if (results.length === 0) return null;
  const s = summarize(results);

  // Thin the curve to at most 240 points so long histories stay light to draw.
  const step = Math.max(1, Math.ceil(s.curve.length / 240));
  const points = s.curve.filter((_, i) => i % step === 0 || i === s.curve.length - 1);
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const W = 320;
  const H = 84;
  const x = (i: number) => (points.length === 1 ? 0 : (i / (points.length - 1)) * W);
  const y = (v: number) => H - 6 - ((v - min) / span) * (H - 12);
  const line = points.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const up = s.netBb >= 0;
  const stroke = up ? 'var(--win)' : 'var(--crimson)';

  return (
    <div className="glass rounded-[14px] p-3.5" data-testid="results-card">
      <div className="flex items-baseline justify-between">
        <p className="text-[10px] font-semibold uppercase tracking-widest text-accent/70">Your results</p>
        <p className="text-[10px] text-white/40">{s.hands} hand{s.hands === 1 ? '' : 's'} against the AI</p>
      </div>

      <div className="mt-2 grid grid-cols-3 gap-2">
        <Figure label="Total" value={`${signed(s.netBb, 0)} bb`} tone={s.netBb} />
        <Figure label="Per 100 hands" value={`${signed(s.bbPer100, 1)} bb`} tone={s.bbPer100} />
        <Figure
          label="Last 100"
          value={s.recentBbPer100 === null ? '–' : `${signed(s.recentBbPer100, 1)} bb`}
          tone={s.recentBbPer100 ?? 0}
        />
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 w-full" role="img" aria-label="Running total in big blinds">
        <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="rgba(255,255,255,0.14)" strokeDasharray="3 4" />
        <path d={`${line} L${W},${y(0)} L0,${y(0)} Z`} fill={stroke} opacity="0.08" />
        <path d={line} fill="none" stroke={stroke} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
      <p className="mt-1 text-[10px] leading-relaxed text-white/35">
        Big blinds won since you started. Short runs are mostly luck; the trend over a few hundred hands is skill.
      </p>
    </div>
  );
}

function Figure({ label, value, tone }: { label: string; value: string; tone: number }) {
  return (
    <div>
      <p className={`font-mono text-base font-semibold leading-none ${tone > 0 ? 'text-win' : tone < 0 ? 'text-[#ff9aab]' : 'text-white'}`}>{value}</p>
      <p className="mt-1 text-[8px] font-semibold uppercase tracking-widest text-white/40">{label}</p>
    </div>
  );
}
