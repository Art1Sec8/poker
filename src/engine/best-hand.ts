import { Card, GameVariant, HandRankResult } from './types';
import { evaluateHand } from './hand-evaluator';

export interface BestHand {
  result: HandRankResult;
  /** The exact five cards (hole + board) that make the hand. */
  cards: Card[];
}

function combos<T>(arr: T[], k: number): T[][] {
  const out: T[][] = [];
  const walk = (start: number, cur: T[]) => {
    if (cur.length === k) { out.push([...cur]); return; }
    for (let i = start; i < arr.length; i++) { cur.push(arr[i]); walk(i + 1, cur); cur.pop(); }
  };
  walk(0, []);
  return out;
}

/**
 * Best five-card hand and which cards make it. Omaha must use exactly two hole
 * cards and three board cards; Hold'em may use any five of the seven.
 * Returns null before the flop or when hole cards are hidden.
 */
export function findBestHand(variant: GameVariant, holeCards: Card[], board: Card[]): BestHand | null {
  if (board.length < 3) return null;
  let candidates: Card[][];
  if (variant === 'plo') {
    if (holeCards.length !== 4) return null;
    const holes = combos(holeCards, 2);
    const boards = combos(board, 3);
    candidates = holes.flatMap(h => boards.map(b => [...h, ...b]));
  } else {
    if (holeCards.length !== 2) return null;
    candidates = combos([...holeCards, ...board], 5);
  }

  let best: BestHand | null = null;
  for (const cards of candidates) {
    const result = evaluateHand(cards);
    if (!best || result.rank < best.result.rank) best = { result, cards };
  }
  return best;
}
