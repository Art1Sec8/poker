import { describe, expect, it } from 'vitest';
import { parseCards } from '../card';
import { actionLabel, buildTree, rangeFrequencies, solveRiver, type RiverSpot } from '../solver';

const cards = (text: string) => parseCards(text.replace(/ /g, ''));
const hand = (text: string, weight = 1) => ({ cards: cards(text), weight });

/**
 * The textbook river game: the bettor holds either the nuts or nothing, the
 * caller holds a hand that only beats a bluff. With a pot-sized bet the theory
 * answer is exact: bluff half as often as you value bet, and call half the time.
 */
function polarised(valueWeight: number, bluffWeight: number, betFraction: number): RiverSpot {
  return {
    variant: 'holdem',
    board: cards('2c 3d 7h 9s Kc'),
    pot: 100,
    stack: 100 * betFraction,
    ranges: [
      [hand('7c 7d', valueWeight), hand('Qh Jh', bluffWeight)],
      [hand('Kd Qd')],
    ],
    betSizes: [betFraction],
    allowRaise: false,
  };
}

describe('solveRiver', () => {
  it('finds the textbook bluffing and calling frequencies for a pot-sized bet', () => {
    const s = solveRiver(polarised(1, 1, 1), { iterations: 2000 });
    const [check, bet] = [0, 1];
    // Seat 0 root: value always bets, air bluffs half the time (1 bluff per 2 value bets).
    expect(s.strategy[s.root.id][0][bet]).toBeGreaterThan(0.97);
    expect(s.strategy[s.root.id][1][bet]).toBeCloseTo(0.5, 1);
    expect(s.strategy[s.root.id][1][check]).toBeCloseTo(0.5, 1);
    // The caller defends pot / (pot + bet) = half the time.
    const facing = s.root.children[bet];
    if ('terminal' in facing) throw new Error('expected a decision');
    expect(s.strategy[facing.id][0][1]).toBeCloseTo(0.5, 1);
    expect(s.exploitability).toBeLessThan(0.005);
  });

  it('bluffs less with a smaller bet and the caller defends more', () => {
    const s = solveRiver(polarised(1, 1, 0.5), { iterations: 2000 });
    // Half-pot: bluffs are bet / (pot + bet) = 1/3 of the value bets; caller defends 2/3.
    expect(s.strategy[s.root.id][1][1]).toBeCloseTo(1 / 3, 1);
    const facing = s.root.children[1];
    if ('terminal' in facing) throw new Error('expected a decision');
    expect(s.strategy[facing.id][0][1]).toBeCloseTo(2 / 3, 1);
  });

  it('values hands correctly: the bluff-catcher is worth less than its share once it faces bets', () => {
    const s = solveRiver(polarised(1, 1, 1), { iterations: 2000 });
    // Theory: the bettor's range captures pot * (value + bluffs) share; the nuts earn more than the pot.
    expect(s.handValue[0][0]).toBeGreaterThan(100);
    // The air breaks even on its bluffs, so it wins nothing overall.
    expect(s.handValue[0][1]).toBeCloseTo(0, 0);
    // The two players' winnings add up to the pot.
    const total = (s.handValue[0][0] + s.handValue[0][1]) / 2 + s.handValue[1][0];
    expect(total).toBeCloseTo(100, 0);
  });

  it('never has a hand play against one that shares its cards', () => {
    const spot: RiverSpot = {
      variant: 'holdem',
      board: cards('2c 3d 7h 9s Kc'),
      pot: 100,
      stack: 100,
      // Seat 1's only hand shares the Kd with seat 0's first hand; the board card hand is dropped.
      ranges: [[hand('Kd Kh'), hand('Qh Jh'), hand('Kc Ad')], [hand('Kd Qd'), hand('8s 8d')]],
      betSizes: [1],
    };
    const s = solveRiver(spot, { iterations: 300 });
    expect(s.spot.ranges[0]).toHaveLength(2);
    for (const v of [...s.handValue[0], ...s.handValue[1]]) expect(Number.isFinite(v)).toBe(true);
  });

  it('solves a wider Omaha spot to a low exploitability', () => {
    const board = cards('Ah Kh 7c 4d 2s');
    const spot: RiverSpot = {
      variant: 'plo',
      board,
      pot: 60,
      stack: 120,
      ranges: [
        ['As Ad 9c 8c', 'Kd Ks Qc Jc', '5h 3h 9d 8d', 'Ac Kc 6s 6d', 'Qs Js Tc 9h', '7d 7s Td 9s', 'Ad 4c Qd Jd', '8h 8s 6c 5c'].map(c => hand(c)),
        ['Ks Kd 9c 8c', '5s 3s Qh Jh', 'As 7h Tc 9c', 'Ac Qc Jd Td', '4h 4s 8c 6d', 'Kc Qd Js Th', '6h 5d 3c 9s', 'Ad Kd 2c 2d'].map(c => hand(c)),
      ],
      betSizes: [0.5, 1],
    };
    const s = solveRiver(spot, { iterations: 1500 });
    expect(s.exploitability).toBeLessThan(0.01);
    const freq = rangeFrequencies(s, s.root.id);
    expect(freq.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
  });
});

describe('buildTree', () => {
  it('offers check and each bet size, and a single all-in raise', () => {
    const { root } = buildTree({ variant: 'holdem', board: [], pot: 100, stack: 300, ranges: [[], []], betSizes: [0.5, 1] });
    expect(root.actions.map(a => a.kind)).toEqual(['check', 'bet', 'bet']);
    const facing = root.children[1];
    if ('terminal' in facing) throw new Error('expected a decision');
    expect(facing.actions.map(a => a.kind)).toEqual(['fold', 'call', 'raise']);
    const reraise = facing.children[2];
    if ('terminal' in reraise) throw new Error('expected a decision');
    expect(reraise.actions.map(a => a.kind)).toEqual(['fold', 'call']);
  });

  it('caps a pot-limit raise at the pot', () => {
    const base = { board: [], pot: 100, stack: 300, ranges: [[], []] as [never[], never[]], betSizes: [0.5] };
    const raiseOver = (variant: 'plo' | 'holdem') => {
      const facing = buildTree({ ...base, variant }).root.children[1];
      if ('terminal' in facing) throw new Error('expected a decision');
      return facing.actions[2];
    };
    // Call 50, then raise by the 200 pot: 250 in total.
    expect(raiseOver('plo')).toEqual({ kind: 'raise', amount: 250 });
    expect(actionLabel(raiseOver('plo'), 100, 300)).toBe('Raise to 250');
    expect(raiseOver('holdem')).toEqual({ kind: 'raise', amount: 300 });
    expect(actionLabel(raiseOver('holdem'), 100, 300)).toBe('All-in 300');
  });

  it('caps bets at the stack and drops duplicates', () => {
    const { root } = buildTree({ variant: 'holdem', board: [], pot: 100, stack: 60, ranges: [[], []], betSizes: [0.75, 1] });
    expect(root.actions).toEqual([{ kind: 'check' }, { kind: 'bet', amount: 60 }]);
  });
});
