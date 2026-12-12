import { LeakTotals, Verdict, addVerdict, emptyLeakTotals } from '@/engine/coach';

const KEY = 'poker-leaks';

/** Running totals of the coach's verdicts on hands played against the AI. */
export function loadLeaks(): LeakTotals {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved?.leaks) {
      const empty = emptyLeakTotals();
      return { ...empty, ...saved, leaks: { ...empty.leaks, ...saved.leaks } };
    }
  } catch { /* fall through to a fresh start */ }
  return emptyLeakTotals();
}

export function recordVerdict(v: Verdict): void {
  try { localStorage.setItem(KEY, JSON.stringify(addVerdict(loadLeaks(), v))); } catch { /* ignore */ }
}

export function clearLeaks(): void {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
