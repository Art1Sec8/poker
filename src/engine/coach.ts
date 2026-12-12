import { ActionType, Card, GameState, GameVariant, Street } from './types';
import { evaluateHand } from './hand-evaluator';
import { evaluatePloHand } from './plo-evaluator';
import { evaluatePreflopStrength } from './preflop';
import { getAmountToCall } from './betting';

/**
 * The maths coach. It needs no API key: it estimates hero's equity against the
 * hands opponents are likely to hold, compares that with the price on offer,
 * and grades the decision. Opponents' real cards are never used, so a verdict
 * only reflects what hero could have known at the time.
 */

export interface DecisionSpot {
  variant: GameVariant;
  street: Street;
  hero: Card[];
  board: Card[];
  /** Chips already in the middle, including bets made on this street. */
  pot: number;
  toCall: number;
  /** Opponents still in the hand. */
  opponents: number;
  /** How many of them have bet or raised on this street. */
  aggressors: number;
}

export interface SpotRead {
  /** Hero's share of the pot against the opponents' likely hands, 0 to 1. */
  equity: number;
  /** Equity needed to break even on a call. 0 when there is nothing to call. */
  needed: number;
  /** An equal share of the pot: 1 / number of players. */
  fair: number;
  /** Preflop only: where hero's hand ranks among starting hands. */
  tier?: PreflopTier;
}

export type PreflopTier = 'premium' | 'strong' | 'playable' | 'weak';
export type Advice = 'fold' | 'check' | 'call' | 'bet' | 'raise';
export type Grade = 'good' | 'ok' | 'mistake';
export type LeakKind = 'loose' | 'tight' | 'missed-value' | 'passive';

export interface Verdict {
  grade: Grade;
  leak?: LeakKind;
  /** Short label, e.g. "Called without the price". */
  title: string;
  /** One or two sentences with the numbers behind the verdict. */
  detail: string;
  /** Average chips given up by this decision, when the maths can price it. */
  cost: number;
  suggested: Advice;
  street: Street;
  /** What hero did, e.g. "Call $40". */
  action: string;
  equity: number;
  needed: number;
}

type Rng = () => number;

/** The spot the player to act is facing. Call this before applying their action. */
export function spotFromState(state: GameState): DecisionSpot {
  const hero = state.players[state.currentPlayerIndex];
  const others = state.players.filter(p => p.isActive && p.id !== hero.id);
  const aggressors = new Set(
    state.actionHistory
      .filter(a => a.street === state.street && a.playerId !== hero.id && (a.type === 'bet' || a.type === 'raise' || a.type === 'allin'))
      .map(a => a.playerId),
  );
  // A short stack can only win what it can match from each player, so price the
  // call against that part of the pot and not against bets it cannot cover.
  const toCall = Math.min(getAmountToCall(state), hero.chips);
  const heroTotal = hero.totalBetThisHand + toCall;
  const contestable = state.players.reduce((sum, p) => sum + Math.min(p.totalBetThisHand, heroTotal), 0);
  return {
    variant: state.variant,
    street: state.street,
    hero: hero.holeCards,
    board: state.board,
    pot: Math.min(state.pot, contestable),
    toCall,
    opponents: others.length,
    aggressors: others.filter(p => aggressors.has(p.id)).length,
  };
}

// Cut-offs on evaluatePreflopStrength, set from its distribution over random
// hands: premium is roughly the top 12%, strong the top 30%, playable the top 60%.
const TIER_CUTS: Record<GameVariant, { premium: number; strong: number; playable: number }> = {
  plo: { premium: 0.484, strong: 0.384, playable: 0.308 },
  holdem: { premium: 0.597, strong: 0.467, playable: 0.35 },
};

export function preflopTier(hand: Card[], variant: GameVariant): PreflopTier {
  const s = evaluatePreflopStrength(hand, variant);
  const cuts = TIER_CUTS[variant];
  return s >= cuts.premium ? 'premium' : s >= cuts.strong ? 'strong' : s >= cuts.playable ? 'playable' : 'weak';
}

function rankOf(variant: GameVariant, hand: Card[], board: Card[]): number {
  return variant === 'plo' ? evaluatePloHand(hand, board).rank : evaluateHand([...hand, ...board]).rank;
}

