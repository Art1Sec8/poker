import { describe, it, expect } from 'vitest';
import { createAIPlayer } from '../ai/ai-player';
import { createNewHand } from '../game-state';
import { getValidActions } from '../betting';
import { GameState, PlayerState } from '../types';
import { applyAction } from '../betting';
import { advanceStreet, getNextPlayerIndex, isHandOver, isStreetComplete, resolveShowdown } from '../game-state';
import { parseCards } from '../card';
import { seedRandom } from '../rng';

function basePlayers(n: number): Omit<PlayerState, 'holeCards' | 'currentBet' | 'totalBetThisHand' | 'isActive' | 'position'>[] {
  return Array.from({ length: n }, (_, i) => ({
    id: i, name: `P${i}`, chips: 1000, isSittingOut: false, isHuman: i === 0,
    aiDifficulty: i > 0 ? 'regular' as const : undefined,
  }));
}

describe('AI players', () => {
  const difficulties = ['fish', 'regular', 'shark'] as const;

  for (const difficulty of difficulties) {
    describe(`${difficulty} AI`, () => {
      it('produces a valid action', () => {
        const ai = createAIPlayer(difficulty);
        const state = createNewHand(basePlayers(3), 'holdem', 5, 10, 0, 1);

        // AI is player 1 or 2
        const playerIndex = state.currentPlayerIndex;
        const action = ai.decide(state, playerIndex);

        expect(action.playerId).toBe(playerIndex);
        expect(action.street).toBe('preflop');
        expect(['fold', 'check', 'call', 'bet', 'raise', 'allin']).toContain(action.type);
      });

      it('does not crash on flop', () => {
        const ai = createAIPlayer(difficulty);
        const state = createNewHand(basePlayers(2), 'holdem', 5, 10, 0, 1);
        // Advance to flop
        state.street = 'flop';
        state.board = state.deck.splice(0, 3);
        state.players.forEach(p => { p.currentBet = 0; });

        const action = ai.decide(state, 0);
        expect(['fold', 'check', 'call', 'bet', 'raise', 'allin']).toContain(action.type);
      });
    });
  }

  it('creates random AI (one of three difficulties)', () => {
    const ai = createAIPlayer('random');
    expect(['fish', 'regular', 'shark']).toContain(ai.difficulty);
  });

  describe('shark AI', () => {
    /** Heads-up Omaha river with a bet in front of the shark (seat 0). */
    function riverSpot(hole: string, board: string, bet: number): GameState {
      const state = createNewHand(basePlayers(2), 'plo', 5, 10, 0, 1);
      state.street = 'river';
      state.board = parseCards(board);
      state.players[0].holeCards = parseCards(hole);
      state.players[1].holeCards = parseCards('2c2d3h3s');
      state.players.forEach(p => { p.currentBet = 0; p.totalBetThisHand = 100; p.chips = 900; });
      state.pot = 200;
      if (bet > 0) {
        state.players[1].currentBet = bet;
        state.players[1].totalBetThisHand += bet;
        state.players[1].chips -= bet;
        state.pot += bet;
        state.actionHistory = [{ playerId: 1, type: 'bet', amount: bet, street: 'river', timestamp: 0 }];
      }
      state.currentPlayerIndex = 0;
      return state;
    }

    it('never folds the nuts and never calls a big bet with nothing', () => {
      const shark = createAIPlayer('shark');
      for (let seed = 1; seed <= 15; seed++) {
        seedRandom(seed);
        const nuts = shark.decide(riverSpot('AsQs7h2d', 'Ks9s4s8h3c', 150), 0);
        expect(nuts.type).not.toBe('fold');
        const air = shark.decide(riverSpot('7h6h5d2c', 'AsKsQd9c9d', 200), 0);
        expect(air.type).toBe('fold');
      }
      seedRandom(null);
    });

    it('bets the nuts for value when checked to', () => {
      const shark = createAIPlayer('shark');
      let bets = 0;
      for (let seed = 1; seed <= 15; seed++) {
        seedRandom(seed);
        if (shark.decide(riverSpot('AsQs7h2d', 'Ks9s4s8h3c', 0), 0).type === 'bet') bets++;
      }
      seedRandom(null);
      expect(bets).toBe(15);
    });

    it('plays whole Omaha hands with only legal actions, and replays the same from a seed', () => {
      const play = (seed: number) => {
        seedRandom(seed);
        const ais = [createAIPlayer('shark'), createAIPlayer('shark'), createAIPlayer('regular')];
        const log: string[] = [];
        for (let hand = 0; hand < 6; hand++) {
          let s = createNewHand(basePlayers(3).map(p => ({ ...p, isHuman: false })), 'plo', 5, 10, hand % 3, hand + 1);
          let guard = 0;
          while (!s.isHandComplete && guard++ < 200) {
            if (isHandOver(s)) { s = resolveShowdown(s); break; }
            if (isStreetComplete(s)) { s = advanceStreet(s); continue; }
            const p = s.players[s.currentPlayerIndex];
            const action = ais[p.id].decide(s, s.currentPlayerIndex);
            log.push(`${p.id}:${action.type}:${action.amount}`);
            s = applyAction(s, action); // throws on an illegal action
            s = { ...s, currentPlayerIndex: getNextPlayerIndex(s) };
          }
          expect(s.isHandComplete).toBe(true);
        }
        seedRandom(null);
        return log.join(' ');
      };
      expect(play(7)).toBe(play(7));
    });
  });
});

describe('stepwise AI play', () => {
  it('reaches the same result one step at a time as all at once', async () => {
    const { nextStep, applyStep, runAITurns } = await import('../ai/step');
    const { createNewHand } = await import('../game-state');
    const { createAIPlayer } = await import('../ai/ai-player');
    const { seedRandom } = await import('../rng');
    const deal = () => {
      seedRandom(11);
      const ais = new Map([1, 2, 3].map(id => [id, createAIPlayer('shark')] as const));
      const players = [1, 2, 3].map(id => ({ id, name: `AI ${id}`, chips: 1000, isHuman: false, isSittingOut: false }));
      return { ais, state: createNewHand(players, 'plo', 5, 10, 0, 1) };
    };

    const a = deal();
    const whole = runAITurns(a.state, a.ais);

    const b = deal();
    let stepped = b.state;
    let steps = 0;
    for (let kind = nextStep(stepped, b.ais); kind !== 'wait'; kind = nextStep(stepped, b.ais)) {
      stepped = applyStep(stepped, kind, b.ais);
      steps++;
    }
    seedRandom(null);

    expect(whole.isHandComplete).toBe(true);
    expect(steps).toBeGreaterThan(1);
    expect(stepped.board).toEqual(whole.board);
    expect(stepped.players.map(p => p.chips)).toEqual(whole.players.map(p => p.chips));
  });
});
