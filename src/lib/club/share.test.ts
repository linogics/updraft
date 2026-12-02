import 'fake-indexeddb/auto';

import type { Flight } from '@linogics/updraft-analysis/domain/model';
import { chain, straight } from '@linogics/updraft-analysis/domain/testing/tracks';
import { describe, expect, it } from 'vitest';

import { IndexedDbFlightRepository } from '../storage/indexeddb';
import { isFlight } from '../storage/validate';
import { connect, newServer } from '../sync/testing';
import { shareFlight } from './share';

const flight: Flight = {
  id: 'f',
  sourceName: 'x.igc',
  pilot: 'P',
  glider: null,
  site: null,
  date: '2026-07-15',
  fixes: chain((f) => straight(f, { headingDeg: 90, speed: 10, climb: 0, duration: 60 }))
};

const setup = async () => {
  const repo = new IndexedDbFlightRepository(`db-${crypto.randomUUID()}`);
  connect(repo, newServer());
  await repo.save(flight);
  return repo;
};

describe('shareFlight', () => {
  it('stores the club stats, sends the change to the server and drops them again on unshare', async () => {
    const repo = await setup();

    await shareFlight('f', ['c1'], { repo, ground: async () => undefined });
    const shared = await repo.get('f');
    expect(shared?.clubs).toEqual(['c1']);
    expect(shared?.club).toMatchObject({ v: 1, pilot: 'P', durationS: 60 });
    expect(shared?.club?.maxAgl).toBeUndefined();
    expect(isFlight(shared)).toBe(true);
    expect((await repo.getMeta('flights', 'f'))?.times).toHaveProperty('clubs');

    await shareFlight('f', ['c1', 'c2'], { repo });
    expect((await repo.get('f'))?.clubs).toEqual(['c1', 'c2']);

    await shareFlight('f', [], { repo });
    const off = await repo.get('f');
    expect(off?.clubs).toEqual([]);
    expect(off && 'club' in off).toBe(false);
  });

  it('adds AGL when ground heights are available', async () => {
    const repo = await setup();

    await shareFlight('f', ['c1'], { repo, ground: async (fx) => Float32Array.from(fx, () => 1250) });

    expect((await repo.get('f'))?.club?.maxAgl).toBe(250);
  });

  it('throws for an unknown flight', async () => {
    await expect(shareFlight('nope', ['c1'], { repo: await setup() })).rejects.toThrow(/not found/);
  });
});
