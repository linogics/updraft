import type { Flight } from '@linogics/updraft-analysis/domain/model';
import { describe, expect, it } from 'vitest';

import type { PublicFlight } from '../sync/api/http';
import { NotPublic, publishBlocked, resolvePublicIds } from './publish';
import { AmbiguousPublicFlight, trackKm } from './scene';

const flight: Flight = {
  id: 'local',
  sourceName: '',
  pilot: 'Pia',
  glider: null,
  site: null,
  date: '2026-07-15',
  fixes: [
    { t: Date.UTC(2026, 6, 15, 10), lat: 46, lon: 8, alt: 1 },
    { t: Date.UTC(2026, 6, 15, 11), lat: 46.1, lon: 8, alt: 1 }
  ]
};
const hit: PublicFlight = {
  id: 'pub',
  summary: null,
  takeoffTime: Date.UTC(2026, 6, 15, 10, 1),
  takeoff: { lat: 46, lon: 8 },
  landing: { lat: 46.1, lon: 8 },
  distanceKm: trackKm(flight.fixes),
  gliderClass: '',
  hasTrack: true,
  pilotId: '',
  pilotName: '',
  site: ''
};

describe('publishBlocked', () => {
  it('blocks a read-only studio and links that name another source', () => {
    expect(publishBlocked(false, new URLSearchParams('f=a'))).toBe(false);
    expect(publishBlocked(true, new URLSearchParams())).toBe(true);
    for (const q of ['server=https://x.test', 'scene=abcd1234', 'public=p1']) {
      expect(publishBlocked(false, new URLSearchParams(q))).toBe(true);
    }
  });
});

describe('resolvePublicIds', () => {
  it('searches the track box in the month and year of the flight', async () => {
    const seen: unknown[] = [];
    const ids = await resolvePublicIds([flight], async (filter) => {
      seen.push(filter);
      return { flights: [hit], next: '' };
    });
    expect(ids.get('local')).toBe('pub');
    expect(seen[0]).toMatchObject({ months: [7], yearFrom: 2026, yearTo: 2026, takeoff: { south: 46, north: 46.1 } });
  });

  it('throws NotPublic when nothing matches', async () => {
    await expect(resolvePublicIds([flight], async () => ({ flights: [], next: '' }))).rejects.toBeInstanceOf(NotPublic);
  });

  it('throws when two flights match', async () => {
    await expect(
      resolvePublicIds([flight], async () => ({ flights: [hit, { ...hit, id: 'dup' }], next: '' }))
    ).rejects.toBeInstanceOf(AmbiguousPublicFlight);
  });
});
