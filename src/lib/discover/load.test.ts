import 'fake-indexeddb/auto';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { syncClient } from '../sync/client.svelte';
import { cleanFixes, discoverSource, MAX_PUBLIC_FIXES } from './load';

afterEach(() => vi.restoreAllMocks());

const fix = (t: number) => ({ t, lat: 46, lon: 8, alt: 1 });

describe('cleanFixes', () => {
  it('sorts, drops bad fixes and refuses an empty or endless track', () => {
    expect(cleanFixes([fix(2), { ...fix(1), lat: NaN }, fix(1)]).map((f) => f.t)).toEqual([1, 2]);
    expect(() => cleanFixes([{ ...fix(1), alt: Infinity }])).toThrow();
    expect(() => cleanFixes(Array.from({ length: MAX_PUBLIC_FIXES + 1 }, (_, i) => fix(i)))).toThrow();
  });
});

describe('discoverSource', () => {
  it('sends no token to a server named by a link', async () => {
    vi.spyOn(syncClient, 'init').mockResolvedValue();
    vi.spyOn(syncClient, 'config', 'get').mockReturnValue({ url: 'https://own.test' });
    const headers: Headers[] = [];
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (input: Request | string, init?: RequestInit) => {
      const req = new Request(input, init);
      headers.push(req.headers);
      urls.push(req.url);
      return new Response(null, { status: 404 });
    });

    const api = await discoverSource('https://other.test');
    await api.getScene('abcd1234').catch(() => {});
    vi.unstubAllGlobals();

    expect(urls[0]).toContain('https://other.test/');
    expect(headers[0].get('authorization')).toBeNull();
  });

  it('ignores a server address that is not valid', async () => {
    vi.spyOn(syncClient, 'init').mockResolvedValue();
    vi.spyOn(syncClient, 'discoverApi').mockReturnValue(null);
    await expect(discoverSource('http://evil.test')).rejects.toThrow();
  });
});
