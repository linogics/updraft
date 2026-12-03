import { Code } from '@connectrpc/connect';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError, type Item, type ItemWrite } from './api/http';
import { PrefsSync } from './prefs';

/** One item on a fake server and a fake device. */
function setup(initial: Item | null = null, values: Record<string, unknown> = { units: 'a', altRef: 'msl' }) {
  let item = initial;
  let seq = initial ? Number(initial.version) : 0;
  const state = { ...values };
  const api = {
    getItem: vi.fn(async () => item),
    putItem: vi.fn(async (_c: string, id: string, w: ItemWrite, version: string | null) => {
      if ((version ?? null) !== (item?.version ?? null)) return { ok: false as const, item: item! };
      item = { id, version: String(++seq), deleted: false, data: w.data, times: w.times };
      return { ok: true as const, item };
    })
  };
  const local = {
    read: () => ({ ...state }),
    apply: vi.fn((k: string, v: unknown) => void (state[k] = v))
  };
  return { api, local, state, server: () => item, put: (i: Item) => (item = i) };
}

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v)
  });
});

describe('PrefsSync', () => {
  it('writes the prefs when the server has none', async () => {
    const s = setup();

    await new PrefsSync(s.api, s.local).sync();

    expect(s.server()?.data).toEqual({ units: 'a', altRef: 'msl' });
  });

  it('applies a newer server value and keeps a newer local one', async () => {
    const s = setup({
      id: 'account',
      version: '1',
      deleted: false,
      data: { units: 'b', altRef: 'agl' },
      times: { units: 5 }
    });
    vi.spyOn(Date, 'now').mockReturnValue(100);
    const prefs = new PrefsSync(s.api, s.local, 0);
    s.state.altRef = 'agl2';
    prefs.changed();

    await prefs.sync();

    expect(s.state.units).toBe('b');
    expect(s.server()?.data).toMatchObject({ units: 'b', altRef: 'agl2' });
    expect(s.server()?.times).toMatchObject({ units: 5, altRef: 100 });
  });

  it('takes the server item on a conflict and writes again', async () => {
    const s = setup({ id: 'account', version: '1', deleted: false, data: { units: 'a' }, times: { units: 1 } });
    const prefs = new PrefsSync(s.api, s.local, 0);
    s.state.altRef = 'agl';
    prefs.changed();
    s.api.getItem.mockImplementationOnce(async () => {
      const old = s.server();
      // Another device wrote between the read and the write.
      s.put({ id: 'account', version: '2', deleted: false, data: { units: 'c' }, times: { units: 9 } });
      return old;
    });

    await prefs.sync();

    expect(s.state.units).toBe('c');
    expect(s.server()?.data).toMatchObject({ units: 'c', altRef: 'agl' });
  });

  it('does not write what it only applied', async () => {
    const s = setup({
      id: 'account',
      version: '1',
      deleted: false,
      data: { units: 'b', altRef: 'msl' },
      times: { units: 5, altRef: 5 }
    });
    const prefs = new PrefsSync(s.api, s.local, 0);

    await prefs.sync();
    prefs.changed();

    expect(s.api.putItem).not.toHaveBeenCalled();
  });

  it('stops silently when the server cannot hold prefs', async () => {
    const s = setup();
    s.api.getItem.mockRejectedValueOnce(new ApiError('no', Code.InvalidArgument));
    const prefs = new PrefsSync(s.api, s.local);

    await expect(prefs.sync()).resolves.toBeUndefined();
    await prefs.sync();

    expect(s.api.getItem).toHaveBeenCalledTimes(1);
  });

  it('lets other errors through', async () => {
    const s = setup();
    s.api.getItem.mockRejectedValueOnce(new ApiError('down', Code.Unavailable));

    await expect(new PrefsSync(s.api, s.local).sync()).rejects.toThrow('down');
  });
});
