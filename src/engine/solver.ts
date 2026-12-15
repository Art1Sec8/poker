/**
 * A game-theory solver for river spots, heads-up.
 *
 * Both players' ranges, the pot and the stack are fixed; the solver finds the
 * strategy pair where neither player can do better by changing (a Nash
 * equilibrium) using CFR+ (counterfactual regret minimisation). It is exact up
 * to the bet sizes offered and the number of iterations run.
 *
 * Money is counted from the start of the river: checking it down and losing
 * costs 0, winning earns the pot.
 */
import { evaluateHand } from './hand-evaluator';
import { evaluatePloHand } from './plo-evaluator';
import type { Card, GameVariant } from './types';

/** Player 0 is out of position and acts first; player 1 is in position. */
export type Seat = 0 | 1;

export interface RangeHand {
  cards: Card[];
  /** How often this hand is in the range, relative to the others. */
  weight: number;
}

export interface RiverSpot {
  variant: GameVariant;
  board: Card[];
  pot: number;
  /** Chips each player has behind. */
  stack: number;
  /** Ranges for seat 0 (first to act) and seat 1. */
  ranges: [RangeHand[], RangeHand[]];
  /** Bet sizes as fractions of the pot, for example [0.5, 1]. */
  betSizes: number[];
  /** Allow one raise over a bet: all-in, capped at a pot-sized raise in pot-limit games. */
  allowRaise?: boolean;
}

export type SolverAction =
  | { kind: 'check' }
  | { kind: 'bet'; amount: number }
  | { kind: 'fold' }
  | { kind: 'call'; amount: number }
  | { kind: 'raise'; amount: number };

export interface DecisionNode {
  id: number;
  seat: Seat;
  actions: SolverAction[];
  children: TreeNode[];
  /** Chips each seat has put in on the river before this decision. */
  put: [number, number];
}

interface TerminalNode {
  terminal: 'fold' | 'showdown';
  /** For a fold, the seat that folded. */
  folder?: Seat;
  put: [number, number];
}

export type TreeNode = DecisionNode | TerminalNode;

export interface Solution {
  spot: RiverSpot;
  root: DecisionNode;
  nodes: DecisionNode[];
  /** strategy[nodeId][hand][action]: how often that hand takes that action. */
  strategy: Float64Array[][];
  /** actionValue[nodeId][hand][action]: chips won on average by taking it. */
  actionValue: Float64Array[][];
  /** Average chips each hand wins from the start of the river, per seat. */
  handValue: [Float64Array, Float64Array];
  /**
   * How much a perfect opponent could still gain against this strategy, as a
   * fraction of the pot. Near zero means solved.
   */
  exploitability: number;
  iterations: number;
}

const isTerminal = (n: TreeNode): n is TerminalNode => 'terminal' in n;

/** Build the betting tree: check or bet, then fold, call or one raise (all-in, or the pot in pot-limit). */
export function buildTree(spot: RiverSpot): { root: DecisionNode; nodes: DecisionNode[] } {
  const nodes: DecisionNode[] = [];
  const { pot, stack } = spot;
  const sizes = [...new Set(spot.betSizes.map(f => Math.min(Math.round(f * pot), stack)).filter(a => a > 0))].sort((a, b) => a - b);

  const decision = (seat: Seat, put: [number, number]): DecisionNode => {
    const node: DecisionNode = { id: nodes.length, seat, actions: [], children: [], put };
    nodes.push(node);
    return node;
  };
  const withPut = (put: [number, number], seat: Seat, total: number): [number, number] =>
    seat === 0 ? [total, put[1]] : [put[0], total];

  /** `seat` faces a bet or raise that takes the other player's total to `toMatch`. */
  const facing = (seat: Seat, put: [number, number], canRaise: boolean): DecisionNode => {
    const other = (1 - seat) as Seat;
    const toMatch = put[other];
    const node = decision(seat, put);
    node.actions.push({ kind: 'fold' });
    node.children.push({ terminal: 'fold', folder: seat, put });
    node.actions.push({ kind: 'call', amount: toMatch - put[seat] });
    node.children.push({ terminal: 'showdown', put: withPut(put, seat, toMatch) });
    if (canRaise && stack > toMatch) {
      // Pot-limit: the most a raise can make it is a call plus the pot after calling.
      const cap = spot.variant === 'plo' ? toMatch + (pot + 2 * toMatch) : stack;
      const raiseTo = Math.min(stack, cap);
      node.actions.push({ kind: 'raise', amount: raiseTo });
      node.children.push(facing(other, withPut(put, seat, raiseTo), false));
    }
    return node;
  };

  const opening = (seat: Seat, put: [number, number]): DecisionNode => {
    const node = decision(seat, put);
    node.actions.push({ kind: 'check' });
    node.children.push(seat === 0 ? opening(1, put) : { terminal: 'showdown', put });
    for (const amount of sizes) {
      node.actions.push({ kind: 'bet', amount });
      node.children.push(facing((1 - seat) as Seat, withPut(put, seat, amount), spot.allowRaise !== false));
    }
    return node;
  };

  const root = opening(0, [0, 0]);
  return { root, nodes };
}

