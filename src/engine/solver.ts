/**
 * A game-theory solver for turn and river spots, heads-up.
 *
 * Both players' ranges, the pot and the stack are fixed; the solver finds the
 * strategy pair where neither player can do better by changing (a Nash
 * equilibrium) using CFR+ (counterfactual regret minimisation). It is exact up
 * to the bet sizes offered and the number of iterations run.
 *
 * A spot with a five-card board is the river alone. With a four-card board the
 * tree covers the turn betting, every possible river card, and the river
 * betting after it.
 *
 * Money is counted from the start of the spot: checking it down and losing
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
  /** Five cards for a river spot, four for a turn spot. */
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
  /** Turn spots only: bet sizes on the river. Defaults to `betSizes`. */
  riverBetSizes?: number[];
  /** Turn spots only: allow a raise on the river. Defaults to `allowRaise`. */
  riverAllowRaise?: boolean;
}

/** A turn or river spot; the board length says which. */
export type SolverSpot = RiverSpot;

/** Amounts are chips on the current street: added for a bet or call, the street total for a raise. */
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
  /** Chips each seat has put in since the start of the spot, before this decision. */
  put: [number, number];
}

interface TerminalNode {
  terminal: 'fold' | 'showdown';
  /** For a fold, the seat that folded. */
  folder?: Seat;
  put: [number, number];
  /** For a showdown, which final board it is played on. */
  runout: number;
}

/** The river card is dealt: one child per card left in the deck. */
interface ChanceNode {
  chance: true;
  children: TreeNode[];
}

export type TreeNode = DecisionNode | TerminalNode | ChanceNode;

export interface Solution {
  spot: RiverSpot;
  root: DecisionNode;
  nodes: DecisionNode[];
  /** strategy[nodeId][hand][action]: how often that hand takes that action. */
  strategy: Float64Array[][];
  /** actionValue[nodeId][hand][action]: chips won on average by taking it. */
  actionValue: Float64Array[][];
  /** Average chips each hand wins from the start of the spot, per seat. */
  handValue: [Float64Array, Float64Array];
  /**
   * How much a perfect opponent could still gain against this strategy, as a
   * fraction of the pot. Near zero means solved.
   */
  exploitability: number;
  iterations: number;
}

const isTerminal = (n: TreeNode): n is TerminalNode => 'terminal' in n;

/**
 * Working memory kept on each tree node so a pass over the tree allocates
 * nothing: the node's own result, and the reach handed to each child.
 */
interface Scratch { value?: Float64Array; reach?: Float64Array[] }
const scratchValue = (node: TreeNode, size: number): Float64Array => {
  const s = node as Scratch;
  return (s.value ??= new Float64Array(size));
};
const scratchReach = (node: TreeNode, index: number, size: number): Float64Array => {
  const s = node as Scratch;
  const list = (s.reach ??= []);
  return (list[index] ??= new Float64Array(size));
};
const isChance = (n: TreeNode): n is ChanceNode => 'chance' in n;

/** The cards that can still come on the river of a turn spot. */
function riverCards(board: Card[]): Card[] {
  const out: Card[] = [];
  for (let c = 0; c < 52; c++) if (!board.includes(c)) out.push(c);
  return out;
}

/**
 * Build the betting tree. Each street is check or bet, then fold, call or one
 * raise (all-in, or the pot in pot-limit). A turn spot deals every river card
 * after the turn betting and plays the river the same way.
 */
