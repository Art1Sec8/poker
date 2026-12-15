/**
 * Solve the turn or river of a hand that was actually played: rebuild the spot
 * from the saved hand, solve it, and compare what the player did with the
 * solution.
 */
import { solveSpot, type DecisionNode, type RiverSpot, type Seat } from './solver';
import { questionAt, sampleRange, solveSettings, type SolverStreet, type TrainerSpot } from './solver-trainer';
import type { ActionRecord, Card, GameVariant } from './types';

export interface PlayedHand {
  variant: GameVariant;
  board: Card[];
  /** startChips and invested are saved on newer hands; without them stacks are assumed. */
  players: { id: number; name: string; holeCards: Card[]; startChips?: number; invested?: number }[];
  actionHistory: ActionRecord[];
  smallBlind: number;
  bigBlind: number;
}

export interface RiverSetup {
  spot: RiverSpot;
  seat: Seat;
  heroIndex: number;
  villainName: string;
  /** The opponent's action on this street before the player's first decision, if any. */
  villainFirst: ActionRecord | null;
  /** The player's first action on this street. */
  heroAction: ActionRecord;
  /** False when stack sizes had to be assumed. */
  exactStacks: boolean;
}

export interface RiverReview {
  street: SolverStreet;
  question: TrainerSpot;
  /** Which option the player actually took. */
  played: number;
  villainName: string;
  exactStacks: boolean;
}

