/**
 * Turn and river spots for the solver trainer: deal a spot, solve it, and grade the
 * player's choice against the solved strategy.
 */
import { evaluateHand } from './hand-evaluator';
import { evaluatePloHand } from './plo-evaluator';
import {
  actionLabel, rangeFrequencies, solveSpot,
  type DecisionNode, type RangeHand, type RiverSpot, type Seat, type Solution, type SolverAction,
} from './solver';
import type { Card, GameVariant } from './types';

type Rng = () => number;

export type SolverStreet = 'turn' | 'river';

/** How long to run the solver: turn spots are far bigger, so they get smaller ranges and fewer passes. */
export function solveSettings(variant: GameVariant, street: SolverStreet): { rangeSize: number; iterations: number } {
  if (street === 'turn') return variant === 'plo' ? { rangeSize: 36, iterations: 150 } : { rangeSize: 50, iterations: 160 };
  return variant === 'plo' ? { rangeSize: 70, iterations: 350 } : { rangeSize: 90, iterations: 300 };
}

export interface TrainerOption {
  label: string;
  kind: SolverAction['kind'];
  /** How often the solver takes this action with the player's exact hand. */
  frequency: number;
  /** Average chips won with this action. */
  value: number;
  /** How often the player's whole range takes it. */
  rangeFrequency: number;
}

export interface TrainerSpot {
  variant: GameVariant;
  street: SolverStreet;
  board: Card[];
  hero: Card[];
  pot: number;
  stack: number;
  /** 0 acts first (out of position), 1 acts last. */
  seat: Seat;
  /** What happened on this street before the player's turn. */
  story: string;
  /** Chips the player must put in to continue, when facing a bet. */
  toCall: number;
  options: TrainerOption[];
  /** Hands in each range and how close the solve is to perfect (fraction of the pot). */
  rangeSizes: [number, number];
  exploitability: number;
}

export type TrainerGrade = 'best' | 'good' | 'inaccuracy' | 'mistake';

export interface TrainerResult {
  grade: TrainerGrade;
  /** Chips given up against the best action, and the same as a share of the pot. */
  loss: number;
  lossPct: number;
  best: number;
}

