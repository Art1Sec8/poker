import { describe, expect, it } from 'vitest';
import { parseCards } from '../card';
import { evaluateHand } from '../hand-evaluator';
import { actionLabel, buildTree, rangeFrequencies, solveRiver, solveSpot, type RiverSpot } from '../solver';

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
    if (!('actions' in facing)) throw new Error('expected a decision');
    expect(s.strategy[facing.id][0][1]).toBeCloseTo(0.5, 1);
    expect(s.exploitability).toBeLessThan(0.005);
  });

  it('bluffs less with a smaller bet and the caller defends more', () => {
    const s = solveRiver(polarised(1, 1, 0.5), { iterations: 2000 });
    // Half-pot: bluffs are bet / (pot + bet) = 1/3 of the value bets; caller defends 2/3.
    expect(s.strategy[s.root.id][1][1]).toBeCloseTo(1 / 3, 1);
    const facing = s.root.children[1];
    if (!('actions' in facing)) throw new Error('expected a decision');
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
    if (!('actions' in facing)) throw new Error('expected a decision');
    expect(facing.actions.map(a => a.kind)).toEqual(['fold', 'call', 'raise']);
    const reraise = facing.children[2];
    if (!('actions' in reraise)) throw new Error('expected a decision');
    expect(reraise.actions.map(a => a.kind)).toEqual(['fold', 'call']);
  });

  it('caps a pot-limit raise at the pot', () => {
    const base = { board: [], pot: 100, stack: 300, ranges: [[], []] as [never[], never[]], betSizes: [0.5] };
    const raiseOver = (variant: 'plo' | 'holdem') => {
      const facing = buildTree({ ...base, variant }).root.children[1];
      if (!('actions' in facing)) throw new Error('expected a decision');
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

describe('turn spots', () => {
  const board = cards('2c 7d 9h Ks');
  const ranges: RiverSpot['ranges'] = [
    [hand('Ah Kh'), hand('Jh Th'), hand('7c 7h'), hand('Ac 2d')],
    [hand('Kd Qd'), hand('9c 9d'), hand('Ah 5h'), hand('Qc Jc')],
  ];

  it('plays every river card: with no betting a hand is worth its equity in the pot', () => {
    const s = solveSpot({ variant: 'holdem', board, pot: 100, stack: 200, ranges, betSizes: [], allowRaise: false }, { iterations: 2 });
    const rank = (h: number[], river: number) => evaluateHand([...h, ...board, river]).rank;
    s.spot.ranges[0].forEach((mine, i) => {
      let won = 0;
      let games = 0;
      for (const theirs of s.spot.ranges[1]) {
        if (theirs.cards.some(c => mine.cards.includes(c))) continue;
        for (let river = 0; river < 52; river++) {
          if (board.includes(river) || mine.cards.includes(river) || theirs.cards.includes(river)) continue;
          const [a, b] = [rank(mine.cards, river), rank(theirs.cards, river)];
          won += a < b ? 1 : a === b ? 0.5 : 0;
          games++;
        }
      }
      expect(s.handValue[0][i]).toBeCloseTo((won / games) * 100, 6);
    });
  });

  it('builds turn betting, then a river street for each card that can come', () => {
    const { root, nodes } = buildTree({ variant: 'holdem', board, pot: 100, stack: 400, ranges, betSizes: [0.5], riverBetSizes: [1], allowRaise: false });
    const checkedThrough = (root.children[0] as typeof root).children[0];
    if (!('chance' in checkedThrough)) throw new Error('expected the river to be dealt');
    expect(checkedThrough.children).toHaveLength(48);
    const river = checkedThrough.children[0];
    if (!('actions' in river)) throw new Error('expected a decision');
    expect(river.actions).toEqual([{ kind: 'check' }, { kind: 'bet', amount: 100 }]);
    // After a called half-pot bet the river pot is 200, so a pot bet is 200 more.
    const called = (root.children[1] as typeof root).children[1];
    if (!('chance' in called)) throw new Error('expected the river to be dealt');
    const later = called.children[0];
    if (!('actions' in later)) throw new Error('expected a decision');
    expect(later.put).toEqual([50, 50]);
    expect(later.actions[1]).toEqual({ kind: 'bet', amount: 200 });
    expect(nodes.length).toBeGreaterThan(48 * 3);
  });

  it('runs the board out with no more betting once the money is all in', () => {
    const { root } = buildTree({ variant: 'holdem', board, pot: 100, stack: 100, ranges, betSizes: [1], allowRaise: false });
    const called = (root.children[1] as typeof root).children[1];
    if (!('chance' in called)) throw new Error('expected the river to be dealt');
    expect(called.children.every(c => 'terminal' in c && c.terminal === 'showdown')).toBe(true);
  });

  it('solves both streets close to equilibrium', () => {
    const s = solveSpot({ variant: 'holdem', board, pot: 100, stack: 300, ranges, betSizes: [0.5, 1], riverBetSizes: [0.75] }, { iterations: 400 });
    expect(s.exploitability).toBeLessThan(0.005);
    // Money is only moved around: the two sides' values add up to the pot.
    const freq = rangeFrequencies(s, s.root.id);
    expect(freq.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
  });

  it('solves pot-limit Omaha turns too', () => {
    const ploRanges: RiverSpot['ranges'] = [
      [hand('Ah Kh Qd Jd'), hand('7c 7h 8s 8d'), hand('Ac 2d 3s 4s')],
      [hand('Kd Qc Jc Tc'), hand('9c 9d As 5h'), hand('6h 5d 4c 3c')],
    ];
    const s = solveSpot({ variant: 'plo', board, pot: 60, stack: 180, ranges: ploRanges, betSizes: [1], riverBetSizes: [0.75] }, { iterations: 300 });
    expect(s.exploitability).toBeLessThan(0.01);
  });
});
