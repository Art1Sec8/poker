import { Card } from './types';
import { cardRank, cardToDisplay } from './card';
import { evaluateHand } from './hand-evaluator';
import { evaluatePloHand } from './plo-evaluator';
import { describePloStart } from './plo-start';

/**
 * Omaha training drills. Every spot is dealt at random and graded with real
 * maths from the hand evaluator, so there is no fixed answer key to memorise.
 */

export type DrillKind = 'nuts' | 'outs' | 'equity' | 'price' | 'preflop';

export const DRILL_KINDS: DrillKind[] = ['nuts', 'outs', 'equity', 'price', 'preflop'];

export interface Drill {
  /** 'review' is a spot replayed from the player's own hands. */
  kind: DrillKind | 'review';
  prompt: string;
  hero: Card[];
  /** A second hand shown face up (the opponent, or "Hand B"). */
  villain?: Card[];
  board: Card[];
  /** Pot and bet, for the price drill. */
  pot?: number;
  bet?: number;
  options: string[];
  /** Index into `options`. */
  answer: number;
  /** The number that settles it, e.g. "You have 38% equity". */
  headline: string;
  explanation: string;
  /** Cards worth showing with the answer: river outs, or the hand that makes the nuts. */
  reveal?: { label: string; cards: Card[] };
}

type Rng = () => number;

export function cardText(card: Card): string {
  const d = cardToDisplay(card);
  return d.rank + d.suitSymbol;
}

function pick<T>(items: T[], rng: Rng): T {
  return items[Math.floor(rng() * items.length)];
}

/** Deal `n` random cards that are not in `used`, and mark them used. */
function deal(n: number, used: Set<Card>, rng: Rng): Card[] {
  const out: Card[] = [];
  while (out.length < n) {
    const c = Math.floor(rng() * 52);
    if (!used.has(c)) { used.add(c); out.push(c); }
  }
  return out;
}

function unseen(...known: Card[][]): Card[] {
  const used = new Set(known.flat());
  const out: Card[] = [];
  for (let c = 0; c < 52; c++) if (!used.has(c)) out.push(c);
  return out;
}

function boardTriples(board: Card[]): Card[][] {
  const out: Card[][] = [];
  for (let i = 0; i < board.length; i++)
    for (let j = i + 1; j < board.length; j++)
      for (let k = j + 1; k < board.length; k++) out.push([board[i], board[j], board[k]]);
  return out;
}

interface TwoCardHand {
  cards: [Card, Card];
  rank: number;
  description: string;
  /**
   * Hands a player would call the same hand: kickers are ignored, and flushes
   * are told apart by the highest flush card in the hole ("nut flush", "second-nut flush").
   */
  name: string;
}

/** The best hand each possible pair of hole cards makes with exactly three board cards. */
function twoCardHands(board: Card[], live: Card[]): TwoCardHand[] {
  const triples = boardTriples(board);
  const out: TwoCardHand[] = [];
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      let best = Infinity;
      let description = '';
      let flush = false;
      for (const t of triples) {
        const r = evaluateHand([live[i], live[j], t[0], t[1], t[2]]);
        if (r.rank < best) { best = r.rank; description = r.description; flush = r.category === 'flush'; }
      }
      const name = flush ? `flush:${Math.max(cardRank(live[i]), cardRank(live[j]))}` : description;
      out.push({ cards: [live[i], live[j]], rank: best, description, name });
    }
  }
  return out;
}

export interface NutStanding {
  /** How many different better hands an opponent could hold, ignoring kickers. 0 means the nuts. */
  betterHands: number;
  heroDescription: string;
  /** The best hand an opponent can still make, with hole cards that make it. */
  best: TwoCardHand;
  /** True when a better hand exists on this board but hero holds the cards it needs. */
  nutsByBlocker: boolean;
}

/** Where hero's hand stands against everything an opponent could be holding. */
export function nutStanding(hero: Card[], board: Card[]): NutStanding {
  const mine = twoCardHands(board, hero).reduce((a, b) => (b.rank < a.rank ? b : a));
  const theirs = twoCardHands(board, unseen(board, hero));
  const better = new Set<string>();
  let best = theirs[0];
  for (const h of theirs) {
    if (h.rank < mine.rank) better.add(h.name);
    if (h.rank < best.rank) best = h;
  }
  let nutsByBlocker = false;
  if (better.size === 0) {
    const absolute = twoCardHands(board, unseen(board)).reduce((a, b) => (b.rank < a.rank ? b : a));
    nutsByBlocker = absolute.rank < mine.rank && absolute.name !== mine.name;
  }
  return { betterHands: better.size, heroDescription: mine.description, best, nutsByBlocker };
}

