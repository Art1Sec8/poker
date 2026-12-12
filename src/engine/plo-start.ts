import { Card } from './types';
import { cardRank, cardSuit } from './card';

/** One-line read on an Omaha starting hand: suitedness, pairs, connectedness. */
export function describePloStart(cards: Card[]): string {
  const suits = [0, 0, 0, 0];
  const ranks = new Map<number, number>();
  for (const c of cards) {
    suits[cardSuit(c)]++;
    ranks.set(cardRank(c), (ranks.get(cardRank(c)) ?? 0) + 1);
  }
  const suited = suits.filter(n => n >= 2).length;
  const parts = [suited === 2 ? 'Double-suited' : suited === 1 ? 'Single-suited' : 'Rainbow'];
  const pairs = [...ranks.values()].filter(n => n === 2).length;
  if ([...ranks.values()].some(n => n >= 3)) parts.push('Trips in hand');
  else if (pairs === 2) parts.push('Double-paired');
  else if (pairs === 1) parts.push('Paired');
  const unique = [...ranks.keys()].sort((a, b) => a - b);
  if (unique.length === 4) {
    const span = unique[3] - unique[0];
    if (span === 3) parts.push('Rundown');
    else if (span === 4) parts.push('Gapped rundown');
  }
  return parts.join(' · ');
}