function strength(variant: GameVariant, hand: Card[], board: Card[]): number {
  return variant === 'plo' ? evaluatePloHand(hand, board).rank : evaluateHand([...hand, ...board]).rank;
}

/** Drop hands that use a board card or repeat a card, and merge nothing else. */
export function cleanRange(range: RangeHand[], board: Card[]): RangeHand[] {
  const dead = new Set(board);
  return range.filter(h => h.weight > 0 && new Set(h.cards).size === h.cards.length && h.cards.every(c => !dead.has(c)));
}

interface Matchups {
  n: [number, number];
  /** For seat 0 hand i against seat 1 hand j: +1 win, 0 tie, -1 loss; NaN when they share a card. */
  outcome: Float64Array;
  weights: [Float64Array, Float64Array];
}

function matchups(spot: RiverSpot): Matchups {
  const [a, b] = spot.ranges;
  const sa = a.map(h => strength(spot.variant, h.cards, spot.board));
  const sb = b.map(h => strength(spot.variant, h.cards, spot.board));
  const outcome = new Float64Array(a.length * b.length);
  for (let i = 0; i < a.length; i++) {
    const mine = new Set(a[i].cards);
    for (let j = 0; j < b.length; j++) {
      const clash = b[j].cards.some(c => mine.has(c));
      // Lower rank is the stronger hand.
      outcome[i * b.length + j] = clash ? NaN : Math.sign(sb[j] - sa[i]);
    }
  }
  return {
    n: [a.length, b.length],
    outcome,
    weights: [Float64Array.from(a, h => h.weight), Float64Array.from(b, h => h.weight)],
  };
}

/**
 * Value of a terminal node to every hand of `seat`, given how often each
 * opposing hand arrives here (`oppReach`, already including range weights).
 */
function terminalValue(node: TerminalNode, seat: Seat, oppReach: Float64Array, m: Matchups, pot: number, out: Float64Array): void {
  const [n0, n1] = m.n;
  const mine = seat === 0 ? n0 : n1;
  const theirs = seat === 0 ? n1 : n0;
  const other = (1 - seat) as Seat;
  const win = pot + node.put[other];
  const lose = -node.put[seat];
  const tie = pot / 2;
  const foldValue = node.terminal === 'fold' ? (node.folder === seat ? lose : win) : 0;
  for (let i = 0; i < mine; i++) {
    let total = 0;
    for (let j = 0; j < theirs; j++) {
      const reach = oppReach[j];
      if (reach === 0) continue;
      const o = seat === 0 ? m.outcome[i * n1 + j] : m.outcome[j * n1 + i];
      if (o !== o) continue; // shared card: this matchup cannot happen
      if (node.terminal === 'fold') total += reach * foldValue;
      else {
        const result = seat === 0 ? o : -o;
        total += reach * (result > 0 ? win : result < 0 ? lose : tie);
      }
    }
    out[i] = total;
  }
}

export interface SolveOptions {
  iterations?: number;
}

