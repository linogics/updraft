import 'fake-indexeddb/auto';

import type { Flight } from '@linogics/updraft-analysis/domain/model';
import { chain, straight } from '@linogics/updraft-analysis/domain/testing/tracks';
import { describe, expect, it, vi } from 'vitest';

import { IndexedDbFlightRepository } from '../storage/indexeddb';
import { isFlight } from '../storage/validate';
import { connect, newServer } from '../sync/testing';
import { setVisibility, shareFlight, visibilityOf } from './share';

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

describe('setVisibility', () => {
  it('moves a flight between private, club and public and syncs the field', async () => {
    const repo = await setup();
    const deps = { repo, ground: async () => undefined };
    const level = async () => visibilityOf((await repo.summary('f'))!);

    expect(await level()).toBe('private');

    await setVisibility('f', 'public', ['c1'], deps);
    const pub = await repo.summary('f');
    expect(pub).toMatchObject({ visibility: 'public' });
    expect(pub?.club).toMatchObject({ v: 1, pilot: 'P' });
    expect(await level()).toBe('public');
    expect((await repo.getMeta('flights', 'f'))?.times).toHaveProperty('visibility');

    await setVisibility('f', 'club', ['c1'], deps);
    expect(await level()).toBe('club');
    expect((await repo.summary('f'))?.clubs).toEqual(['c1']);
    expect(await repo.summary('f')).not.toHaveProperty('visibility');

    await setVisibility('f', 'public', ['c1'], deps);
    await shareFlight('f', [], deps);
    expect((await repo.summary('f'))?.club).toBeDefined();

    await setVisibility('f', 'private', [], deps);
    const off = await repo.summary('f');
    expect(await level()).toBe('private');
    expect(off && 'club' in off).toBe(false);
  });

  it('keeps a public flight public when sharing with the clubs fails', async () => {
    const repo = await setup();
    const deps = { repo, ground: async () => undefined };
    await setVisibility('f', 'public', [], deps);

    const update = repo.updateMeta.bind(repo);
    vi.spyOn(repo, 'updateMeta').mockImplementation((id, patch) =>
      patch.clubs ? Promise.reject(new Error('offline')) : update(id, patch)
    );
    await expect(setVisibility('f', 'club', ['c1'], deps)).rejects.toThrow('offline');
    expect(visibilityOf((await repo.summary('f'))!)).toBe('public');
  });

  it('does not change a flight that has no track to summarize', async () => {
    const repo = await setup();
    await expect(setVisibility('missing', 'public', [], { repo })).rejects.toThrow('not found');
    await expect(
      setVisibility('f', 'public', [], {
        repo,
        ground: async () => {
          throw new Error('no ground');
        }
      })
    ).rejects.toThrow('no ground');
    expect(visibilityOf((await repo.summary('f'))!)).toBe('private');
  });

  it('drops public and clubs together when going private', async () => {
    const repo = await setup();
    const deps = { repo, ground: async () => undefined };
    await setVisibility('f', 'club', ['c1'], deps);
    await setVisibility('f', 'public', ['c1'], deps);
    expect(visibilityOf((await repo.summary('f'))!)).toBe('public');
    await setVisibility('f', 'private', [], deps);
    const s = await repo.summary('f');
    expect(visibilityOf(s!)).toBe('private');
    expect(s?.clubs).toEqual([]);
  });
});
