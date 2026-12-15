/**
 * The iPhone app bundles the pages, so there is no server behind the page.
 * The family table then needs to be told where the poker server lives.
 */
const KEY = 'poker-server-url';

interface CapacitorWindow { Capacitor?: { isNativePlatform?: () => boolean } }

/** True inside the iPhone app, false in a browser. */
export function isNativeApp(): boolean {
  if (typeof window === 'undefined') return false;
  return (window as unknown as CapacitorWindow).Capacitor?.isNativePlatform?.() === true;
}

/** Tidy a typed address into an origin: "mini.ts.net/" becomes "https://mini.ts.net". */
export function normalizeServerUrl(input: string): string {
  const text = input.trim();
  if (!text) return '';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) && !/^https?:\/\//i.test(text)) return '';
  // A bare name or address gets http on a home network name, https otherwise.
  const local = /^(localhost|[\d.]+|[^/]*\.local)(:\d+)?(\/|$)/i.test(text);
  const withScheme = /^https?:\/\//i.test(text) ? text : `${local ? 'http' : 'https'}://${text}`;
  try {
    const url = new URL(withScheme);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : '';
  } catch {
    return '';
  }
}

/** The saved family server, or the one built into the app. Empty when none is set. */
export function serverUrl(): string {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) return saved;
  } catch { /* storage unavailable */ }
  return normalizeServerUrl(process.env.NEXT_PUBLIC_SERVER_URL ?? '');
}

export function saveServerUrl(input: string): string {
  const url = normalizeServerUrl(input);
  try {
    if (url) localStorage.setItem(KEY, url);
    else localStorage.removeItem(KEY);
  } catch { /* storage unavailable */ }
  return url;
}

/** Where the socket connects: the page's own server in a browser, the family server in the app. */
export function socketOrigin(): string {
  return isNativeApp() ? serverUrl() : window.location.origin;
}
