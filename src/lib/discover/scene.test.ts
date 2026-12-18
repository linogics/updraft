import { describe, expect, it } from 'vitest';

import { DEFAULT_TRACKS } from '../domain/cameraPath';
import { DEFAULT_SCENE } from '../domain/scene';
import type { PublicFlight } from '../sync/api/http';
import {
  AmbiguousPublicFlight,
  buildSceneFile,
  findPublic,
  matchPublic,
  publicFlightOf,
  readSceneFile,
  sceneHref,
  trackBox,
  trackKm
} from './scene';

const pub = (id: string, takeoffTime: number): PublicFlight => ({
  id,
  summary: null,
  takeoffTime,
  takeoff: { lat: 0, lon: 0 },
  landing: { lat: 0, lon: 0 },
  distanceKm: 1,
  gliderClass: '',
  hasTrack: true,
  pilotId: '',
  pilotName: '',
  site: ''
});

describe('scene file', () => {
  const config = {
    ...DEFAULT_SCENE,
    flightIds: ['a', 'b', 'c'],
    nudges: { a: 5000, c: 1000 },
    colors: { b: '#ff0000' }
  };
  const idOf = (id: string) => ({ a: 'P1', b: 'P2' })[id];

  it('maps local ids to public ids and drops flights without one', () => {
    const file = buildSceneFile(config, DEFAULT_TRACKS, idOf, {
      a: { pilot: 'Pia', glider: null, site: 'Hill' },
      c: { pilot: 'Gone', glider: null, site: null }
    });
    const read = readSceneFile(JSON.parse(JSON.stringify(file)) as Record<string, unknown>);
    expect(read?.config.flightIds).toEqual(['P1', 'P2']);
    expect(read?.config.nudges).toEqual({ P1: 5000 });
    expect(read?.config.colors).toEqual({ P2: '#ff0000' });
    expect(read?.pilots).toEqual({ P1: { pilot: 'Pia', glider: null, site: 'Hill' } });
    expect(read?.camera).toEqual(DEFAULT_TRACKS);
  });

  it('refuses data it does not know', () => {
    expect(readSceneFile(null)).toBeNull();
    expect(readSceneFile({ v: 2, query: '' })).toBeNull();
    expect(readSceneFile({ v: 1 })).toBeNull();
    // Bad camera and pilot values fall back.
    const read = readSceneFile({ v: 1, query: 'f=x&camera=evil', camera: 7, pilots: { x: { pilot: 3 } } });
    expect(read?.config.camera).toBe('follow');
    expect(read?.camera).toEqual(DEFAULT_TRACKS);
    expect(read?.pilots).toEqual({});
  });

  it('builds the share link with the server', () => {
    expect(sceneHref('https://app.test', 'https://srv.test', 'abcd1234')).toBe(
      'https://app.test/scene/abcd1234?server=https%3A%2F%2Fsrv.test'
    );
  });
});

describe('public flights', () => {
  // About 11.1 km north in 1000 s.
  const fixes = [
    { t: 1_000_000, lat: 46, lon: 8, alt: 1 },
    { t: 2_000_000, lat: 46.1, lon: 8, alt: 1 }
  ];
  const km = trackKm(fixes);
  const fit = (id: string, over: Partial<PublicFlight> = {}): PublicFlight => ({
    ...pub(id, 1_010_000),
    landing: { lat: 46.1, lon: 8 },
    distanceKm: km,
    ...over
  });

  it('finds the box of a track', () => {
    expect(trackBox(fixes)).toEqual({ south: 46, west: 8, north: 46.1, east: 8 });
  });

  it('matches by takeoff time, landing and distance', () => {
    expect(matchPublic(fixes, [fit('late', { takeoffTime: 3_000_000 })])).toBeUndefined();
    expect(matchPublic(fixes, [fit('far', { landing: { lat: 46.2, lon: 8 } })])).toBeUndefined();
    expect(matchPublic(fixes, [fit('long', { distanceKm: km * 1.05 })])).toBeUndefined();
    expect(
      matchPublic(fixes, [fit('near', { distanceKm: km * 1.01 }), fit('late', { takeoffTime: 3_000_000 })])?.id
    ).toBe('near');
  });

  it('throws when two flights fit', () => {
    expect(() => matchPublic(fixes, [fit('a'), fit('b')])).toThrow(AmbiguousPublicFlight);
  });

  it('reads every page before it decides', async () => {
    const pages: Record<string, { flights: PublicFlight[]; next: string }> = {
      '': { flights: [fit('a'), fit('x', { takeoffTime: 0 })], next: 'p2' },
      p2: { flights: [fit('b')], next: '' }
    };
    await expect(findPublic(fixes, async (t) => pages[t])).rejects.toThrow(AmbiguousPublicFlight);
    pages[''] = { flights: [fit('x', { takeoffTime: 0 })], next: 'p2' };
    expect((await findPublic(fixes, async (t) => pages[t]))?.id).toBe('b');
  });

  it('builds a studio flight with the date of the track', () => {
    expect(publicFlightOf('p', fixes, { pilot: 'Pia' }, 'Pilot')).toMatchObject({ pilot: 'Pia', date: '1970-01-01' });
    expect(publicFlightOf('p', fixes, undefined, 'Pilot').pilot).toBe('Pilot');
  });
});
