// Solves spots off the main thread so the page stays smooth on phones.
import { reviewStreet, type PlayedHand } from './solver-review';
import { generateTrainerSpot, type SolverStreet } from './solver-trainer';
import type { GameVariant } from './types';

export type SolverRequest =
  | { id: number; variant: GameVariant; street?: SolverStreet }
  | { id: number; review: { hand: PlayedHand; heroId: number; street: SolverStreet } };

self.onmessage = (e: MessageEvent<SolverRequest>) => {
  const request = e.data;
  if ('review' in request) {
    const { hand, heroId, street } = request.review;
    self.postMessage({ id: request.id, review: reviewStreet(hand, heroId, street) });
  } else {
    self.postMessage({ id: request.id, spot: generateTrainerSpot(request.variant, Math.random, request.street ?? 'river') });
  }
};
