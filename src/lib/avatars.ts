/** Twelve avatars, each a simple glyph with its own colour. Stored as an index. */
export const AVATARS = [
  { name: 'Crown', color: '#e9c98a' },
  { name: 'Bolt', color: '#5fe9d0' },
  { name: 'Moon', color: '#8fb4ff' },
  { name: 'Star', color: '#ffd166' },
  { name: 'Flame', color: '#ff8a5c' },
  { name: 'Gem', color: '#c7a6ff' },
  { name: 'Sun', color: '#ffb84d' },
  { name: 'Wave', color: '#5cc8ff' },
  { name: 'Peak', color: '#a8b8c8' },
  { name: 'Leaf', color: '#9fe870' },
  { name: 'Eye', color: '#ff9db0' },
  { name: 'Orbit', color: '#7ee0ff' },
] as const;

/** Names for AI seats. */
export const AI_NAMES = ['Ace', 'Blaze', 'Cleo', 'Dex', 'Echo'];

export const AVATAR_COUNT = AVATARS.length;
const KEY = 'poker-avatar';

export function validAvatar(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < AVATAR_COUNT ? value : undefined;
}

/** The first `count` avatars nobody at the table is using yet. */
export function freeAvatars(taken: (number | undefined)[], count: number): number[] {
  const used = new Set(taken);
  const free: number[] = [];
  // Step by 5 (coprime with 12) so neighbours get clearly different glyphs.
  for (let i = 0; free.length < count && i < AVATAR_COUNT * 2; i++) {
    const id = (i * 5 + 3) % AVATAR_COUNT;
    if (i >= AVATAR_COUNT || !used.has(id)) { free.push(id); used.add(id); }
  }
  return free;
}

export function loadAvatar(): number {
  try {
    const saved = validAvatar(Number(localStorage.getItem(KEY) ?? 'x'));
    if (saved !== undefined) return saved;
  } catch { /* storage unavailable */ }
  return 1;
}

export function saveAvatar(avatar: number): void {
  try { localStorage.setItem(KEY, String(avatar)); } catch { /* ignore */ }
}
