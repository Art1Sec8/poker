import { describe, expect, it } from 'vitest';
import { AVATAR_COUNT, freeAvatars, validAvatar } from '../avatars';

describe('avatars', () => {
  it('accepts only real avatar ids', () => {
    expect(validAvatar(0)).toBe(0);
    expect(validAvatar(AVATAR_COUNT - 1)).toBe(AVATAR_COUNT - 1);
    for (const bad of [-1, AVATAR_COUNT, 1.5, '3', null, undefined, NaN]) {
      expect(validAvatar(bad)).toBeUndefined();
    }
  });

  it('hands out distinct avatars nobody has taken', () => {
    const taken = [1, 3, undefined];
    const free = freeAvatars(taken, 5);
    expect(free).toHaveLength(5);
    expect(new Set(free).size).toBe(5);
    for (const id of free) {
      expect(validAvatar(id)).toBe(id);
      expect(taken).not.toContain(id);
    }
  });

  it('still fills every seat when the table has more seats than avatars', () => {
    const everyone = Array.from({ length: AVATAR_COUNT }, (_, i) => i);
    expect(freeAvatars(everyone, 2)).toHaveLength(2);
  });
});