/** Solve a river spot. Ranges are cleaned of impossible hands first. */
export function solveRiver(input: RiverSpot, options: SolveOptions = {}): Solution {
  const spot: RiverSpot = { ...input, ranges: [cleanRange(input.ranges[0], input.board), cleanRange(input.ranges[1], input.board)] };
  if (spot.ranges[0].length === 0 || spot.ranges[1].length === 0) throw new Error('Both ranges need at least one possible hand');
  const iterations = options.iterations ?? 400;
  const { root, nodes } = buildTree(spot);
  const m = matchups(spot);

  const regret = nodes.map(node => new Float64Array(m.n[node.seat] * node.actions.length));
  const strategySum = nodes.map(node => new Float64Array(m.n[node.seat] * node.actions.length));
  const current = nodes.map(node => new Float64Array(m.n[node.seat] * node.actions.length));

  /** Regret matching: play each action in proportion to its positive regret. */
  const refresh = (node: DecisionNode): Float64Array => {
    const k = node.actions.length;
    const r = regret[node.id];
    const s = current[node.id];
    for (let h = 0; h < m.n[node.seat]; h++) {
      let sum = 0;
      for (let a = 0; a < k; a++) sum += r[h * k + a] > 0 ? r[h * k + a] : 0;
      for (let a = 0; a < k; a++) s[h * k + a] = sum > 0 ? (r[h * k + a] > 0 ? r[h * k + a] / sum : 0) : 1 / k;
    }
    return s;
  };

  /**
   * One pass for `seat`: returns the value of every one of its hands at `node`.
   * `ownReach` is how often each of its hands gets here by its own choices.
   */
  const walk = (node: TreeNode, seat: Seat, ownReach: Float64Array, oppReach: Float64Array, weight: number): Float64Array => {
    const mine = m.n[seat];
    const value = new Float64Array(mine);
    if (isTerminal(node)) {
      terminalValue(node, seat, oppReach, m, spot.pot, value);
      return value;
    }
    const k = node.actions.length;
    const strat = refresh(node);
    if (node.seat === seat) {
      const actionValues: Float64Array[] = [];
      for (let a = 0; a < k; a++) {
        const next = new Float64Array(mine);
        for (let h = 0; h < mine; h++) next[h] = ownReach[h] * strat[h * k + a];
        const v = walk(node.children[a], seat, next, oppReach, weight);
        actionValues.push(v);
        for (let h = 0; h < mine; h++) value[h] += strat[h * k + a] * v[h];
      }
      const r = regret[node.id];
      const sum = strategySum[node.id];
      for (let h = 0; h < mine; h++) {
        for (let a = 0; a < k; a++) {
          // CFR+: regrets never go below zero, and later iterations count for more.
          const updated = r[h * k + a] + actionValues[a][h] - value[h];
          r[h * k + a] = updated > 0 ? updated : 0;
          sum[h * k + a] += weight * ownReach[h] * strat[h * k + a];
        }
      }
    } else {
      const theirs = m.n[node.seat];
      for (let a = 0; a < k; a++) {
        const next = new Float64Array(theirs);
        for (let h = 0; h < theirs; h++) next[h] = oppReach[h] * strat[h * k + a];
        const v = walk(node.children[a], seat, ownReach, next, weight);
        for (let h = 0; h < mine; h++) value[h] += v[h];
      }
    }
    return value;
  };

  const ones: [Float64Array, Float64Array] = [new Float64Array(m.n[0]).fill(1), new Float64Array(m.n[1]).fill(1)];
  for (let t = 1; t <= iterations; t++) {
    walk(root, 0, ones[0], m.weights[1], t);
    walk(root, 1, ones[1], m.weights[0], t);
  }

  // The answer is the average strategy over all iterations.
  const strategy = nodes.map(node => {
    const k = node.actions.length;
    const sum = strategySum[node.id];
    return Array.from({ length: m.n[node.seat] }, (_, h) => {
      const row = new Float64Array(k);
      let total = 0;
      for (let a = 0; a < k; a++) total += sum[h * k + a];
      for (let a = 0; a < k; a++) row[a] = total > 0 ? sum[h * k + a] / total : 1 / k;
      return row;
    });
  });

  const { actionValue, handValue } = evaluate(spot, root, nodes, strategy, m);
  const exploitability = measureExploitability(spot, root, strategy, m, handValue);
  return { spot, root, nodes, strategy, actionValue, handValue, exploitability, iterations };
}

/** For every hand: how many opposing hands (by weight) it can actually be up against. */
function liveWeight(seat: Seat, m: Matchups): Float64Array {
  const [n0, n1] = m.n;
  const mine = seat === 0 ? n0 : n1;
  const theirs = seat === 0 ? n1 : n0;
  const out = new Float64Array(mine);
  for (let i = 0; i < mine; i++) {
    for (let j = 0; j < theirs; j++) {
      const o = seat === 0 ? m.outcome[i * n1 + j] : m.outcome[j * n1 + i];
      if (o === o) out[i] += m.weights[(1 - seat) as Seat][j];
    }
  }
  return out;
}

