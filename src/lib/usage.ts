// Private usage stats. Events go only to this app's own server (see
// /api/usage), carry no names, cards or chat, and are dropped when the server
// has stats switched off.

const DEVICE_KEY = 'poker-device';
const OFF_KEY = 'poker-usage-off';

interface Pending { kind: 'view' | 'event' | 'error'; path: string; name: string; value: number; device: string }

let queue: Pending[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

function device(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = Math.random().toString(36).slice(2, 12);
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return '';
  }
}

function isOff(): boolean {
  try { return sessionStorage.getItem(OFF_KEY) === '1'; } catch { return false; }
}

function flush(): void {
  timer = null;
  if (queue.length === 0 || isOff()) { queue = []; return; }
  const body = JSON.stringify({ events: queue.splice(0, 20) });
  fetch('/api/usage', { method: 'POST', body, keepalive: true, headers: { 'content-type': 'application/json' } })
    .then(res => {
      // Stats are switched off on this server: stop sending for this visit.
      if (res.status === 404) { try { sessionStorage.setItem(OFF_KEY, '1'); } catch { /* ignore */ } }
    })
    .catch(() => { /* offline: drop it */ });
}

export function track(kind: Pending['kind'], name = '', value = 0): void {
  if (typeof window === 'undefined' || isOff()) return;
  queue.push({ kind, path: window.location.pathname, name, value, device: device() });
  if (!timer) timer = setTimeout(flush, 1500);
}

/** Send anything still queued, e.g. when the page is being hidden. */
export function flushUsage(): void {
  if (timer) clearTimeout(timer);
  flush();
}
