import { describe, expect, it } from 'vitest';
import { stacksOf } from '../hand-history';
import type { GameState } from '@/engine/types';

describe('stacksOf', () => {
  it('works back from the finished hand to what each player started with', () => {
    const state = {
      players: [
        // Won a 300 pot having put in 150: started with 1000.
        { id: 0, chips: 1150, totalBetThisHand: 150 },
        // Lost 150: started with 800.
        { id: 1, chips: 650, totalBetThisHand: 150 },
      ],
      showdownResult: { winners: [{ id: 0, name: 'You', amount: 300, handDescription: null }] },
    } as unknown as GameState;
    expect(stacksOf(state)).toEqual({
      0: { startChips: 1000, invested: 150 },
      1: { startChips: 800, invested: 150 },
    });
  });
});
