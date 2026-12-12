import { describe, expect, it } from 'vitest';
import { parseCards } from '../card';
import { GameState } from '../types';
import {
  DecisionSpot, addVerdict, advise, biggestLeak, emptyLeakTotals, gradeDecision, preflopTier, readSpot, spotFromState,
} from '../coach';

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

const spot = (over: Partial<DecisionSpot>): DecisionSpot => ({
  variant: 'plo', street: 'flop', hero: parseCards('AsJs9h8h'), board: parseCards('Ts7s2d'),
  pot: 120, toCall: 60, opponents: 1, aggressors: 1, ...over,
});

describe('readSpot', () => {
  it('prices a call from the pot and the bet', () => {
    const read = readSpot(spot({}), 200, seeded(1));
    expect(read.needed).toBeCloseTo(60 / 180, 10);
    expect(read.fair).toBe(0.5);
  });

  it('gives the nuts on the river full equity', () => {
    const read = readSpot(spot({ street: 'river', hero: parseCards('AsQs7h2d'), board: parseCards('Ks9s4s8h3c'), toCall: 0, aggressors: 0 }), 200, seeded(2));
    expect(read.equity).toBe(1);
  });

  it('rates a hand lower against an opponent who has bet than one who has not', () => {
    const base = { hero: parseCards('AdKc7h2s'), board: parseCards('Ah9s8s'), toCall: 0 };
    const quiet = readSpot(spot({ ...base, aggressors: 0 }), 1500, seeded(3));
    const betting = readSpot(spot({ ...base, aggressors: 1 }), 1500, seeded(3));
    expect(betting.equity).toBeLessThan(quiet.equity - 0.05);
  });

  it('copes with a full table of aggressors without running out of cards', () => {
    const read = readSpot(spot({ street: 'preflop', board: [], opponents: 5, aggressors: 5 }), 50, seeded(4));
    expect(read.equity).toBeGreaterThanOrEqual(0);
    expect(read.equity).toBeLessThanOrEqual(1);
  });

  it('works for Hold’em hands too', () => {
    const read = readSpot(spot({ variant: 'holdem', hero: parseCards('9s9h'), board: parseCards('9dKc4s'), toCall: 0, opponents: 2, aggressors: 0 }), 300, seeded(5));
    expect(read.equity).toBeGreaterThan(0.8);
  });
});

describe('spotFromState', () => {
  const player = (id: number, chips: number, total: number, currentBet: number) => ({
    id, name: `P${id}`, chips, holeCards: parseCards(id === 0 ? 'AsJs9h8h' : 'KdKc7d6c'), position: 'BTN' as const,
    isActive: true, isSittingOut: false, currentBet, totalBetThisHand: total, isHuman: id === 0,
  });
  const state = (hero: ReturnType<typeof player>, villain: ReturnType<typeof player>, pot: number): GameState => ({
    variant: 'plo', street: 'flop', board: parseCards('Ts7s2d'), pot, sidePots: [], players: [hero, villain],
    currentPlayerIndex: 0, dealerIndex: 0, deck: [], smallBlind: 5, bigBlind: 10, minRaise: 10, handNumber: 1,
    isHandComplete: false,
    actionHistory: [{ playerId: 1, type: 'bet', amount: 100, street: 'flop', timestamp: 0 }],
  });

  it('prices a normal call against the whole pot', () => {
    const s = spotFromState(state(player(0, 500, 10, 0), player(1, 400, 110, 100), 120));
    expect(s).toMatchObject({ pot: 120, toCall: 100, opponents: 1, aggressors: 1 });
  });

  it('leaves out chips a short stack cannot win', () => {
    // $20 in the pot, villain bets $100, hero has only $10 left: hero can win $20 + $10.
    const s = spotFromState(state(player(0, 10, 10, 0), player(1, 400, 110, 100), 120));
    expect(s.toCall).toBe(10);
    expect(s.pot).toBe(30);
    expect(readSpot(s, 50).needed).toBeCloseTo(10 / 40, 10);
  });
});

describe('preflopTier', () => {
  it('separates premium Omaha hands from junk', () => {
    expect(preflopTier(parseCards('AsAhKsKh'), 'plo')).toBe('premium');
    expect(preflopTier(parseCards('Qs7h4d2c'), 'plo')).toBe('weak');
  });
});

