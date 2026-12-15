// Solves river spots off the main thread so the page stays smooth on phones.
import { generateTrainerSpot } from './solver-trainer';
import type { GameVariant } from './types';

self.onmessage = (e: MessageEvent<{ id: number; variant: GameVariant }>) => {
  self.postMessage({ id: e.data.id, spot: generateTrainerSpot(e.data.variant) });
};
