import { describe, expect, it } from 'vitest';

import { DEFAULT_TRACKS } from '../domain/cameraPath';
import { DEFAULT_SCENE } from '../domain/scene';
import type { PublicFlight } from '../sync/api/http';
import { buildSceneFile, matchPublic, publicFlightOf, readSceneFile, sceneHref, trackBox } from './scene';

const pub = (id: string, takeoffTime: number): PublicFlight => ({
  id,
  summary: null,
  takeoffTime,
  takeoff: { lat: 0, lon: 0 },
  landing: { lat: 0, lon: 0 },
  distanceKm: 1,
  gliderClass: '',
  hasTrack: true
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
  const fixes = [
    { t: 1_000_000, lat: 46, lon: 8, alt: 1 },
    { t: 2_000_000, lat: 47, lon: 9, alt: 1 }
  ];

  it('finds the box of a track', () => {
    expect(trackBox(fixes)).toEqual({ south: 46, west: 8, north: 47, east: 9 });
  });

  it('matches by takeoff time inside the track and picks the closest', () => {
    expect(matchPublic(fixes, [pub('late', 3_000_000), pub('far', 1_500_000), pub('near', 1_010_000)])?.id).toBe(
      'near'
    );
    expect(matchPublic(fixes, [pub('late', 3_000_000)])).toBeUndefined();
  });

  it('builds a studio flight with the date of the track', () => {
    expect(publicFlightOf('p', fixes, { pilot: 'Pia' }, 'Pilot')).toMatchObject({ pilot: 'Pia', date: '1970-01-01' });
    expect(publicFlightOf('p', fixes, undefined, 'Pilot').pilot).toBe('Pilot');
  });
});
