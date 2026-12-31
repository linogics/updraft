import { describe, expect, it } from 'vitest';

import { DEFAULT_TRACKS } from '../domain/cameraPath';
import { parseRenderJob, playbackRange } from './renderJob';

const fixes = [
  { t: 1000, lat: 46, lon: 8, alt: 1000 },
  { t: 2000, lat: 46.001, lon: 8, alt: 1010 }
];
const flight = (id: string) => ({ id, sourceName: 'a.igc', pilot: 'P', date: '2026-07-01', fixes });
const job = (over: Record<string, unknown> = {}) => ({
  flights: [flight('a'), flight('b')],
  scene: 'f=b&f=a&color=altitude',
  format: 'mp4',
  width: 640,
  height: 360,
  fps: 30,
  seconds: 10,
  ...over
});

describe('parseRenderJob', () => {
  it('reads a job with the flights in scene order and defaults', () => {
    const parsed = parseRenderJob(job());

    expect(parsed.flights.map((f) => f.id)).toEqual(['b', 'a']);
    expect(parsed.flights[0]).toMatchObject({ glider: null, site: null, pilot: 'P' });
    expect(parsed.scene.colorBy).toBe('altitude');
    expect(parsed.camera).toEqual(DEFAULT_TRACKS);
    expect(parsed.units.alt).toBe('m');
  });

  it('takes every flight when the scene names none', () => {
    expect(parseRenderJob(job({ scene: '' })).flights.map((f) => f.id)).toEqual(['a', 'b']);
  });

  it('clamps size and frame rate', () => {
    expect(parseRenderJob(job({ width: 1, height: 99999, fps: 500 }))).toMatchObject({
      width: 320,
      height: 4096,
      fps: 60
    });
  });

  it('needs no frame rate or length for a PNG', () => {
    expect(parseRenderJob(job({ format: 'png', fps: undefined, seconds: undefined })).format).toBe('png');
  });

  it.each([
    [null, 'The job must be an object.'],
    [job({ flights: [] }), 'The job has no flights.'],
    [job({ flights: [flight('a'), flight('a')], scene: '' }), 'Flight ids must be unique.'],
    [job({ flights: Array.from({ length: 11 }, (_, i) => flight(`f${i}`)) }), 'The job has more than 10 flights.'],
    [
      job({ flights: [flight('a'), flight('b')].map((f) => ({ ...f, fixes: Array(150_001).fill(fixes[0]) })) }),
      'The job has more than 300000 fixes.'
    ],
    [job({ flights: [flight('constructor')], scene: '' }), 'Flight 1 has a reserved id.'],
    [job({ flights: [flight('__proto__')], scene: '' }), 'Flight 1 has a reserved id.'],
    [job({ flights: [{ ...flight('a'), fixes: [] }] }), 'Flight 1 has no track.'],
    [job({ flights: [{ ...flight('a'), fixes: [{ t: 1, lat: 91, lon: 0, alt: 0 }] }] }), 'Flight 1 has a bad fix.'],
    [job({ flights: [{ ...flight('a'), fixes: [fixes[1], fixes[0]] }] }), 'Flight 1 has a bad fix.'],
    [job({ scene: 'f=missing' }), 'The scene names a flight that the job does not have: missing'],
    [job({ scene: 3 }), 'scene must be a string.'],
    [job({ format: 'gif' }), 'format must be mp4 or png.'],
    [job({ width: '640' }), 'width must be a finite number.'],
    [job({ seconds: 0 }), 'seconds must be above 0 and at most 3600.'],
    [job({ seconds: 1e9 }), 'seconds must be above 0 and at most 3600.'],
    [job({ inMs: Number.NaN }), 'inMs must be a finite number.']
  ])('rejects %#', (raw, message) => {
    expect(() => parseRenderJob(raw)).toThrow(message);
  });
});

describe('playbackRange', () => {
  it('is the whole range by default', () => {
    expect(playbackRange({}, 100, 900)).toEqual({ inMs: 100, outMs: 900 });
  });

  it('clamps to the range', () => {
    expect(playbackRange({ inMs: 0, outMs: 5000 }, 100, 900)).toEqual({ inMs: 100, outMs: 900 });
    expect(playbackRange({ inMs: 200, outMs: 300 }, 100, 900)).toEqual({ inMs: 200, outMs: 300 });
  });
});