export function buildTree(spot: RiverSpot): { root: DecisionNode; nodes: DecisionNode[] } {
  const nodes: DecisionNode[] = [];
  const { pot, stack } = spot;
  const isTurn = spot.board.length === 4;
  const rivers = isTurn ? riverCards(spot.board).length : 0;

  const decision = (seat: Seat, put: [number, number]): DecisionNode => {
    const node: DecisionNode = { id: nodes.length, seat, actions: [], children: [], put };
    nodes.push(node);
    return node;
  };
  const withPut = (put: [number, number], seat: Seat, total: number): [number, number] =>
    seat === 0 ? [total, put[1]] : [put[0], total];

  /** One betting round. `base` is what each player had put in when it began; `runout` is -1 on the turn. */
  const street = (base: number, runout: number): TreeNode => {
    const onTurn = runout < 0;
    const fractions = onTurn ? spot.betSizes : spot.riverBetSizes ?? spot.betSizes;
    const raises = (onTurn ? spot.allowRaise : spot.riverAllowRaise ?? spot.allowRaise) !== false;
    const startPot = pot + 2 * base;
    const behind = stack - base;
    const sizes = [...new Set(fractions.map(f => Math.min(Math.round(f * startPot), behind)).filter(a => a > 0))].sort((a, b) => a - b);

    /** The betting is over with both players still in. */
    const closed = (put: [number, number]): TreeNode => {
      if (!onTurn) return { terminal: 'showdown', put, runout };
      const children: TreeNode[] = [];
      for (let r = 0; r < rivers; r++) {
        children.push(put[0] >= stack ? { terminal: 'showdown', put, runout: r } : streetFrom(put[0], r));
      }
      return { chance: true, children };
    };

    /** `seat` faces a bet or raise that takes the other player's total to `toMatch`. */
    const facing = (seat: Seat, put: [number, number], canRaise: boolean): DecisionNode => {
      const other = (1 - seat) as Seat;
      const toMatch = put[other];
      const node = decision(seat, put);
      node.actions.push({ kind: 'fold' });
      node.children.push({ terminal: 'fold', folder: seat, put, runout });
      node.actions.push({ kind: 'call', amount: toMatch - put[seat] });
      node.children.push(closed(withPut(put, seat, toMatch)));
      if (canRaise && stack > toMatch) {
        // Pot-limit: the most a raise can make it is a call plus the pot after calling.
        const cap = spot.variant === 'plo' ? toMatch + (pot + put[0] + put[1] + (toMatch - put[seat])) : stack;
        const raiseTo = Math.min(stack, cap);
        node.actions.push({ kind: 'raise', amount: raiseTo - base });
        node.children.push(facing(other, withPut(put, seat, raiseTo), false));
      }
      return node;
    };

    const opening = (seat: Seat, put: [number, number]): DecisionNode => {
      const node = decision(seat, put);
      node.actions.push({ kind: 'check' });
      node.children.push(seat === 0 ? opening(1, put) : closed(put));
      for (const amount of sizes) {
        node.actions.push({ kind: 'bet', amount });
        node.children.push(facing((1 - seat) as Seat, withPut(put, seat, base + amount), raises));
      }
      return node;
    };

    return opening(0, [base, base]);
  };
  const streetFrom = street;

  const root = street(0, isTurn ? -1 : 0) as DecisionNode;
  return { root, nodes };
}

/** Higher is stronger. */
function strength(variant: GameVariant, hand: Card[], board: Card[]): number {
  return -(variant === 'plo' ? evaluatePloHand(hand, board).rank : evaluateHand([...hand, ...board]).rank);
}

/** Drop hands that use a board card or repeat a card, and merge nothing else. */
export function cleanRange(range: RangeHand[], board: Card[]): RangeHand[] {
  const dead = new Set(board);
  return range.filter(h => h.weight > 0 && new Set(h.cards).size === h.cards.length && h.cards.every(c => !dead.has(c)));
}

/** One final board: how strong every hand is on it. */
interface Runout {
  value: [Float64Array, Float64Array];
  /** Hand indexes from weakest to strongest. */
  order: [Int32Array, Int32Array];
  /** 0 for hands that hold the river card and so cannot be here. Null when every hand can. */
  alive: [Uint8Array, Uint8Array] | null;
}

interface Game {
  n: [number, number];
  /** The larger range, the length of every working buffer. */
  size: number;
  pot: number;
  weights: [Float64Array, Float64Array];
  /** clash[seat][hand]: the opposing hands that share a card with it. */
  clash: [Int32Array[], Int32Array[]];
  runouts: Runout[];
  /** How many river cards can come for any pair of hands (turn spots). */
  riverCount: number;
}