function nutsDrill(rng: Rng): Drill {
  const used = new Set<Card>();
  const board = deal(pick([3, 4, 4, 5, 5], rng), used, rng);

  // Aim for an even mix of nuts, second nuts and worse, then grade what was actually dealt.
  const all = twoCardHands(board, unseen(board));
  const names = [...new Set(all.sort((a, b) => a.rank - b.rank).map(h => h.name))];
  const tier = pick([0, 1, 2 + Math.floor(rng() * 4)], rng);
  const target = names[Math.min(tier, names.length - 1)];
  const seed = pick(all.filter(h => h.name === target), rng);
  seed.cards.forEach(c => used.add(c));
  const hero = [...seed.cards, ...deal(2, used, rng)].sort(() => rng() - 0.5);

  const s = nutStanding(hero, board);
  const answer = Math.min(s.betterHands, 2);
  const street = board.length === 3 ? 'flop' : board.length === 4 ? 'turn' : 'river';
  const nutCards = s.best.cards.map(cardText).join(' ');

  let explanation: string;
  if (s.betterHands === 0) {
    explanation = s.nutsByBlocker
      ? `Nothing an opponent can hold beats your ${s.heroDescription}. A stronger hand is possible on this board, but you hold the cards it needs.`
      : `Nothing an opponent can hold beats your ${s.heroDescription}.`;
  } else {
    const count = s.betterHands === 1 ? 'One hand beats you' : `${s.betterHands} different hands beat you`;
    explanation = `You have ${s.heroDescription}. ${count}. The nuts is ${s.best.description}, for example with ${nutCards}.`;
  }
  if (street !== 'river') explanation += ' That is the nuts right now; it can change on later streets.';

  return {
    kind: 'nuts',
    prompt: `On this ${street}, where does your hand stand?`,
    hero, board,
    options: ['The nuts', 'Second nuts', 'Third nuts or worse'],
    answer,
    headline: s.betterHands === 0 ? 'You have the nuts' : s.betterHands === 1 ? 'Second nuts' : `${s.betterHands} hands beat you`,
    explanation,
    reveal: s.betterHands > 0 ? { label: 'The nuts', cards: s.best.cards } : undefined,
  };
}

/** Hero's exact share of the pot against one known hand, over every possible runout. */
export function exactEquity(hero: Card[], villain: Card[], board: Card[]): number {
  const live = unseen(hero, villain, board);
  const need = 5 - board.length;
  let total = 0;
  let runouts = 0;
  const score = (full: Card[]) => {
    const a = evaluatePloHand(hero, full).rank;
    const b = evaluatePloHand(villain, full).rank;
    total += a < b ? 1 : a === b ? 0.5 : 0;
    runouts++;
  };
  if (need === 0) score(board);
  else if (need === 1) for (const c of live) score([...board, c]);
  else if (need === 2) {
    for (let i = 0; i < live.length; i++)
      for (let j = i + 1; j < live.length; j++) score([...board, live[i], live[j]]);
  } else throw new Error('exactEquity needs at least a flop');
  return total / runouts;
}

const EQUITY_CUTS = [0.35, 0.5, 0.65];

function equityDrill(rng: Rng): Drill {
  for (;;) {
    const used = new Set<Card>();
    const board = deal(3, used, rng);
    const hero = deal(4, used, rng);
    const villain = deal(4, used, rng);
    const eq = exactEquity(hero, villain, board);
    // Skip spots that sit right on a line between two answers.
    if (EQUITY_CUTS.some(cut => Math.abs(eq - cut) < 0.015)) continue;
    // Lopsided spots teach little; keep the ones where the answer takes some thought.
    if (eq < 0.2 || eq > 0.8) continue;

    const mine = evaluatePloHand(hero, board);
    const theirs = evaluatePloHand(villain, board);
    const pct = Math.round(eq * 100);
    const ahead = mine.rank < theirs.rank;
    let lesson = '';
    if (!ahead && eq > 0.5) lesson = ' You are behind right now but still the favourite: in Omaha a big draw is often worth more than a made hand.';
    else if (ahead && eq < 0.5) lesson = ' You are ahead right now but an underdog: their draws win more often than your hand holds up.';
    else if (ahead && eq < 0.65) lesson = ' You are ahead, but not by as much as it looks. Made hands are fragile on the flop in Omaha.';

    return {
      kind: 'equity',
      prompt: 'Both hands are face up on the flop. How often do you win?',
      hero, villain, board,
      options: ['Under 35%', '35 to 50%', '50 to 65%', 'Over 65%'],
      answer: EQUITY_CUTS.filter(cut => eq > cut).length,
      headline: `You win ${pct}%`,
      explanation: `You have ${mine.description}; they have ${theirs.description}. Counting all 820 possible turn and river cards, you win ${pct}% of the time.${lesson}`,
    };
  }
}

