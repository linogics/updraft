import { afterEach, describe, expect, it, vi } from 'vitest';

import { loadAirspaces } from './tiles';

describe('loadAirspaces cache', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('loads each tile once, also while the first load is still running, and retries a failed tile', async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetch);
    const box: [number, number, number, number] = [8, 46, 8.1, 46.1];
    await Promise.all([loadAirspaces(box, 'k'), loadAirspaces(box, 'k')]);
    const once = fetch.mock.calls.length;
    expect(once).toBeGreaterThan(0);
    await loadAirspaces(box, 'k');
    expect(fetch).toHaveBeenCalledTimes(once);

    // Another key is another cache entry.
    await loadAirspaces(box, 'other');
    expect(fetch).toHaveBeenCalledTimes(once * 2);

    fetch.mockImplementation(async () => new Response(null, { status: 500 }));
    const failBox: [number, number, number, number] = [10, 46, 10.1, 46.1];
    await expect(loadAirspaces(failBox, 'k')).rejects.toThrow('HTTP 500');
    fetch.mockImplementation(async () => new Response(null, { status: 204 }));
    await expect(loadAirspaces(failBox, 'k')).resolves.toEqual([]);
  });
});