function prepare(spot: RiverSpot): Game {
  const [a, b] = spot.ranges;
  const clashes = (mine: RangeHand[], theirs: RangeHand[]) => mine.map(h => {
    const held = new Set(h.cards);
    const out: number[] = [];
    theirs.forEach((o, j) => { if (o.cards.some(c => held.has(c))) out.push(j); });
    return Int32Array.from(out);
  });
  const runout = (board: Card[], card: Card | null): Runout => {
    const value = spot.ranges.map(range => Float64Array.from(range, h => (card !== null && h.cards.includes(card) ? 0 : strength(spot.variant, h.cards, board)))) as [Float64Array, Float64Array];
    const order = value.map(v => Int32Array.from(v.keys()).sort((x, y) => v[x] - v[y])) as [Int32Array, Int32Array];
    const alive = card === null ? null : spot.ranges.map(range => Uint8Array.from(range, h => (h.cards.includes(card) ? 0 : 1))) as [Uint8Array, Uint8Array];
    return { value, order, alive };
  };
  const isTurn = spot.board.length === 4;
  return {
    n: [a.length, b.length],
    size: Math.max(a.length, b.length),
    pot: spot.pot,
    weights: [Float64Array.from(a, h => h.weight), Float64Array.from(b, h => h.weight)],
    clash: [clashes(a, b), clashes(b, a)],
    runouts: isTurn ? riverCards(spot.board).map(c => runout([...spot.board, c], c)) : [runout(spot.board, null)],
    riverCount: isTurn ? 48 - a[0].cards.length - b[0].cards.length : 1,
  };
}

/**
 * Value of a terminal node to every hand of `seat`, given how often each
 * opposing hand arrives here (`oppReach`, already including range weights).
 */
function terminalValue(node: TerminalNode, seat: Seat, oppReach: Float64Array, g: Game, out: Float64Array): void {
  const other = (1 - seat) as Seat;
  const mine = g.n[seat];
  const theirs = g.n[other];
  const clash = g.clash[seat];
  const win = g.pot + node.put[other];
  const lose = -node.put[seat];
  const tie = g.pot / 2;
  let total = 0;
  for (let j = 0; j < theirs; j++) total += oppReach[j];

  if (node.terminal === 'fold') {
    const foldValue = node.folder === seat ? lose : win;
    for (let i = 0; i < mine; i++) {
      let reach = total;
      const shared = clash[i];
      for (let k = 0; k < shared.length; k++) reach -= oppReach[shared[k]];
      out[i] = reach * foldValue;
    }
    return;
  }

  // Walk both ranges from weakest to strongest, keeping running totals of the
  // opposing hands beaten and tied, then take back the hands that share a card.
  const runout = g.runouts[node.runout];
  const myValue = runout.value[seat];
  const oppValue = runout.value[other];
  const myOrder = runout.order[seat];
  const oppOrder = runout.order[other];
  let below = 0;
  let upTo = 0;
  let pBelow = 0;
  let pUpTo = 0;
  for (let k = 0; k < mine; k++) {
    const i = myOrder[k];
    const v = myValue[i];
    while (pBelow < theirs && oppValue[oppOrder[pBelow]] < v) below += oppReach[oppOrder[pBelow++]];
    while (pUpTo < theirs && oppValue[oppOrder[pUpTo]] <= v) upTo += oppReach[oppOrder[pUpTo++]];
    let wins = below;
    let ties = upTo - below;
    let losses = total - upTo;
    const shared = clash[i];
    for (let c = 0; c < shared.length; c++) {
      const j = shared[c];
      const reach = oppReach[j];
      if (reach === 0) continue;
      const o = oppValue[j];
      if (o < v) wins -= reach;
      else if (o === v) ties -= reach;
      else losses -= reach;
    }
    out[i] = wins * win + ties * tie + losses * lose;
  }
}

/** The reach of the hands that can still be here once a river card is out. */
function masked(reach: Float64Array, alive: Uint8Array, out: Float64Array): Float64Array {
  for (let h = 0; h < alive.length; h++) out[h] = alive[h] ? reach[h] : 0;
  return out;
}

/**
 * The value of a chance node to every hand of `seat`: the average over the
 * river cards that hand does not hold, with opposing hands that hold the card
 * removed for that card.
 */
