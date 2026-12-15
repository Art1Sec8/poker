import type { GameState } from '@/engine/types';
import type { Verdict } from '@/engine/coach';

const KEY = 'poker-hand-history';
const KEEP = 50;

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
