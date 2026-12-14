import { describe, expect, it } from 'vitest';
import { parseCards } from '../card';
import { evaluatePloHand } from '../plo-evaluator';
import {
  DRILL_KINDS, emptyDrillStats, exactEquity, generateDrill, nutStanding, pickDrillKind, weakestDrill,
} from '../drills';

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

describe('nutStanding', () => {
  it('recognises the nut flush', () => {
    const s = nutStanding(parseCards('AsTs9d8d'), parseCards('Ks7s2s4h9c'));
    expect(s.betterHands).toBe(0);
    expect(s.nutsByBlocker).toBe(false);
  });

  it('ranks the king-high flush second behind the ace-high flush', () => {
    const s = nutStanding(parseCards('KsTs9d8d'), parseCards('Qs7s2s4h9c'));
    expect(s.betterHands).toBe(1);
    expect(s.best.description).toMatch(/flush/i);
  });

  it('does not count one suited hole card as a flush', () => {
    // Four spades on board, hero holds only the ace of spades: no flush in Omaha.
    const s = nutStanding(parseCards('AsKdQd2c'), parseCards('Ks7s2s4s9c'));
    expect(s.heroDescription).not.toMatch(/flush/i);
    expect(s.betterHands).toBeGreaterThan(1);
  });

  it('sees the nuts when hero blocks the only better hand', () => {
    // Quad kings are possible on K K 7 7 2 unless hero holds a king.
    const s = nutStanding(parseCards('Kh7h3c4d'), parseCards('KsKd7s7c2h'));
    expect(s.betterHands).toBe(0);
    expect(s.nutsByBlocker).toBe(true);
  });
});

describe('exactEquity', () => {
  it('is 1 for a locked-up river and sums to 1 across both players', () => {
    const board = parseCards('Ks7s2s4h9c');
    expect(exactEquity(parseCards('AsTs9d8d'), parseCards('QsJs3d3c'), board)).toBe(1);
    const flop = parseCards('Ts9d4c');
    const a = parseCards('AhAdKhKd');
    const b = parseCards('JsQs8h7h');
    expect(exactEquity(a, b, flop) + exactEquity(b, a, flop)).toBeCloseTo(1, 10);
  });
});

describe('generateDrill', () => {
  for (const kind of DRILL_KINDS) {
    it(`deals a legal, self-consistent ${kind} drill`, () => {
      const rng = seeded(kind.length * 977);
      for (let n = 0; n < (kind === 'preflop' ? 2 : kind === 'outs' ? 3 : 6); n++) {
        const d = generateDrill(kind, rng);
        const cards = [...d.hero, ...(d.villain ?? []), ...d.board];
        expect(new Set(cards).size).toBe(cards.length);
        expect(d.hero).toHaveLength(4);
        expect(d.answer).toBeGreaterThanOrEqual(0);
        expect(d.answer).toBeLessThan(d.options.length);

        if (kind === 'nuts') {
          expect(d.answer).toBe(Math.min(nutStanding(d.hero, d.board).betterHands, 2));
        }
        if (kind === 'outs') {
          expect(d.board).toHaveLength(4);
          const seen = new Set(cards);
          const outs = new Set(d.reveal!.cards);
          expect(d.options[d.answer]).toBe(String(outs.size));
          expect(new Set(d.options).size).toBe(4);
          // Every listed out makes the nuts, and no other river card does.
          for (let c = 0; c < 52; c++) {
            if (seen.has(c)) continue;
            expect(nutStanding(d.hero, [...d.board, c]).betterHands === 0).toBe(outs.has(c));
          }
        }
        if (kind === 'equity') {
          const eq = exactEquity(d.hero, d.villain!, d.board);
          expect(d.answer).toBe([0.35, 0.5, 0.65].filter(c => eq > c).length);
        }
        if (kind === 'price') {
          const eq = exactEquity(d.hero, d.villain!, d.board);
          const needed = d.bet! / (d.pot! + 2 * d.bet!);
          expect(d.answer).toBe(eq > needed ? 0 : 1);
          // The headline's outs are the whole of hero's equity: no split pots.
          expect(eq).toBeCloseTo(d.reveal!.cards.length / 40, 10);
          // Every listed out really does win the hand.
          for (const out of d.reveal!.cards) {
            const full = [...d.board, out];
            expect(evaluatePloHand(d.hero, full).rank).toBeLessThan(evaluatePloHand(d.villain!, full).rank);
          }
        }
      }
    }, 30_000);
  }
});

describe('progress tracking', () => {
  it('finds the weakest drill only once there is enough data', () => {
    const stats = emptyDrillStats();
    stats.nuts = { correct: 1, total: 3 };
    expect(weakestDrill(stats)).toBeNull();
    stats.nuts = { correct: 2, total: 8 };
    stats.price = { correct: 7, total: 8 };
    expect(weakestDrill(stats)).toBe('nuts');
  });

  it('deals the weakest drill more often in mixed practice', () => {
    const stats = emptyDrillStats();
    stats.nuts = { correct: 0, total: 10 };
    stats.equity = { correct: 10, total: 10 };
    stats.price = { correct: 10, total: 10 };
    stats.preflop = { correct: 10, total: 10 };
    const rng = seeded(42);
    const counts: Record<string, number> = {};
    for (let i = 0; i < 600; i++) {
      const k = pickDrillKind(stats, rng);
      counts[k] = (counts[k] ?? 0) + 1;
    }
    expect(counts.nuts).toBeGreaterThan(counts.equity * 2);
  });
});