function priceDrill(rng: Rng): Drill {
  // Decide the answer first so calls and folds come up equally often.
  const wantCall = rng() < 0.5;
  for (;;) {
    const used = new Set<Card>();
    const board = deal(4, used, rng);
    const hero = deal(4, used, rng);
    const villain = deal(4, used, rng);
    if (evaluatePloHand(hero, board).rank <= evaluatePloHand(villain, board).rank) continue;

    const live = unseen(hero, villain, board);
    const outs: Card[] = [];
    let ties = 0;
    for (const c of live) {
      const a = evaluatePloHand(hero, [...board, c]).rank;
      const b = evaluatePloHand(villain, [...board, c]).rank;
      if (a < b) outs.push(c);
      else if (a === b) ties++;
    }
    // Split pots would make "outs" and equity disagree, so keep to spots without them.
    if (ties > 0) continue;
    if (outs.length < 4 || outs.length > 22) continue;
    const eq = outs.length / live.length;

    const pot = pick([40, 60, 80, 100, 120], rng);
    const bet = Math.max(5, Math.round((pot * pick([1 / 3, 1 / 2, 3 / 4, 1], rng)) / 5) * 5);
    const needed = bet / (pot + 2 * bet);
    if (Math.abs(eq - needed) < 0.04) continue;

    const call = eq > needed;
    if (call !== wantCall) continue;
    const eqPct = Math.round(eq * 100);
    const needPct = Math.round(needed * 100);
    return {
      kind: 'price',
      prompt: `They bet $${bet} into $${pot} on the turn. Their hand is face up so the maths is exact. Call or fold?`,
      hero, villain, board, pot, bet,
      options: ['Call', 'Fold'],
      answer: call ? 0 : 1,
      headline: `${outs.length} outs = ${eqPct}%, you need ${needPct}%`,
      explanation: `${outs.length} of the ${live.length} unseen cards win it for you, so you win about ${eqPct}% of the time. Calling $${bet} to win $${pot + bet} needs ${needPct}%. ${call ? 'You are getting the right price, so calling makes money.' : 'The price is too high, so calling loses money.'} This assumes no more betting on the river.`,
      reveal: { label: 'Your outs', cards: outs.sort((a, b) => b - a) },
    };
  }
}

/** True when no hand an opponent could hold beats hero. Stops at the first better hand it finds. */
function holdsNuts(hero: Card[], board: Card[]): boolean {
  const mine = evaluatePloHand(hero, board).rank;
  const live = unseen(hero, board);
  const triples = boardTriples(board);
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      for (const t of triples) {
        if (evaluateHand([live[i], live[j], t[0], t[1], t[2]]).rank < mine) return false;
      }
    }
  }
  return true;
}

/** How many river cards give hero the nuts. The Omaha habit: draw to the nuts, not to a hand. */
function outsDrill(rng: Rng): Drill {
  for (;;) {
    const used = new Set<Card>();
    const board = deal(4, used, rng);
    const hero = deal(4, used, rng);
    // Cheap screen first: only look closely at hands that are drawing to something.
    const suits = [0, 0, 0, 0];
    board.forEach(c => suits[c % 4]++);
    const flushDraw = suits.some((n, suit) => n === 2 && hero.filter(c => c % 4 === suit).length >= 2);
    const ranks = new Set([...board, ...hero].map(c => Math.floor(c / 4)));
    let run = 0;
    let bestRun = 0;
    for (let r = 0; r < 13; r++) { run = ranks.has(r) ? run + 1 : 0; bestRun = Math.max(bestRun, run); }
    if (!flushDraw && bestRun < 4) continue;
    if (holdsNuts(hero, board)) continue;

    const live = unseen(hero, board);
    const outs = live.filter(c => holdsNuts(hero, [...board, c]));
    if (outs.length < 2 || outs.length > 16) continue;

    const n = outs.length;
    const spread = [-5, -3, -2, 2, 3, 4, 6].sort(() => rng() - 0.5);
    const choices = new Set<number>([n]);
    for (const d of spread) {
      if (choices.size === 4) break;
      if (n + d >= 0) choices.add(n + d);
    }
    const options = [...choices].sort((a, b) => a - b);
    const pct = Math.round((n / live.length) * 100);
    return {
      kind: 'outs',
      prompt: 'One card to come. How many river cards give you the nuts?',
      hero, board,
      options: options.map(String),
      answer: options.indexOf(n),
      headline: `${n} nut outs`,
      explanation: `${n} of the ${live.length} unseen cards make your hand unbeatable, about ${pct}% of the time. In Omaha, cards that only improve you to a second-best hand are not real outs: they cost you the most when they hit.`,
      reveal: { label: 'Your nut outs', cards: outs.sort((a, b) => b - a) },
    };
  }
}