describe('gradeDecision', () => {
  const draw = spot({});
  const strong = { equity: 0.6, needed: 1 / 3, fair: 0.5 };
  const weak = { equity: 0.1, needed: 1 / 3, fair: 0.5 };

  it('flags folding when the price is right, and prices the loss', () => {
    const v = gradeDecision(draw, strong, { type: 'fold', amount: 0 });
    expect(v.grade).toBe('mistake');
    expect(v.leak).toBe('tight');
    expect(v.cost).toBe(Math.round(0.6 * 180 - 60));
  });

  it('flags calling without the price, and prices the loss', () => {
    const v = gradeDecision(draw, weak, { type: 'call', amount: 60 });
    expect(v.grade).toBe('mistake');
    expect(v.leak).toBe('loose');
    expect(v.cost).toBe(Math.round(60 - 0.1 * 180));
    expect(v.action).toBe('Call $60');
  });

  it('accepts the right call and the right fold', () => {
    expect(gradeDecision(draw, strong, { type: 'call', amount: 60 }).grade).toBe('good');
    expect(gradeDecision(draw, weak, { type: 'fold', amount: 0 }).grade).toBe('good');
  });

  it('treats a decision near the break-even point as close, not wrong', () => {
    const close = { equity: 0.31, needed: 1 / 3, fair: 0.5 };
    expect(gradeDecision(draw, close, { type: 'call', amount: 60 }).grade).toBe('ok');
    expect(gradeDecision(draw, close, { type: 'fold', amount: 0 }).grade).toBe('ok');
  });

  it('notes a missed value bet without calling it a mistake', () => {
    const v = gradeDecision(spot({ toCall: 0, aggressors: 0 }), { equity: 0.9, needed: 0, fair: 0.5 }, { type: 'check', amount: 0 });
    expect(v.grade).toBe('ok');
    expect(v.leak).toBe('missed-value');
  });

  it('grades an all-in for less than the bet as a call', () => {
    const short = spot({ pot: 100, toCall: 40 });
    const v = gradeDecision(short, { equity: 0.1, needed: 40 / 140, fair: 0.5 }, { type: 'allin', amount: 40 });
    expect(v.grade).toBe('mistake');
    expect(v.leak).toBe('loose');
    expect(v.action).toBe('All-in $40');
    // A real shove over the top is still treated as a raise.
    expect(gradeDecision(short, { equity: 0.1, needed: 40 / 140, fair: 0.5 }, { type: 'allin', amount: 300 }).grade).toBe('ok');
  });

  it('grades preflop by starting-hand strength', () => {
    const pre = spot({ street: 'preflop', board: [], pot: 45, toCall: 20, opponents: 3, aggressors: 1 });
    const premium = { equity: 0.4, needed: 0.3, fair: 0.25, tier: 'premium' as const };
    const junk = { equity: 0.2, needed: 0.3, fair: 0.25, tier: 'weak' as const };
    expect(gradeDecision(pre, premium, { type: 'fold', amount: 0 }).grade).toBe('mistake');
    expect(gradeDecision(pre, junk, { type: 'call', amount: 20 }).leak).toBe('loose');
    expect(gradeDecision(pre, junk, { type: 'fold', amount: 0 }).grade).toBe('good');
    expect(advise(pre, premium).action).toBe('raise');
  });
});

describe('leak totals', () => {
  it('adds verdicts up and names the costliest leak once there is enough play', () => {
    const draw = spot({});
    let totals = emptyLeakTotals();
    const loose = gradeDecision(draw, { equity: 0.1, needed: 1 / 3, fair: 0.5 }, { type: 'call', amount: 60 });
    const fine = gradeDecision(draw, { equity: 0.6, needed: 1 / 3, fair: 0.5 }, { type: 'call', amount: 60 });
    totals = addVerdict(addVerdict(totals, loose), loose);
    expect(biggestLeak(totals)).toBeNull();
    for (let i = 0; i < 12; i++) totals = addVerdict(totals, fine);
    expect(totals.decisions).toBe(14);
    expect(totals.mistakes).toBe(2);
    expect(totals.cost).toBe(loose.cost * 2);
    expect(biggestLeak(totals)).toBe('loose');
  });
});