/** Chips each hand wins with each action when both players follow the solution. */
function evaluate(spot: RiverSpot, root: DecisionNode, nodes: DecisionNode[], strategy: Float64Array[][], m: Matchups) {
  const actionValue: Float64Array[][] = nodes.map(node => Array.from({ length: m.n[node.seat] }, () => new Float64Array(node.actions.length)));
  const handValue: [Float64Array, Float64Array] = [new Float64Array(m.n[0]), new Float64Array(m.n[1])];

  for (const seat of [0, 1] as Seat[]) {
    const mine = m.n[seat];
    // Counterfactual values are sums over opposing hands; dividing by the live
    // opposing weight turns them into average chips per matchup.
    const walk = (node: TreeNode, oppReach: Float64Array): Float64Array => {
      const value = new Float64Array(mine);
      if (isTerminal(node)) {
        terminalValue(node, seat, oppReach, m, spot.pot, value);
        return value;
      }
      const k = node.actions.length;
      const strat = strategy[node.id];
      if (node.seat === seat) {
        // The opposing hands still here, per own hand, to normalise this node's values.
        const here = new Float64Array(mine);
        const [, n1] = m.n;
        const theirs = m.n[(1 - seat) as Seat];
        for (let i = 0; i < mine; i++) {
          for (let j = 0; j < theirs; j++) {
            const o = seat === 0 ? m.outcome[i * n1 + j] : m.outcome[j * n1 + i];
            if (o === o) here[i] += oppReach[j];
          }
        }
        for (let a = 0; a < k; a++) {
          const v = walk(node.children[a], oppReach);
          for (let h = 0; h < mine; h++) {
            value[h] += strat[h][a] * v[h];
            actionValue[node.id][h][a] = here[h] > 0 ? v[h] / here[h] : 0;
          }
        }
      } else {
        const theirs = m.n[node.seat];
        for (let a = 0; a < k; a++) {
          const next = new Float64Array(theirs);
          for (let h = 0; h < theirs; h++) next[h] = oppReach[h] * strat[h][a];
          const v = walk(node.children[a], next);
          for (let h = 0; h < mine; h++) value[h] += v[h];
        }
      }
      return value;
    };
    const total = walk(root, m.weights[(1 - seat) as Seat]);
    const live = liveWeight(seat, m);
    for (let h = 0; h < mine; h++) handValue[seat][h] = live[h] > 0 ? total[h] / live[h] : 0;
  }
  return { actionValue, handValue };
}

/** What a perfect opponent could gain against each side, as a fraction of the pot. */
function measureExploitability(spot: RiverSpot, root: DecisionNode, strategy: Float64Array[][], m: Matchups, handValue: [Float64Array, Float64Array]): number {
  let gain = 0;
  for (const seat of [0, 1] as Seat[]) {
    const mine = m.n[seat];
    const best = (node: TreeNode, oppReach: Float64Array): Float64Array => {
      const value = new Float64Array(mine);
      if (isTerminal(node)) {
        terminalValue(node, seat, oppReach, m, spot.pot, value);
        return value;
      }
      const k = node.actions.length;
      if (node.seat === seat) {
        value.fill(-Infinity);
        for (let a = 0; a < k; a++) {
          const v = best(node.children[a], oppReach);
          for (let h = 0; h < mine; h++) if (v[h] > value[h]) value[h] = v[h];
        }
      } else {
        const theirs = m.n[node.seat];
        const strat = strategy[node.id];
        for (let a = 0; a < k; a++) {
          const next = new Float64Array(theirs);
          for (let h = 0; h < theirs; h++) next[h] = oppReach[h] * strat[h][a];
          const v = best(node.children[a], next);
          for (let h = 0; h < mine; h++) value[h] += v[h];
        }
      }
      return value;
    };
    const bestValue = best(root, m.weights[(1 - seat) as Seat]);
    const live = liveWeight(seat, m);
    let improvement = 0;
    let mass = 0;
    for (let h = 0; h < mine; h++) {
      if (live[h] <= 0) continue;
      const w = m.weights[seat][h] * live[h];
      improvement += m.weights[seat][h] * bestValue[h] - w * handValue[seat][h];
      mass += w;
    }
    if (mass > 0) gain += improvement / mass;
  }
  return gain / 2 / spot.pot;
}

/** How often the whole range takes each action at a node, weighting hands by how often they get there. */
export function rangeFrequencies(solution: Solution, nodeId: number, reach?: Float64Array): number[] {
  const node = solution.nodes[nodeId];
  const range = solution.spot.ranges[node.seat];
  const totals = new Array<number>(node.actions.length).fill(0);
  let mass = 0;
  range.forEach((hand, h) => {
    const w = hand.weight * (reach ? reach[h] : 1);
    mass += w;
    for (let a = 0; a < totals.length; a++) totals[a] += w * solution.strategy[nodeId][h][a];
  });
  return totals.map(t => (mass > 0 ? t / mass : 0));
}

export function actionLabel(action: SolverAction, pot: number, stack?: number): string {
  switch (action.kind) {
    case 'check': return 'Check';
    case 'fold': return 'Fold';
    case 'call': return `Call ${action.amount}`;
    case 'bet': return `Bet ${action.amount} (${Math.round((action.amount / pot) * 100)}% pot)`;
    case 'raise': return stack === undefined || action.amount >= stack ? `All-in ${action.amount}` : `Raise to ${action.amount}`;
  }
}
