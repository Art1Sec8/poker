// Deals training drills off the main thread so the page stays smooth on phones.
import { DrillKind, generateDrill } from './drills';

self.onmessage = (e: MessageEvent<{ id: number; kind: DrillKind }>) => {
  self.postMessage({ id: e.data.id, drill: generateDrill(e.data.kind) });
};