function shuffled(cards: Card[], rng: Rng): Card[] {
  const deck = [...cards];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function rank(variant: GameVariant, hand: Card[], board: Card[]): number {
  return variant === 'plo' ? evaluatePloHand(hand, board).rank : evaluateHand([...hand, ...board]).rank;
}

/**
 * A plausible range for the last card of `board`: hands that were strong
 * enough on the street before to still be here, plus a share of weaker ones
 * (missed draws and floats).
 */
export function sampleRange(variant: GameVariant, board: Card[], size: number, rng: Rng): RangeHand[] {
  const holeCards = variant === 'plo' ? 4 : 2;
  const live: Card[] = [];
  for (let c = 0; c < 52; c++) if (!board.includes(c)) live.push(c);
  const before = board.slice(0, board.length - 1);
  const seen = new Set<string>();
  const pool: { cards: Card[]; turnRank: number }[] = [];
  for (let tries = 0; pool.length < size * 2 && tries < size * 20; tries++) {
    const cards = shuffled(live, rng).slice(0, holeCards).sort((a, b) => b - a);
    const key = cards.join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    pool.push({ cards, turnRank: rank(variant, cards, before) });
  }
  pool.sort((a, b) => a.turnRank - b.turnRank);
  const strong = Math.ceil(pool.length * 0.4);
  const picked = pool.filter((_, i) => i < strong || rng() < 0.17);
  return picked.slice(0, size).map(h => ({ cards: h.cards, weight: 1 }));
}

export function dealSpot(variant: GameVariant, rng: Rng = Math.random, street: SolverStreet = 'river'): { spot: RiverSpot; seat: Seat } {
  const board = shuffled(Array.from({ length: 52 }, (_, c) => c), rng).slice(0, street === 'turn' ? 4 : 5);
  const size = solveSettings(variant, street).rangeSize;
  const pot = [40, 60, 100][Math.floor(rng() * 3)];
  const stack = pot * [1, 2, 3][Math.floor(rng() * 3)];
  return {
    spot: {
      variant, board, pot, stack,
      ranges: [sampleRange(variant, board, size, rng), sampleRange(variant, board, size, rng)],
      betSizes: [0.5, 1],
      ...(street === 'turn' ? { riverBetSizes: [0.75] } : {}),
    },
    seat: rng() < 0.5 ? 0 : 1,
  };
}

function pickWeighted(weights: number[], rng: Rng): number {
  const total = weights.reduce((a, b) => a + b, 0);
  let roll = rng() * total;
  for (let i = 0; i < weights.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return i;
  }
  return weights.length - 1;
}

/** Turn a solved spot into a question for one hand at one decision. */
export function questionFrom(solution: Solution, seat: Seat, rng: Rng = Math.random): TrainerSpot {
  const { spot, root } = solution;
  let node: DecisionNode = root;
  let story = seat === 0 ? 'You are first to act.' : '';

  if (seat === 1) {
    // The opponent acts first: play their solved strategy to reach our turn.
    const frequencies = rangeFrequencies(solution, root.id);
    const choice = pickWeighted(frequencies, rng);
    const action = root.actions[choice];
    story = action.kind === 'check' ? 'Your opponent checks.' : `Your opponent bets ${(action as { amount: number }).amount}.`;
    node = root.children[choice] as DecisionNode;
  }

  // Deal the player a hand from their range.
  return questionAt(solution, seat, node, Math.floor(rng() * spot.ranges[seat].length), story);
}

/** The question for one hand of `seat`'s range at a given decision. */
export function questionAt(solution: Solution, seat: Seat, node: DecisionNode, hero: number, story: string): TrainerSpot {
  const { spot } = solution;
  const range = spot.ranges[seat];
  const other = (1 - seat) as Seat;
  const rangeFreq = rangeFrequencies(solution, node.id);
  const options: TrainerOption[] = node.actions.map((action, a) => ({
    label: actionLabel(action, spot.pot, spot.stack),
    kind: action.kind,
    frequency: solution.strategy[node.id][hero][a],
    value: solution.actionValue[node.id][hero][a],
    rangeFrequency: rangeFreq[a],
  }));
  return {
    variant: spot.variant,
    street: spot.board.length === 4 ? 'turn' : 'river',
    board: spot.board,
    hero: range[hero].cards,
    pot: spot.pot + node.put[0] + node.put[1],
    stack: spot.stack - node.put[seat],
    seat,
    story,
    toCall: node.put[other] - node.put[seat],
    options,
    rangeSizes: [spot.ranges[0].length, spot.ranges[1].length],
    exploitability: solution.exploitability,
  };
}

/** Deal, solve and frame one training spot. */
export function generateTrainerSpot(variant: GameVariant, rng: Rng = Math.random, street: SolverStreet = 'river'): TrainerSpot {
  const { spot, seat } = dealSpot(variant, rng, street);
  const solution = solveSpot(spot, { iterations: solveSettings(variant, street).iterations });
  return questionFrom(solution, seat, rng);
}

/**
 * Grade a choice by the chips it gives up. Actions the solver mixes between
 * are worth the same, so any of them is correct.
 */
export function gradeChoice(spot: TrainerSpot, choice: number): TrainerResult {
  const best = spot.options.reduce((top, o, i) => (o.value > spot.options[top].value ? i : top), 0);
  const loss = Math.max(0, spot.options[best].value - spot.options[choice].value);
  const lossPct = loss / spot.pot;
  const favourite = spot.options.reduce((top, o, i) => (o.frequency > spot.options[top].frequency ? i : top), 0);
  let grade: TrainerGrade;
  if (lossPct < 0.01) grade = choice === favourite || spot.options[choice].frequency >= 0.3 ? 'best' : 'good';
  else if (lossPct < 0.05) grade = 'inaccuracy';
  else grade = 'mistake';
  return { grade, loss, lossPct, best };
}