function overRivers(
  node: ChanceNode, seat: Seat, oppReach: Float64Array, g: Game,
  child: (next: TreeNode, alive: [Uint8Array, Uint8Array], oppReach: Float64Array, index: number) => Float64Array,
): Float64Array {
  const mine = g.n[seat];
  const value = scratchValue(node, g.size).fill(0);
  const share = 1 / g.riverCount;
  const count = node.children.length;
  for (let r = 0; r < count; r++) {
    const alive = g.runouts[r].alive!;
    const v = child(node.children[r], alive, masked(oppReach, alive[1 - seat], scratchReach(node, r, g.size)), r);
    const mineAlive = alive[seat];
    for (let h = 0; h < mine; h++) if (mineAlive[h]) value[h] += v[h] * share;
  }
  return value;
}

export interface SolveOptions {
  iterations?: number;
}

/** Solve a turn or river spot. Ranges are cleaned of impossible hands first. */
export function solveSpot(input: RiverSpot, options: SolveOptions = {}): Solution {
  if (input.board.length !== 4 && input.board.length !== 5) throw new Error('The board needs four or five cards');
  const spot: RiverSpot = { ...input, ranges: [cleanRange(input.ranges[0], input.board), cleanRange(input.ranges[1], input.board)] };
  if (spot.ranges[0].length === 0 || spot.ranges[1].length === 0) throw new Error('Both ranges need at least one possible hand');
  const iterations = options.iterations ?? 400;
  const { root, nodes } = buildTree(spot);
  const g = prepare(spot);

  const regret = nodes.map(node => new Float64Array(g.n[node.seat] * node.actions.length));
  const strategySum = nodes.map(node => new Float64Array(g.n[node.seat] * node.actions.length));
  const current = nodes.map(node => new Float64Array(g.n[node.seat] * node.actions.length));

  /** Regret matching: play each action in proportion to its positive regret. */
  const refresh = (node: DecisionNode): Float64Array => {
    const k = node.actions.length;
    const r = regret[node.id];
    const s = current[node.id];
    for (let h = 0; h < g.n[node.seat]; h++) {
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
    const mine = g.n[seat];
    if (isChance(node)) {
      const rivers = node.children.length;
      return overRivers(node, seat, oppReach, g, (next, alive, opp, r) =>
        walk(next, seat, masked(ownReach, alive[seat], scratchReach(node, rivers + r, g.size)), opp, weight));
    }
    const value = scratchValue(node, g.size);
    if (isTerminal(node)) {
      terminalValue(node, seat, oppReach, g, value);
      return value;
    }
    const k = node.actions.length;
    const strat = refresh(node);
    value.fill(0);
    if (node.seat === seat) {
      const actionValues: Float64Array[] = [];
      for (let a = 0; a < k; a++) {
        const next = scratchReach(node, a, g.size);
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
      const theirs = g.n[node.seat];
      for (let a = 0; a < k; a++) {
        const next = scratchReach(node, a, g.size);
        for (let h = 0; h < theirs; h++) next[h] = oppReach[h] * strat[h * k + a];
        const v = walk(node.children[a], seat, ownReach, next, weight);
        for (let h = 0; h < mine; h++) value[h] += v[h];
      }
    }
    return value;
  };

  const ones: [Float64Array, Float64Array] = [new Float64Array(g.n[0]).fill(1), new Float64Array(g.n[1]).fill(1)];
  for (let t = 1; t <= iterations; t++) {
    walk(root, 0, ones[0], g.weights[1], t);
    walk(root, 1, ones[1], g.weights[0], t);
  }

  // The answer is the average strategy over all iterations.
  const strategy = nodes.map(node => {
    const k = node.actions.length;
    const sum = strategySum[node.id];
    return Array.from({ length: g.n[node.seat] }, (_, h) => {
      const row = new Float64Array(k);
      let total = 0;
      for (let a = 0; a < k; a++) total += sum[h * k + a];
      for (let a = 0; a < k; a++) row[a] = total > 0 ? sum[h * k + a] / total : 1 / k;
      return row;
    });
  });

  const { actionValue, handValue } = evaluate(root, nodes, strategy, g);
  const exploitability = measureExploitability(root, strategy, g, handValue);
  return { spot, root, nodes, strategy, actionValue, handValue, exploitability, iterations };
}

/** Solve a river spot. */
export const solveRiver = solveSpot;

/** For every hand: the opposing reach it can actually be up against (hands sharing a card removed). */
function liveReach(seat: Seat, oppReach: Float64Array, g: Game): Float64Array {
  const mine = g.n[seat];
  let total = 0;
  for (let j = 0; j < oppReach.length; j++) total += oppReach[j];
  const out = new Float64Array(mine);
  for (let i = 0; i < mine; i++) {
    let reach = total;
    const shared = g.clash[seat][i];
    for (let k = 0; k < shared.length; k++) reach -= oppReach[shared[k]];
    out[i] = reach;
  }
  return out;
}

/** Chips each hand wins with each action when both players follow the solution. */
function evaluate(root: DecisionNode, nodes: DecisionNode[], strategy: Float64Array[][], g: Game) {
  const actionValue: Float64Array[][] = nodes.map(node => Array.from({ length: g.n[node.seat] }, () => new Float64Array(node.actions.length)));
  const handValue: [Float64Array, Float64Array] = [new Float64Array(g.n[0]), new Float64Array(g.n[1])];

  for (const seat of [0, 1] as Seat[]) {
    const mine = g.n[seat];
    // Counterfactual values are sums over opposing hands; dividing by the live
    // opposing weight turns them into average chips per matchup.
    const walk = (node: TreeNode, oppReach: Float64Array): Float64Array => {
      if (isChance(node)) return overRivers(node, seat, oppReach, g, (next, _alive, opp) => walk(next, opp));
      const value = new Float64Array(mine);
      if (isTerminal(node)) {
        terminalValue(node, seat, oppReach, g, value);
        return value;
      }
      const k = node.actions.length;
      const strat = strategy[node.id];
      if (node.seat === seat) {
        const here = liveReach(seat, oppReach, g);
        for (let a = 0; a < k; a++) {
          const v = walk(node.children[a], oppReach);
          for (let h = 0; h < mine; h++) {
            value[h] += strat[h][a] * v[h];
            actionValue[node.id][h][a] = here[h] > 1e-12 ? v[h] / here[h] : 0;
          }
        }
      } else {
        const theirs = g.n[node.seat];
        for (let a = 0; a < k; a++) {
          const next = new Float64Array(theirs);
          for (let h = 0; h < theirs; h++) next[h] = oppReach[h] * strat[h][a];
          const v = walk(node.children[a], next);
          for (let h = 0; h < mine; h++) value[h] += v[h];
        }
      }
      return value;
    };
    const total = walk(root, g.weights[(1 - seat) as Seat]);
    const live = liveReach(seat, g.weights[(1 - seat) as Seat], g);
    for (let h = 0; h < mine; h++) handValue[seat][h] = live[h] > 0 ? total[h] / live[h] : 0;
  }
  return { actionValue, handValue };
}

/** What a perfect opponent could gain against each side, as a fraction of the pot. */
function measureExploitability(root: DecisionNode, strategy: Float64Array[][], g: Game, handValue: [Float64Array, Float64Array]): number {
  let gain = 0;
  for (const seat of [0, 1] as Seat[]) {
    const mine = g.n[seat];
    const best = (node: TreeNode, oppReach: Float64Array): Float64Array => {
      if (isChance(node)) return overRivers(node, seat, oppReach, g, (next, _alive, opp) => best(next, opp));
      const value = new Float64Array(mine);
      if (isTerminal(node)) {
        terminalValue(node, seat, oppReach, g, value);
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
        const theirs = g.n[node.seat];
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
    const bestValue = best(root, g.weights[(1 - seat) as Seat]);
    const live = liveReach(seat, g.weights[(1 - seat) as Seat], g);
    let improvement = 0;
    let mass = 0;
    for (let h = 0; h < mine; h++) {
      if (live[h] <= 0) continue;
      const w = g.weights[seat][h] * live[h];
      improvement += g.weights[seat][h] * bestValue[h] - w * handValue[seat][h];
      mass += w;
    }
    if (mass > 0) gain += improvement / mass;
  }
  return gain / 2 / g.pot;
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
