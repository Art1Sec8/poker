import { DecisionSpot, Verdict } from '@/engine/coach';
import { Drill } from '@/engine/drills';

const KEY = 'poker-mistakes';
const MAX = 40;

/** A decision the coach marked as a mistake, kept so it can be replayed as a drill. */
export interface SavedMistake {
  id: string;
  time: number;
  spot: DecisionSpot;
  suggested: Verdict['suggested'];
  action: string;
  title: string;
  detail: string;
}

export function loadMistakes(): SavedMistake[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(saved) ? saved.filter(m => m?.spot?.hero?.length) : [];
  } catch {
    return [];
  }
}

function store(list: SavedMistake[]): void {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX))); } catch { /* ignore */ }
}

export function saveMistake(spot: DecisionSpot, verdict: Verdict): void {
  if (verdict.grade !== 'mistake') return;
  const id = [spot.hero.join('.'), spot.board.join('.'), spot.pot, spot.toCall].join('|');
  const list = loadMistakes().filter(m => m.id !== id);
  list.push({
    id, time: Date.now(), spot,
    suggested: verdict.suggested, action: verdict.action, title: verdict.title, detail: verdict.detail,
  });
  store(list);
}

/** Answered correctly: the spot is learned, drop it. */
export function resolveMistake(id: string): SavedMistake[] {
  const list = loadMistakes().filter(m => m.id !== id);
  store(list);
  return list;
}

/** Answered wrongly: send it to the back of the queue to come round again. */
export function requeueMistake(id: string): SavedMistake[] {
  const list = loadMistakes();
  const found = list.find(m => m.id === id);
  if (!found) return list;
  const reordered = [...list.filter(m => m.id !== id), found];
  store(reordered);
  return reordered;
}

export function clearMistakes(): void {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}

const ADVICE_LABEL: Record<Verdict['suggested'], string> = { fold: 'Fold', check: 'Check', call: 'Call', bet: 'Bet', raise: 'Raise' };

/** Turn a saved mistake back into a question: same cards, same price, what's the play? */
export function mistakeDrill(m: SavedMistake): Drill {
  const { spot } = m;
  const facingBet = spot.toCall > 0;
  const rivals = `${spot.opponents} opponent${spot.opponents === 1 ? '' : 's'}`;
  const options = facingBet ? ['Fold', 'Call', 'Raise'] : ['Check', 'Bet'];
  const answer = facingBet
    ? (m.suggested === 'fold' ? 0 : m.suggested === 'call' || m.suggested === 'check' ? 1 : 2)
    : (m.suggested === 'bet' || m.suggested === 'raise' ? 1 : 0);
  return {
    kind: 'review',
    prompt: facingBet
      ? `From your own hands: ${spot.street}, ${rivals}, and it costs $${spot.toCall} to continue. What is the play?`
      : `From your own hands: ${spot.street}, ${rivals}, and nobody has bet. What is the play?`,
    hero: spot.hero,
    board: spot.board,
    pot: spot.pot,
    bet: facingBet ? spot.toCall : undefined,
    options,
    answer,
    headline: `Best play: ${options[answer] ?? ADVICE_LABEL[m.suggested]}`,
    explanation: `Last time you chose "${m.action}". ${m.detail}`,
  };
}
