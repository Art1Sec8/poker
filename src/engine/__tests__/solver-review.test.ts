import { describe, expect, it } from 'vitest';
import { parseCards } from '../card';
import { reviewRiver, reviewStreet, riverSetup, streetSetup, type PlayedHand } from '../solver-review';
import type { ActionRecord, ActionType, Street } from '../types';

function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const act = (playerId: number, type: ActionType, amount: number, street: Street): ActionRecord => ({ playerId, type, amount, street, timestamp: 0 });

function hand(river: ActionRecord[], extra: Partial<PlayedHand> = {}): PlayedHand {
  return {
    variant: 'holdem',
    board: parseCards('2c3d7h9sKc'),
    players: [
      { id: 0, name: 'You', holeCards: parseCards('KdQd') },
      { id: 1, name: 'Ace', holeCards: parseCards('7c7d') },
      { id: 2, name: 'Blaze', holeCards: parseCards('AhJh') },
    ],
    actionHistory: [
      act(2, 'fold', 0, 'preflop'), act(0, 'call', 5, 'preflop'), act(1, 'check', 0, 'preflop'),
      act(0, 'check', 0, 'flop'), act(1, 'bet', 20, 'flop'), act(0, 'call', 20, 'flop'),
      act(0, 'check', 0, 'turn'), act(1, 'check', 0, 'turn'),
      ...river,
    ],
    smallBlind: 5,
    bigBlind: 10,
    ...extra,
  };
}

describe('riverSetup', () => {
  it('rebuilds the pot, seats and the player\'s hand', () => {
    const setup = riverSetup(hand([act(0, 'check', 0, 'river'), act(1, 'bet', 30, 'river'), act(0, 'call', 30, 'river')]), 0, seeded(1))!;
    expect(setup.spot.pot).toBe(60); // blinds 15 + 5 + 20 + 20
    expect(setup.seat).toBe(0);
    expect(setup.villainName).toBe('Ace');
    expect(setup.spot.ranges[0][setup.heroIndex].cards).toEqual(parseCards('KdQd'));
    expect(setup.spot.stack).toBeGreaterThanOrEqual(120);
  });

  it('uses the real stacks when the hand saved them', () => {
    const h = hand([act(0, 'check', 0, 'river'), act(1, 'bet', 30, 'river'), act(0, 'call', 30, 'river')]);
    // You started with 200 and put in 60 in all (30 of it on the river); Ace started with 500.
    h.players[0] = { ...h.players[0], startChips: 200, invested: 60 };
    h.players[1] = { ...h.players[1], startChips: 500, invested: 60 };
    const setup = riverSetup(h, 0, seeded(1))!;
    expect(setup.exactStacks).toBe(true);
    expect(setup.spot.stack).toBe(170); // the shorter stack: 200 - 30 put in before the river
    expect(riverSetup(hand([act(0, 'check', 0, 'river')]), 0, seeded(1))!.exactStacks).toBe(false);
  });

  it('adds the size actually bet to the tree', () => {
    const setup = riverSetup(hand([act(1, 'bet', 45, 'river'), act(0, 'fold', 0, 'river')], {
      actionHistory: hand([]).actionHistory.concat([act(1, 'bet', 45, 'river'), act(0, 'fold', 0, 'river')]),
    }), 0, seeded(1))!;
    expect(setup.seat).toBe(1);
    expect(setup.spot.betSizes).toContain(0.75);
  });

  it('declines hands that are not a heads-up river decision', () => {
    // Three players still in.
    const threeWay = hand([act(0, 'check', 0, 'river')]);
    threeWay.actionHistory = threeWay.actionHistory.filter(a => a.type !== 'fold');
    expect(riverSetup(threeWay, 0)).toBeNull();
    // Never reached the river.
    expect(riverSetup(hand([], { board: parseCards('2c3d7h9s') }), 0)).toBeNull();
    // The player folded earlier, or had no river decision.
    expect(riverSetup(hand([act(0, 'check', 0, 'river')]), 2)).toBeNull();
    expect(riverSetup(hand([]), 0)).toBeNull();
  });
});

describe('reviewRiver', () => {
  it('grades the action taken when first to act', () => {
    const review = reviewRiver(hand([act(0, 'check', 0, 'river'), act(1, 'check', 0, 'river')]), 0, seeded(3))!;
    expect(review.question.hero).toEqual(parseCards('KdQd'));
    expect(review.question.options[review.played].kind).toBe('check');
    expect(review.question.toCall).toBe(0);
    expect(review.question.options.reduce((s, o) => s + o.frequency, 0)).toBeCloseTo(1, 6);
  });

  it('follows the opponent\'s bet to the right decision', () => {
    const h = hand([]);
    h.actionHistory.push(act(1, 'bet', 45, 'river'), act(0, 'call', 45, 'river'));
    const review = reviewRiver(h, 0, seeded(5))!;
    expect(review.question.story).toBe('Ace bet 45.');
    expect(review.question.toCall).toBe(45);
    expect(review.question.options[review.played].kind).toBe('call');
    expect(review.question.pot).toBe(105);
  });
});

describe('turn review', () => {
  // The turn goes check, bet 30, call; then 30 more each on the river.
  const turnHand = () => {
    const h = hand([act(0, 'check', 0, 'river'), act(1, 'bet', 30, 'river'), act(0, 'call', 30, 'river')]);
    h.actionHistory = h.actionHistory.filter(a => a.street !== 'turn');
    h.actionHistory.splice(6, 0, act(0, 'check', 0, 'turn'), act(1, 'bet', 30, 'turn'), act(0, 'call', 30, 'turn'));
    return h;
  };

  it('rebuilds the spot as it stood when the turn was dealt', () => {
    const h = turnHand();
    h.players[0] = { ...h.players[0], startChips: 200, invested: 120 };
    h.players[1] = { ...h.players[1], startChips: 500, invested: 120 };
    const setup = streetSetup(h, 0, 'turn', seeded(1))!;
    expect(setup.spot.board).toEqual(parseCards('2c3d7h9s'));
    expect(setup.spot.pot).toBe(60);
    expect(setup.spot.stack).toBe(140); // 200 less the 60 put in before the turn
    expect(setup.spot.riverBetSizes).toEqual([0.75]);
    // The river is its own spot, with the turn money in the pot.
    expect(streetSetup(h, 0, 'river', seeded(1))!.spot.pot).toBe(120);
  });

  it('works for a hand that ended on the turn', () => {
    const h = hand([], { board: parseCards('2c3d7h9s') });
    h.actionHistory = h.actionHistory.filter(a => a.street !== 'turn').concat([act(0, 'bet', 30, 'turn'), act(1, 'fold', 0, 'turn')]);
    expect(streetSetup(h, 0, 'turn', seeded(1))!.spot.betSizes).toContain(0.5);
    expect(streetSetup(h, 0, 'river', seeded(1))).toBeNull();
  });

  it('grades the turn action against a solve of both streets', () => {
    const review = reviewStreet(turnHand(), 0, 'turn', seeded(4))!;
    expect(review.street).toBe('turn');
    expect(review.question.board).toHaveLength(4);
    expect(review.question.options[review.played].kind).toBe('check');
    expect(review.question.options.reduce((s, o) => s + o.frequency, 0)).toBeCloseTo(1, 6);
    expect(review.question.exploitability).toBeLessThan(0.02);
  }, 60_000);
});
