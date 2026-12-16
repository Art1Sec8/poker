import { describe, expect, it } from 'vitest';
import { generateTrainerSpot, gradeChoice, sampleRange, type TrainerSpot } from '../solver-trainer';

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

describe('generateTrainerSpot', () => {
  for (const variant of ['holdem', 'plo'] as const) {
    it(`deals a legal, well-solved ${variant} spot`, () => {
      const rng = seeded(variant.length * 31);
      for (let n = 0; n < 3; n++) {
        const spot = generateTrainerSpot(variant, rng);
        const cards = [...spot.board, ...spot.hero];
        expect(new Set(cards).size).toBe(cards.length);
        expect(spot.hero).toHaveLength(variant === 'plo' ? 4 : 2);
        expect(spot.options.length).toBeGreaterThanOrEqual(2);
        expect(spot.options.reduce((sum, o) => sum + o.frequency, 0)).toBeCloseTo(1, 6);
        expect(spot.options.reduce((sum, o) => sum + o.rangeFrequency, 0)).toBeCloseTo(1, 6);
        // Solved closely enough that grading by chips is meaningful.
        expect(spot.exploitability).toBeLessThan(0.01);
        if (spot.toCall > 0) expect(spot.options.map(o => o.kind).slice(0, 2)).toEqual(['fold', 'call']);
        else expect(spot.options[0].kind).toBe('check');
        // Folding always gives up exactly what has been put in: nothing more on the river.
        const fold = spot.options.find(o => o.kind === 'fold');
        if (fold) expect(fold.value).toBeCloseTo(0, 6);
      }
    }, 60_000);
  }
});

describe('sampleRange', () => {
  it('returns distinct hands that avoid the board', () => {
    const board = [0, 5, 10, 15, 20];
    const range = sampleRange('holdem', board, 60, seeded(7));
    expect(range.length).toBeGreaterThan(20);
    expect(new Set(range.map(h => h.cards.join(','))).size).toBe(range.length);
    for (const h of range) for (const c of h.cards) expect(board).not.toContain(c);
  });
});

describe('gradeChoice', () => {
  const spot = (values: number[], frequencies: number[]): TrainerSpot => ({
    variant: 'holdem', street: 'river', board: [], hero: [], pot: 100, stack: 100, seat: 0, story: '', toCall: 0,
    options: values.map((value, i) => ({ label: `${i}`, kind: 'check', value, frequency: frequencies[i], rangeFrequency: 0 })),
    rangeSizes: [1, 1], exploitability: 0,
  });

  it('accepts any action the solver mixes', () => {
    const s = spot([20, 20.2, 5], [0.6, 0.4, 0]);
    expect(gradeChoice(s, 0).grade).toBe('best');
    expect(gradeChoice(s, 1).grade).toBe('best');
  });

  it('scales the verdict with the chips given up', () => {
    const s = spot([20, 17, 5], [1, 0, 0]);
    expect(gradeChoice(s, 1)).toMatchObject({ grade: 'inaccuracy', best: 0 });
    expect(gradeChoice(s, 1).loss).toBeCloseTo(3);
    expect(gradeChoice(s, 2).grade).toBe('mistake');
  });
});

describe('turn spots', () => {
  for (const variant of ['holdem', 'plo'] as const) {
    it(`deals a solved ${variant} turn with four board cards`, () => {
      const spot = generateTrainerSpot(variant, seeded(variant.length * 17), 'turn');
      expect(spot.street).toBe('turn');
      expect(spot.board).toHaveLength(4);
      const cards = [...spot.board, ...spot.hero];
      expect(new Set(cards).size).toBe(cards.length);
      expect(spot.options.reduce((sum, o) => sum + o.frequency, 0)).toBeCloseTo(1, 6);
      expect(spot.exploitability).toBeLessThan(0.02);
      if (spot.toCall > 0) expect(spot.options.map(o => o.kind).slice(0, 2)).toEqual(['fold', 'call']);
      else expect(spot.options[0].kind).toBe('check');
    }, 60_000);
  }
});
