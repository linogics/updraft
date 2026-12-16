import 'fake-indexeddb/auto';

import { DEFAULT_DESIGN, type GliderDesign } from '@linogics/updraft-glider/design';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { flightRepository } from '#lib/storage';

import { designs } from './designs.svelte';

const client = vi.hoisted(() => ({
  userId: 'me',
  capabilities: null as object | null,
  hasGliderDesign: true,
  getPilotDesigns: vi.fn()
}));
vi.mock('#lib/sync/client.svelte', () => ({ syncClient: client }));

const design: GliderDesign = { ...DEFAULT_DESIGN, pattern: 'stripes' };
const answer = () => new Map([['me', { design, revision: '3' }]]);

/** A cold start: nothing in memory, the server is not reachable and its capabilities are unknown. */
const coldStart = () => {
  designs.byOwner = {};
  client.capabilities = null;
  client.hasGliderDesign = false;
};

describe('the design cache', () => {
  beforeEach(async () => {
    await flightRepository.wipe();
    Object.assign(client, { userId: 'me', capabilities: {}, hasGliderDesign: true });
    client.getPilotDesigns.mockReset().mockResolvedValue(answer());
    designs.byOwner = {};
    await designs.refresh();
  });

  it('shows the stored design on a cold start offline', async () => {
    coldStart();
    await designs.refresh();

    expect(designs.byOwner).toEqual({ me: design });
  });

  it('forgets a design the server no longer has', async () => {
    client.getPilotDesigns.mockResolvedValue(new Map());
    await designs.refresh();
    expect(designs.byOwner).toEqual({});

    coldStart();
    await designs.refresh();
    expect(designs.byOwner).toEqual({});
  });

  it('keeps the shown design when the read fails', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    client.getPilotDesigns.mockRejectedValue(new Error('offline'));
    await designs.refresh();

    expect(designs.byOwner).toEqual({ me: design });
  });

  it('drops the cache when the server stops offering designs', async () => {
    client.hasGliderDesign = false;
    await designs.refresh();
    coldStart();
    await designs.refresh();

    expect(designs.byOwner).toEqual({});
  });

  it('does not show the designs of one account to the next', async () => {
    client.userId = 'other';
    client.getPilotDesigns.mockRejectedValue(new Error('offline'));
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    await designs.refresh();

    expect(designs.byOwner).toEqual({});
  });

  it('shows nothing when signed out, and a wipe clears the cache', async () => {
    client.userId = '';
    await designs.refresh();
    expect(designs.byOwner).toEqual({});

    await flightRepository.wipe();
    client.userId = 'me';
    coldStart();
    await designs.refresh();
    expect(designs.byOwner).toEqual({});
  });
});