/**
 * Estimate hero's equity by dealing out the rest of the hand many times.
 * An opponent who has not shown strength gets a random hand. One who has bet
 * or raised gets the strongest of a few random hands, which stands in for a
 * betting range without pretending to know their cards.
 */
export function readSpot(spot: DecisionSpot, samples = 400, rng: Rng = Math.random): SpotRead {
  const { variant, hero, board } = spot;
  const handSize = hero.length;
  const fair = 1 / (spot.opponents + 1);
  const needed = spot.toCall > 0 ? spot.toCall / (spot.pot + spot.toCall) : 0;
  const tier = spot.street === 'preflop' ? preflopTier(hero, variant) : undefined;
  if (spot.opponents === 0) return { equity: 1, needed, fair, tier };

  const used = new Set([...hero, ...board]);
  const deck: Card[] = [];
  for (let c = 0; c < 52; c++) if (!used.has(c)) deck.push(c);

  const runout = 5 - board.length;
  const aggressors = Math.min(spot.aggressors, spot.opponents);
  const passive = spot.opponents - aggressors;
  const spare = deck.length - runout - passive * handSize;
  const candidates = aggressors > 0 ? Math.max(1, Math.min(3, Math.floor(spare / (aggressors * handSize)))) : 1;
  const draw = runout + passive * handSize + aggressors * candidates * handSize;

  const strength = (hand: Card[]) =>
    board.length >= 3 ? -rankOf(variant, hand, board) : evaluatePreflopStrength(hand, variant);

  let share = 0;
  for (let n = 0; n < samples; n++) {
    for (let i = 0; i < draw; i++) {
      const j = i + Math.floor(rng() * (deck.length - i));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    let at = 0;
    const take = () => deck.slice(at, (at += handSize));
    const hands: Card[][] = [];
    for (let o = 0; o < spot.opponents; o++) {
      let best = take();
      if (o < aggressors) {
        let bestStrength = strength(best);
        for (let k = 1; k < candidates; k++) {
          const other = take();
          const s = strength(other);
          if (s > bestStrength) { best = other; bestStrength = s; }
        }
      }
      hands.push(best);
    }
    const full = [...board, ...deck.slice(at, at + runout)];
    const mine = rankOf(variant, hero, full);
    let winners = 1;
    let beaten = false;
    for (const h of hands) {
      const r = rankOf(variant, h, full);
      if (r < mine) { beaten = true; break; }
      if (r === mine) winners++;
    }
    if (!beaten) share += 1 / winners;
  }
  return { equity: share / samples, needed, fair, tier };
}

/** How far equity must clear the price before the coach calls a decision wrong. */
const MARGIN = 0.07;

/** Equity at which hero should be betting and raising for value. */
function valueLine(read: SpotRead): number {
  return Math.min(0.72, read.fair + 0.2);
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function advise(spot: DecisionSpot, read: SpotRead): { action: Advice; reason: string } {
  const facing = spot.toCall > 0;

  if (spot.street === 'preflop') {
    const tier = read.tier ?? 'weak';
    const raised = spot.aggressors > 0;
    if (raised) {
      if (tier === 'premium') return { action: 'raise', reason: 'A premium hand: re-raise for value.' };
      if (tier === 'strong') return { action: 'call', reason: 'Strong enough to see a flop against a raise.' };
      return { action: 'fold', reason: 'Not strong enough to continue against a raise.' };
    }
    if (tier === 'premium' || tier === 'strong') return { action: facing ? 'raise' : 'bet', reason: 'A hand worth raising.' };
    if (!facing) return { action: 'check', reason: 'See the flop for free.' };
    if (tier === 'playable') return { action: 'call', reason: 'Playable at this price.' };
    return { action: 'fold', reason: 'A weak starting hand: let it go.' };
  }

  if (facing) {
    if (read.equity >= valueLine(read)) return { action: 'raise', reason: `About ${pct(read.equity)} equity: raise for value.` };
    if (read.equity >= read.needed) return { action: 'call', reason: `About ${pct(read.equity)} equity; you need ${pct(read.needed)} to call.` };
    return { action: 'fold', reason: `About ${pct(read.equity)} equity; you need ${pct(read.needed)} to call.` };
  }
  if (read.equity >= valueLine(read)) return { action: 'bet', reason: `About ${pct(read.equity)} equity: bet for value.` };
  return { action: 'check', reason: `About ${pct(read.equity)} equity: not enough to bet for value.` };
}

function describeAction(type: ActionType, amount: number, toCall: number): string {
  const name = type === 'allin' ? 'All-in' : type[0].toUpperCase() + type.slice(1);
  const shown = type === 'call' ? toCall : amount;
  return shown > 0 && type !== 'fold' && type !== 'check' ? `${name} $${shown}` : name;
}

/** Grade what hero did in a spot. */
export function gradeDecision(spot: DecisionSpot, read: SpotRead, action: { type: ActionType; amount: number }): Verdict {
  const { equity, needed } = read;
  const suggested = advise(spot, read).action;
  const base = { suggested, street: spot.street, action: describeAction(action.type, action.amount, spot.toCall), equity, needed, cost: 0 };
  const win = spot.pot + spot.toCall;
  // Going all-in for no more than the bet is a call: it cannot make anyone fold.
  if (action.type === 'allin' && spot.toCall > 0 && action.amount <= spot.toCall) {
    action = { type: 'call', amount: action.amount };
  }
  const aggressive = action.type === 'bet' || action.type === 'raise' || action.type === 'allin';
  const verdict = (grade: Grade, title: string, detail: string, leak?: LeakKind, cost = 0): Verdict =>
    ({ ...base, grade, title, detail, leak, cost: Math.max(0, Math.round(cost)) });

  if (action.type === 'fold' && spot.toCall === 0) {
    return verdict('mistake', 'Folded for free', 'There was nothing to call. Checking costs nothing and keeps you in the hand.', 'tight', equity * spot.pot);
  }

  if (spot.street === 'preflop') {
    const tier = read.tier ?? 'weak';
    const raised = spot.aggressors > 0;
    const hand = `a ${tier} starting hand`;
    if (action.type === 'fold') {
      if (tier === 'premium') return verdict('mistake', 'Folded a premium hand', 'This is in roughly the top 12% of starting hands. It plays well even against a raise.', 'tight');
      if (tier === 'strong' && !raised) return verdict('mistake', 'Folded a hand worth raising', 'This is in roughly the top 30% of starting hands and nobody had raised.', 'tight');
      if (suggested === 'fold') return verdict('good', 'Good fold', `You had ${hand}${raised ? ' facing a raise' : ''}. Folding saves chips.`);
      return verdict('ok', 'Tight fold', `You had ${hand}. Folding is safe, though it was playable at this price.`);
    }
    if (action.type === 'check') {
      if (tier === 'premium' || tier === 'strong') return verdict('ok', 'Could have raised', `You had ${hand}. Raising builds a pot while you are likely ahead.`, 'missed-value');
      return verdict('good', 'Free flop', 'Nothing to call, so seeing the flop costs nothing.');
    }
    if (suggested === 'fold') {
      return verdict('mistake', raised ? 'Too weak against a raise' : 'Played a weak hand',
        `You had ${hand}${raised ? ' and someone had raised' : ''}. Hands like this make second-best hands that lose big pots.`, 'loose');
    }
    if (action.type === 'call' && suggested === 'raise') {
      return verdict('ok', 'Could have raised', `You had ${hand}. Calling is fine, but raising gets more chips in while you are ahead.`, 'passive');
    }
    if (aggressive && suggested === 'call') return verdict('ok', 'Ambitious raise', `You had ${hand}. Calling was enough here; save re-raises for premium hands.`);
    return verdict('good', aggressive ? 'Good raise' : 'Good call', `You had ${hand}.`);
  }

  const price = `You had about ${pct(equity)} equity and needed ${pct(needed)} to call $${spot.toCall} into $${spot.pot}.`;

  if (action.type === 'fold') {
    if (equity > needed + MARGIN) return verdict('mistake', 'Folded with the price', `${price} Calling made money on average.`, 'tight', equity * win - spot.toCall);
    if (equity > needed - MARGIN) return verdict('ok', 'Close fold', `${price} Either choice was reasonable.`);
    return verdict('good', 'Good fold', price);
  }

  if (action.type === 'call') {
    if (equity < needed - MARGIN) {
      const river = spot.street === 'river' ? '' : ' Future bets can make up some of that, but only when you are drawing to the nuts.';
      return verdict('mistake', 'Called without the price', `${price}${river}`, 'loose', spot.toCall - equity * win);
    }
    if (equity >= valueLine(read)) return verdict('ok', 'Could have raised', `You had about ${pct(equity)} equity. Calling is fine, but a raise wins more when you are this far ahead.`, 'passive');
    if (equity < needed + MARGIN) return verdict('ok', 'Close call', `${price} Either choice was reasonable.`);
    return verdict('good', 'Good call', price);
  }

  if (action.type === 'check') {
    if (equity >= valueLine(read)) return verdict('ok', 'Missed value', `You had about ${pct(equity)} equity against ${spot.opponents === 1 ? 'one opponent' : `${spot.opponents} opponents`}. Betting gets paid by worse hands and charges draws.`, 'missed-value');
    return verdict('good', 'Good check', `You had about ${pct(equity)} equity: not enough to bet for value.`);
  }

  // Bet, raise or all-in.
  if (equity >= read.fair) return verdict('good', action.type === 'bet' ? 'Good bet' : 'Good raise', `You had about ${pct(equity)} equity, more than your ${pct(read.fair)} share of the pot.`);
  if (spot.toCall > 0 && equity < needed - MARGIN) {
    return verdict('ok', 'Raised as a bluff', `You had about ${pct(equity)} equity, so this only works when everyone folds. Pick spots where you hold cards that block their strong hands.`);
  }
  return verdict('ok', 'Thin bet', `You had about ${pct(equity)} equity, less than your ${pct(read.fair)} share of the pot. This works as a bluff, not for value.`);
}

export const LEAK_INFO: Record<LeakKind, { name: string; fix: string; drill: 'price' | 'equity' | 'nuts' | 'preflop' }> = {
  loose: { name: 'Calling too much', fix: 'You put chips in without the odds. Count your outs and compare them with the price.', drill: 'price' },
  tight: { name: 'Folding too much', fix: 'You give up hands that had the odds to continue. Check the price before you fold.', drill: 'price' },
  'missed-value': { name: 'Missing value', fix: 'You check hands that are well ahead. Bet them so worse hands pay.', drill: 'equity' },
  passive: { name: 'Calling when you should raise', fix: 'You just call with hands strong enough to raise.', drill: 'equity' },
};

export interface LeakTotals {
  decisions: number;
  mistakes: number;
  cost: number;
  leaks: Record<LeakKind, { count: number; cost: number }>;
}

export function emptyLeakTotals(): LeakTotals {
  return {
    decisions: 0, mistakes: 0, cost: 0,
    leaks: {
      loose: { count: 0, cost: 0 }, tight: { count: 0, cost: 0 },
      'missed-value': { count: 0, cost: 0 }, passive: { count: 0, cost: 0 },
    },
  };
}

export function addVerdict(totals: LeakTotals, v: Verdict): LeakTotals {
  const next: LeakTotals = { ...totals, leaks: { ...totals.leaks }, decisions: totals.decisions + 1 };
  if (v.grade === 'mistake') { next.mistakes++; next.cost += v.cost; }
  if (v.leak) next.leaks[v.leak] = { count: totals.leaks[v.leak].count + 1, cost: totals.leaks[v.leak].cost + v.cost };
  return next;
}

/** The leak that shows up most, once there are enough decisions to judge. */
export function biggestLeak(totals: LeakTotals, minDecisions = 12): LeakKind | null {
  if (totals.decisions < minDecisions) return null;
  let worst: LeakKind | null = null;
  for (const kind of Object.keys(totals.leaks) as LeakKind[]) {
    const l = totals.leaks[kind];
    if (l.count < 2) continue;
    if (!worst || l.cost > totals.leaks[worst].cost || (l.cost === totals.leaks[worst].cost && l.count > totals.leaks[worst].count)) worst = kind;
  }
  return worst;
}
