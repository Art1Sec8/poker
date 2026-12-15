import type { GameState } from '@/engine/types';
import type { Verdict } from '@/engine/coach';

const KEY = 'poker-hand-history';
const KEEP = 50;

/**
 * What each player started the hand with and put in, worked out from the
 * finished hand. Lets a review rebuild the real stack sizes.
 */
export function stacksOf(state: GameState): Record<number, { startChips: number; invested: number }> {
  const won = new Map<number, number>();
  for (const w of state.showdownResult?.winners ?? []) won.set(w.id, (won.get(w.id) ?? 0) + w.amount);
  const out: Record<number, { startChips: number; invested: number }> = {};
  for (const p of state.players) {
    const invested = p.totalBetThisHand ?? 0;
    out[p.id] = { startChips: p.chips - (won.get(p.id) ?? 0) + invested, invested };
  }
  return out;
}

/**
 * Save a finished family-table hand to Hand History, or refresh its review if
 * it is already there. Opponents' cards are only present when they were shown.
 */
export function saveFamilyHand(state: GameState, heroId: number, table: string, review: Verdict[]): void {
  try {
    const hands = JSON.parse(localStorage.getItem(KEY) || '[]');
    const last = hands[hands.length - 1];
    if (last && last.table === table && last.handNumber === state.handNumber) {
      last.review = review;
    } else {
      hands.push({
        timestamp: Date.now(),
        handNumber: state.handNumber,
        variant: state.variant,
        board: state.board,
        players: state.players.map(p => ({
          id: p.id, name: p.name, chips: p.chips,
          holeCards: p.holeCards ?? [], position: p.position, isActive: p.isActive,
          ...stacksOf(state)[p.id],
        })),
        pot: state.pot,
        actionHistory: state.actionHistory,
        smallBlind: state.smallBlind,
        bigBlind: state.bigBlind,
        review,
        heroId,
        table,
      });
    }
    localStorage.setItem(KEY, JSON.stringify(hands.slice(-KEEP)));
  } catch { /* storage unavailable */ }
}
