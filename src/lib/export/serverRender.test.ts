import { describe, expect, it } from 'vitest';

import { DEFAULT_TRACKS, setKey } from '../domain/cameraPath';
import { decodeScene, DEFAULT_SCENE } from '../domain/scene';
import { serverRenderHref } from './serverRender';

const URL_ = 'https://club.example/render';
const scene = { ...DEFAULT_SCENE, flightIds: ['a', 'b'], nudges: { b: 5000 }, colors: { b: '#112233' } };
const opts = {
  camera: DEFAULT_TRACKS,
  width: 1920,
  height: 1080,
  fps: 30,
  seconds: 30,
  syncMode: 'real' as const,
  colors: {}
};
const params = (href: string) => new URLSearchParams(href.split('#')[1]);

describe('serverRenderHref', () => {
  it('opens /render of the web site with the keys in the fragment', () => {
    const href = serverRenderHref('https://club.example/render', scene, new Set(['a', 'b']), opts)!;

    expect(href.startsWith('https://club.example/render#')).toBe(true);
    expect([...params(href).keys()]).toEqual(['scene', 'w', 'h', 'fps', 'seconds']);
    expect(params(href).get('seconds')).toBe('30');
    expect(decodeScene(new URLSearchParams(params(href).get('scene')!)).flightIds).toEqual(['a', 'b']);
  });

  it('keeps only synced flights and their settings', () => {
    const href = serverRenderHref('https://club.example/render', scene, new Set(['a']), opts)!;
    const found = decodeScene(new URLSearchParams(params(href).get('scene')!));

    expect(found).toMatchObject({ flightIds: ['a'], nudges: {}, colors: {} });
  });

  it('is null without a synced flight', () => {
    expect(serverRenderHref('https://club.example/render', scene, new Set(['x']), opts)).toBeNull();
  });

  it('adds the range and the camera path only when they are set', () => {
    const camera = { ...DEFAULT_TRACKS, heading: setKey(DEFAULT_TRACKS.heading, 'heading', 1000, 90) };
    const href = serverRenderHref('https://club.example/render', scene, new Set(['a']), {
      ...opts,
      camera,
      inMs: 1000,
      outMs: 2000
    })!;

    expect(params(href).get('in')).toBe('1000');
    expect(params(href).get('out')).toBe('2000');
    expect(JSON.parse(params(href).get('cam')!)).toEqual(camera);
  });

  it.each(['timeOfDay', 'takeoff'] as const)('is null when %s runs on the clock of a flight left out', (sync) => {
    expect(serverRenderHref(URL_, { ...scene, sync }, new Set(['b']), opts)).toBeNull();
    expect(serverRenderHref(URL_, { ...scene, sync }, new Set(['a']), opts)).not.toBeNull();
  });

  it('takes the mode in effect when the scene names none', () => {
    const open_ = { ...scene, sync: null };

    expect(serverRenderHref(URL_, open_, new Set(['b']), { ...opts, syncMode: 'timeOfDay' })).toBeNull();
    const href = serverRenderHref(URL_, open_, new Set(['b']), opts)!;
    expect(decodeScene(new URLSearchParams(params(href).get('scene')!)).sync).toBe('real');
  });

  it('keeps the studio colours when a flight is left out', () => {
    const colors = { a: '#aaaaaa', b: '#bbbbbb' };
    const colorsOf = (synced: string[]) => {
      const href = serverRenderHref(URL_, { ...scene, colors: {} }, new Set(synced), { ...opts, colors })!;
      return decodeScene(new URLSearchParams(params(href).get('scene')!)).colors;
    };

    expect(colorsOf(['b'])).toEqual({ b: '#bbbbbb' });
    expect(colorsOf(['a', 'b'])).toEqual({});
  });

  it('leaves out a length the render page would refuse', () => {
    const href = serverRenderHref(URL_, scene, new Set(['a']), { ...opts, seconds: 3601 })!;

    expect(params(href).has('seconds')).toBe(false);
  });
});
