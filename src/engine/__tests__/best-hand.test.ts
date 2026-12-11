import { describe, it, expect } from 'vitest';
import { findBestHand } from '../best-hand';
import { evaluatePloHand } from '../plo-evaluator';
import { parseCards } from '../card';

describe('findBestHand', () => {
  it('returns null before the flop', () => {
    expect(findBestHand('plo', parseCards('AsAhKsKh'), [])).toBeNull();
  });

  it('uses exactly two hole cards in Omaha', () => {
    // Four spades on board, one spade in hand: NOT a flush in Omaha.
    const hole = parseCards('AsKhQdJc');
    const board = parseCards('2s5s8sTs3d');
    const best = findBestHand('plo', hole, board)!;
    expect(best.result.category).not.toBe('flush');
    expect(best.cards.filter(c => hole.includes(c))).toHaveLength(2);
    expect(best.cards.filter(c => board.includes(c))).toHaveLength(3);
    expect(best.result.rank).toBe(evaluatePloHand(hole, board).rank);
  });

  it("may play the board in Hold'em", () => {
    const best = findBestHand('holdem', parseCards('2c3d'), parseCards('AsKsQsJsTs'))!;
    expect(best.result.category).toBe('royal-flush');
    expect(best.cards).toHaveLength(5);
  });
});