function preflopDrill(rng: Rng): Drill {
  const samples = 1500;
  for (;;) {
    const used = new Set<Card>();
    const a = deal(4, used, rng);
    const b = deal(4, used, rng);
    const live = unseen(a, b);
    let share = 0;
    for (let n = 0; n < samples; n++) {
      for (let i = 0; i < 5; i++) {
        const j = i + Math.floor(rng() * (live.length - i));
        [live[i], live[j]] = [live[j], live[i]];
      }
      const board = live.slice(0, 5);
      const ra = evaluatePloHand(a, board).rank;
      const rb = evaluatePloHand(b, board).rank;
      share += ra < rb ? 1 : ra === rb ? 0.5 : 0;
    }
    const eq = share / samples;
    // Only ask when the gap is well outside the sampling noise.
    if (Math.abs(eq - 0.5) < 0.045) continue;

    const pctA = Math.round(eq * 100);
    const better = eq > 0.5 ? 'A' : 'B';
    return {
      kind: 'preflop',
      prompt: 'Two Omaha hands go all-in before the flop. Which is the favourite?',
      hero: a, villain: b, board: [],
      options: ['Hand A', 'Hand B'],
      answer: eq > 0.5 ? 0 : 1,
      headline: `Hand ${better} wins about ${Math.max(pctA, 100 - pctA)}%`,
      explanation: `Hand A: ${describePloStart(a)}. Hand B: ${describePloStart(b)}. Over ${samples} random boards, Hand A won about ${pctA}% and Hand B about ${100 - pctA}%.${Math.abs(eq - 0.5) < 0.1 ? ' Omaha hands run much closer before the flop than Hold\u2019em hands do.' : ''}`,
    };
  }
}

export function generateDrill(kind: DrillKind, rng: Rng = Math.random): Drill {
  switch (kind) {
    case 'nuts': return nutsDrill(rng);
    case 'outs': return outsDrill(rng);
    case 'equity': return equityDrill(rng);
    case 'price': return priceDrill(rng);
    case 'preflop': return preflopDrill(rng);
  }
}

export type DrillStats = Record<DrillKind, { correct: number; total: number }>;

export function emptyDrillStats(): DrillStats {
  return { nuts: { correct: 0, total: 0 }, outs: { correct: 0, total: 0 }, equity: { correct: 0, total: 0 }, price: { correct: 0, total: 0 }, preflop: { correct: 0, total: 0 } };
}

/** The drill with the lowest accuracy once it has enough attempts to judge, else null. */
export function weakestDrill(stats: DrillStats, minAttempts = 5): DrillKind | null {
  let worst: DrillKind | null = null;
  let worstRate = 1;
  for (const kind of DRILL_KINDS) {
    const { correct, total } = stats[kind];
    if (total < minAttempts) continue;
    const rate = correct / total;
    if (rate < worstRate) { worstRate = rate; worst = kind; }
  }
  return worst;
}

/** Mixed practice: every drill comes up, the ones you miss most come up more. */
export function pickDrillKind(stats: DrillStats, rng: Rng = Math.random): DrillKind {
  const weights = DRILL_KINDS.map(kind => {
    const { correct, total } = stats[kind];
    return total < 5 ? 1.5 : 1 + 2 * (1 - correct / total);
  });
  let roll = rng() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < DRILL_KINDS.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return DRILL_KINDS[i];
  }
  return DRILL_KINDS[DRILL_KINDS.length - 1];
}
