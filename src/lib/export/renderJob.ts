/** The job of the /render page. It comes from outside the app, so every value is checked. */

import type { Flight } from '@linogics/updraft-analysis/domain/model';

import { type CameraTracks, parseTracks } from '../domain/cameraPath';
import { decodeScene, type SceneConfig } from '../domain/scene';
import { parseUnits, type Units } from '../ui/units';
import { clampFps, clampSide } from './videoFormat';
import type { StudioRange } from './videoTiming';

export const MAX_SECONDS = 3600;
const MAX_FLIGHTS = 10;
const MAX_FIXES = 300_000;

export interface RenderJob {
  /** In scene order. */
  flights: Flight[];
  scene: SceneConfig;
  camera: CameraTracks;
  inMs?: number;
  outMs?: number;
  format: 'mp4' | 'png';
  width: number;
  height: number;
  fps: number;
  seconds: number;
  units: Units;
}

type Raw = Record<string, unknown>;

function fail(message: string): never {
  throw new Error(message);
}

const object = (v: unknown, message: string): Raw =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Raw) : fail(message);
const finite = (v: unknown, name: string): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fail(`${name} must be a finite number.`);
const text = (v: unknown, name: string): string => (typeof v === 'string' ? v : fail(`${name} must be a string.`));
const optional = (v: unknown, name: string) => (v === undefined || v === null ? null : text(v, name));

function parseFlight(raw: unknown, i: number): Flight {
  const name = `Flight ${i + 1}`;
  const f = object(raw, `${name} must be an object.`);
  if (!Array.isArray(f.fixes) || !f.fixes.length) fail(`${name} has no track.`);
  let last = -Infinity;
  const fixes = (f.fixes as unknown[]).map((item) => {
    const bad = `${name} has a bad fix.`;
    const { t, lat, lon, alt } = object(item, bad) as Record<string, number>;
    const ok = [t, lat, lon, alt].every((v) => Number.isFinite(v));
    if (!ok || t < last || Math.abs(lat) > 90 || Math.abs(lon) > 180) fail(bad);
    last = t;
    return { t, lat, lon, alt };
  });

  const id = text(f.id, `${name}: id`) || fail(`${name} has no id.`);
  // Ids key plain objects, such as the colours and nudges of the scene.
  if (id in Object.prototype) fail(`${name} has a reserved id.`);

  return {
    id,
    sourceName: text(f.sourceName, `${name}: sourceName`),
    pilot: text(f.pilot, `${name}: pilot`),
    glider: optional(f.glider, `${name}: glider`),
    site: optional(f.site, `${name}: site`),
    date: text(f.date, `${name}: date`),
    fixes
  };
}

export function parseRenderJob(raw: unknown): RenderJob {
  const job = object(raw, 'The job must be an object.');
  if (!Array.isArray(job.flights) || !job.flights.length) fail('The job has no flights.');
  const raws = job.flights as unknown[];
  if (raws.length > MAX_FLIGHTS) fail(`The job has more than ${MAX_FLIGHTS} flights.`);
  // Counted before any fix is read.
  const total = raws.reduce<number>((sum, f) => {
    const fixes = (f as Raw | null)?.fixes;
    return sum + (Array.isArray(fixes) ? fixes.length : 0);
  }, 0);
  if (total > MAX_FIXES) fail(`The job has more than ${MAX_FIXES} fixes.`);
  let flights = raws.map(parseFlight);
  const byId = new Map(flights.map((f) => [f.id, f]));
  if (byId.size !== flights.length) fail('Flight ids must be unique.');

  const scene = decodeScene(new URLSearchParams(text(job.scene, 'scene')));
  if (scene.flightIds.length) {
    flights = [...new Set(scene.flightIds)].map(
      (id) => byId.get(id) ?? fail(`The scene names a flight that the job does not have: ${id}`)
    );
  }

  const format = job.format === 'mp4' || job.format === 'png' ? job.format : fail('format must be mp4 or png.');
  const video = format === 'mp4';
  const seconds = video ? finite(job.seconds, 'seconds') : 1;
  if (!(seconds > 0 && seconds <= MAX_SECONDS)) fail(`seconds must be above 0 and at most ${MAX_SECONDS}.`);

  return {
    flights,
    scene,
    camera: parseTracks(job.camera),
    inMs: job.inMs === undefined ? undefined : finite(job.inMs, 'inMs'),
    outMs: job.outMs === undefined ? undefined : finite(job.outMs, 'outMs'),
    format,
    width: clampSide(finite(job.width, 'width')),
    height: clampSide(finite(job.height, 'height')),
    fps: video ? clampFps(finite(job.fps, 'fps')) : 1,
    seconds,
    units: parseUnits(job.units)
  };
}

/** The part of the playback range [start, end] the job asks for. */
export function playbackRange(job: Pick<RenderJob, 'inMs' | 'outMs'>, start: number, end: number): StudioRange {
  const clamp = (v: number) => Math.min(end, Math.max(start, v));
  return { inMs: clamp(job.inMs ?? start), outMs: clamp(job.outMs ?? end) };
}
