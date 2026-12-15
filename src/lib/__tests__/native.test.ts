import { describe, expect, it } from 'vitest';
import { normalizeServerUrl } from '../native';

describe('normalizeServerUrl', () => {
  it('adds https to a public name and strips the path', () => {
    expect(normalizeServerUrl(' mini.tail1234.ts.net/ ')).toBe('https://mini.tail1234.ts.net');
    expect(normalizeServerUrl('https://mini.tail1234.ts.net/multiplayer?room=ABC')).toBe('https://mini.tail1234.ts.net');
  });

  it('uses http for home-network names and addresses', () => {
    expect(normalizeServerUrl('192.168.1.107:3300')).toBe('http://192.168.1.107:3300');
    expect(normalizeServerUrl('My-Mac.local:3300')).toBe('http://my-mac.local:3300');
    expect(normalizeServerUrl('localhost:3000')).toBe('http://localhost:3000');
  });

  it('keeps an explicit scheme and rejects junk', () => {
    expect(normalizeServerUrl('http://example.com:8080')).toBe('http://example.com:8080');
    expect(normalizeServerUrl('')).toBe('');
    expect(normalizeServerUrl('ftp://example.com')).toBe('');
    expect(normalizeServerUrl('javascript:alert(1)')).toBe('');
  });
});