const sameCards = (a: Card[], b: Card[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

const STREETS = ['preflop', 'flop', 'turn', 'river'] as const;

export const riverSetup = (hand: PlayedHand, heroId: number, rng: () => number = Math.random) => streetSetup(hand, heroId, 'river', rng);

/**
 * The turn or river as a solvable spot, or null when the hand does not fit:
 * it must reach that street with exactly two players, one of them the player,
 * and the player must have made a decision there.
 */
export function streetSetup(hand: PlayedHand, heroId: number, street: SolverStreet, rng: () => number = Math.random): RiverSetup | null {
  const boardCards = street === 'turn' ? 4 : 5;
  if (hand.board.length < boardCards) return null;
  const board = hand.board.slice(0, boardCards);
  const at = STREETS.indexOf(street);
  const hero = hand.players.find(p => p.id === heroId);
  if (!hero || hero.holeCards.length !== (hand.variant === 'plo' ? 4 : 2)) return null;

  const earlier = hand.actionHistory.filter(a => STREETS.indexOf(a.street) < at);
  const river = hand.actionHistory.filter(a => a.street === street);
  const fromHere = hand.actionHistory.filter(a => STREETS.indexOf(a.street) >= at);
  const folded = new Set(earlier.filter(a => a.type === 'fold').map(a => a.playerId));
  const alive = hand.players.filter(p => !folded.has(p.id));
  if (alive.length !== 2 || !alive.some(p => p.id === heroId)) return null;
  const villain = alive.find(p => p.id !== heroId)!;

  const heroAt = river.findIndex(a => a.playerId === heroId);
  if (heroAt < 0 || heroAt > 1) return null;
  const villainFirst = heroAt === 1 ? river[0] : null;
  if (villainFirst && villainFirst.playerId !== villain.id) return null;
  if (villainFirst && villainFirst.type !== 'check' && villainFirst.amount <= 0) return null;

  const pot = hand.smallBlind + hand.bigBlind + earlier.reduce((sum, a) => sum + Math.max(0, a.amount), 0);
  if (pot <= 0) return null;
  const sum = (actions: ActionRecord[]) => {
    const put = new Map<number, number>();
    for (const a of actions) put.set(a.playerId, (put.get(a.playerId) ?? 0) + Math.max(0, a.amount));
    return put;
  };
  const streetPut = sum(river);
  const laterPut = sum(fromHere);
  // What each player had behind when this street was dealt. Older saved hands
  // do not record stacks, so those assume two pots behind.
  const behind = [hero, villain].map(p =>
    p.startChips !== undefined && p.invested !== undefined
      ? p.startChips - p.invested + (laterPut.get(p.id) ?? 0)
      : null);
  const known = behind.every((b): b is number => b !== null && b > 0);
  const stack = Math.max(known ? Math.min(...(behind as number[])) : pot * 2, ...streetPut.values());

  const sizes = new Set([0.5, 1]);
  for (const a of [villainFirst, river[heroAt]]) {
    if (a && (a.type === 'bet' || a.type === 'allin') && a.amount > 0) sizes.add(Math.min(a.amount, stack) / pot);
  }

  const seat: Seat = heroAt === 0 ? 0 : 1;
  const size = solveSettings(hand.variant, street).rangeSize;
  const ranges: [ReturnType<typeof sampleRange>, ReturnType<typeof sampleRange>] = [
    sampleRange(hand.variant, board, size, rng),
    sampleRange(hand.variant, board, size, rng),
  ];
  // The player's real hand must be in their range.
  let heroIndex = ranges[seat].findIndex(h => sameCards(h.cards, hero.holeCards));
  if (heroIndex < 0) {
    ranges[seat].push({ cards: hero.holeCards, weight: 1 });
    heroIndex = ranges[seat].length - 1;
  }

  return {
    spot: {
      variant: hand.variant, board, pot, stack, ranges, betSizes: [...sizes],
      ...(street === 'turn' ? { riverBetSizes: [0.75] } : {}),
    },
    seat, heroIndex, villainName: villain.name, villainFirst, heroAction: river[heroAt], exactStacks: known,
  };
}

/** The tree action closest to what was actually done. */
function matchAction(node: DecisionNode, action: ActionRecord): number {
  const kinds = node.actions.map(a => a.kind);
  if (action.type === 'fold' || action.type === 'check' || action.type === 'call') {
    const direct = kinds.indexOf(action.type);
    if (direct >= 0) return direct;
  }
  // A bet, raise or all-in: the sized action nearest in chips. An all-in that
  // only covers a bet is a call.
  let best = -1;
  let gap = Infinity;
  node.actions.forEach((a, i) => {
    if (a.kind !== 'bet' && a.kind !== 'raise' && !(a.kind === 'call' && action.type === 'allin')) return;
    const d = Math.abs(a.amount - action.amount);
    if (d < gap) { gap = d; best = i; }
  });
  return best >= 0 ? best : Math.max(0, kinds.indexOf('check'));
}

export const reviewRiver = (hand: PlayedHand, heroId: number, rng: () => number = Math.random) => reviewStreet(hand, heroId, 'river', rng);

export function reviewStreet(hand: PlayedHand, heroId: number, street: SolverStreet, rng: () => number = Math.random): RiverReview | null {
  const setup = streetSetup(hand, heroId, street, rng);
  if (!setup) return null;
  const solution = solveSpot(setup.spot, { iterations: solveSettings(hand.variant, street).iterations });

  let node = solution.root;
  let story = 'You were first to act.';
  if (setup.villainFirst) {
    const first = matchAction(solution.root, setup.villainFirst);
    const next = solution.root.children[first];
    if (!('actions' in next)) return null;
    node = next;
    const action = solution.root.actions[first];
    story = action.kind === 'check' ? `${setup.villainName} checked.` : `${setup.villainName} bet ${(action as { amount: number }).amount}.`;
  }
  // The cleaned range can drop hands, so find the player's hand again.
  const hero = hand.players.find(p => p.id === heroId)!;
  const heroIndex = solution.spot.ranges[setup.seat].findIndex(h => sameCards(h.cards, hero.holeCards));
  if (heroIndex < 0) return null;

  return {
    street,
    question: questionAt(solution, setup.seat, node, heroIndex, story),
    played: matchAction(node, setup.heroAction),
    villainName: setup.villainName,
    exactStacks: setup.exactStacks,
  };
}
