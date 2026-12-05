import { describe, expect, it } from 'vitest';

import { railSync } from './railSync';

const NOW = 1_000_000_000;
const base = { signedIn: true, status: 'idle', lastSyncAt: null, now: NOW, locale: 'en' } as const;

describe('railSync', () => {
  it('is local without a session', () => {
    expect(railSync({ ...base, signedIn: false }).kind).toBe('local');
  });

  it('maps the engine states', () => {
    expect(railSync({ ...base, status: 'syncing' }).kind).toBe('syncing');
    expect(railSync({ ...base, status: 'offline' }).kind).toBe('offline');
    expect(railSync({ ...base, status: 'error' }).kind).toBe('error');
  });

  it('waits when signed in but never synced', () => {
    expect(railSync(base).kind).toBe('waiting');
    expect(railSync({ ...base, status: undefined }).kind).toBe('waiting');
  });

  it('gives a long and a short relative time once synced', () => {
    const r = railSync({ ...base, lastSyncAt: NOW - 2 * 60_000 });
    expect(r.kind).toBe('synced');
    expect(r.ago).toMatch(/2 min/);
    expect(r.short).toBe('2m');
  });

  it('says now for a fresh sync and uses hours and days later', () => {
    expect(railSync({ ...base, lastSyncAt: NOW - 5_000 }).ago).toBe('now');
    expect(railSync({ ...base, lastSyncAt: NOW - 3 * 3_600_000 }).short).toBe('3h');
    expect(railSync({ ...base, lastSyncAt: NOW - 2 * 86_400_000 }).short).toBe('2d');
  });
});
