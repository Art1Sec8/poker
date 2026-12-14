const KEY = 'poker-results';
const MAX = 5000;

/** The outcome of one hand against the AI: chips won or lost, and the big blind it was played at. */
export interface HandResult { t: number; net: number; bb: number; variant: string }

export function loadResults(): HandResult[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(saved) ? saved.filter(r => typeof r?.net === 'number' && r.bb > 0) : [];
  } catch {
    return [];
  }
}

export function recordResult(result: HandResult): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...loadResults(), result].slice(-MAX)));
  } catch { /* ignore storage errors */ }
}

export function clearResults(): void {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}

export interface ResultSummary {
  hands: number;
  /** Total won, in big blinds. */
  netBb: number;
  /** Win rate in big blinds per 100 hands. */
  bbPer100: number;
  /** The same over the most recent 100 hands, or null with fewer than 20 of them. */
  recentBbPer100: number | null;
  /** Running total in big blinds after each hand, starting from 0. */
  curve: number[];
}

export function summarize(results: HandResult[]): ResultSummary {
  const curve = [0];
  for (const r of results) curve.push(curve[curve.length - 1] + r.net / r.bb);
  const netBb = curve[curve.length - 1];
  const recent = results.slice(-100);
  const recentNet = recent.reduce((n, r) => n + r.net / r.bb, 0);
  return {
    hands: results.length,
    netBb,
    bbPer100: results.length ? (netBb / results.length) * 100 : 0,
    recentBbPer100: recent.length >= 20 ? (recentNet / recent.length) * 100 : null,
    curve,
  };
}
