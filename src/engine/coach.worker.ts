// Runs the maths coach off the main thread so the table never stutters.
import { DecisionSpot, readSpot } from './coach';

self.onmessage = (e: MessageEvent<{ id: number; spot: DecisionSpot }>) => {
  self.postMessage({ id: e.data.id, read: readSpot(e.data.spot) });
};
