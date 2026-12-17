// Pure helpers of public scenes: the scene file, the link and the match of local flights to public ones.
import { distance } from '@linogics/updraft-analysis/domain/geo';
import type { Fix, Flight } from '@linogics/updraft-analysis/domain/model';

import { type CameraTracks, parseTracks } from '../domain/cameraPath';
import { decodeScene, encodeScene, type SceneConfig } from '../domain/scene';
import type { PublicFlight } from '../sync/api/http';

/** Who flew a public flight. The server lists flights by id only, so the publisher writes the names into the scene. */
export interface PilotInfo {
  pilot: string;
  glider: string | null;
  site: string | null;
}

/** The `data` of a published scene. `query` is the scene URL of the studio, with public flight ids. */
export interface SceneFile {
  v: 1;
  query: string;
  camera: CameraTracks;
  pilots: Record<string, PilotInfo>;
}

function rename<T>(map: Record<string, T>, idOf: (id: string) => string | undefined): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [id, v] of Object.entries(map)) {
    const to = idOf(id);
    if (to) out[to] = v;
  }

  return out;
}

/** Builds the scene file. `idOf` maps a local flight id to its public id, flights without one are left out. */
export function buildSceneFile(
  config: SceneConfig,
  camera: CameraTracks,
  idOf: (localId: string) => string | undefined,
  pilots: Record<string, PilotInfo>
): SceneFile {
  const query = encodeScene({
    ...config,
    flightIds: config.flightIds.flatMap((id) => idOf(id) ?? []),
    nudges: rename(config.nudges, idOf),
    colors: rename(config.colors, idOf)
  });
  return { v: 1, query, camera, pilots: rename(pilots, idOf) };
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** A scene comes from the network, so everything is decoded with the same checks as a URL. Null when unusable. */
export function readSceneFile(data: Record<string, unknown> | null): {
  config: SceneConfig;
  camera: CameraTracks;
  pilots: Record<string, PilotInfo>;
} | null {
  if (!data || data.v !== 1 || typeof data.query !== 'string') return null;

  const config = decodeScene(new URLSearchParams(data.query));
  const pilots: Record<string, PilotInfo> = {};
  if (isObject(data.pilots)) {
    for (const [id, p] of Object.entries(data.pilots)) {
      if (!isObject(p) || typeof p.pilot !== 'string') continue;

      const text = (v: unknown) => (typeof v === 'string' && v ? v : null);
      pilots[id] = { pilot: p.pilot, glider: text(p.glider), site: text(p.site) };
    }
  }

  return { config, camera: parseTracks(data.camera), pilots };
}

/** The link to share. It names the server, so a reader of another app address still finds the scene. */
export const sceneHref = (origin: string, server: string, id: string) =>
  `${origin}/scene/${encodeURIComponent(id)}?${new URLSearchParams({ server })}`;

/** The studio query of a public scene or of public flights, as the discover page opens them. */
export const publicQuery = (target: { scene: string } | { flights: string[] }, server: string | null) =>
  new URLSearchParams([
    ...('scene' in target ? [['scene', target.scene]] : target.flights.map((id) => ['public', id])),
    ...(server ? [['server', server]] : [])
  ]).toString();

export const publicStudioHref = (target: Parameters<typeof publicQuery>[0], server: string | null) =>
  `/studio?${publicQuery(target, server)}`;

/** A public flight as the studio shows it. The date comes from the track when the flight has no summary. */
export function publicFlightOf(id: string, fixes: Fix[], info?: Partial<PilotInfo>, fallbackPilot = ''): Flight {
  return {
    id,
    sourceName: '',
    pilot: info?.pilot || fallbackPilot,
    glider: info?.glider ?? null,
    site: info?.site ?? null,
    date: new Date(fixes[0].t).toISOString().slice(0, 10),
    fixes
  };
}

/** The box a track spans, the takeoff of the flight lies inside it. */
export function trackBox(fixes: Pick<Fix, 'lat' | 'lon'>[]) {
  let [south, north, west, east] = [90, -90, 180, -180];
  for (const f of fixes) {
    south = Math.min(south, f.lat);
    north = Math.max(north, f.lat);
    west = Math.min(west, f.lon);
    east = Math.max(east, f.lon);
  }

  return { south, west, north, east };
}

/** Two public flights fit one local track, so the app cannot tell which one is it. */
export class AmbiguousPublicFlight extends Error {}

const LANDING_TOLERANCE_M = 1000;
const DISTANCE_TOLERANCE = 0.02;

/** Length of the track in km. */
export function trackKm(fixes: Pick<Fix, 'lat' | 'lon'>[]): number {
  let m = 0;
  for (let i = 1; i < fixes.length; i++) m += distance(fixes[i - 1], fixes[i]);
  return m / 1000;
}

/**
 * The public flight that belongs to a local track, picked from the search results.
 * Its takeoff time must fall inside the track times, its landing within 1 km of the last fix and its distance
 * within 2% of the track length. Throws AmbiguousPublicFlight when more than one fits, undefined when none does.
 */
export function matchPublic(fixes: Fix[], candidates: PublicFlight[]): PublicFlight | undefined {
  const [start, end] = [fixes[0].t, fixes[fixes.length - 1].t];
  const last = fixes[fixes.length - 1];
  const km = trackKm(fixes);
  const fits = candidates.filter(
    (c) =>
      c.takeoffTime >= start - 60_000 &&
      c.takeoffTime <= end &&
      distance(c.landing, last) <= LANDING_TOLERANCE_M &&
      Math.abs(c.distanceKm - km) <= km * DISTANCE_TOLERANCE
  );
  if (fits.length > 1) throw new AmbiguousPublicFlight(fits.map((c) => c.id).join(','));

  return fits[0];
}

/** Reads result pages until the last one, up to `maxPages`, and matches over all of them. */
export async function findPublic(
  fixes: Fix[],
  page: (token: string) => Promise<{ flights: PublicFlight[]; next: string }>,
  maxPages = 20
): Promise<PublicFlight | undefined> {
  const all: PublicFlight[] = [];
  let token = '';
  for (let i = 0; i < maxPages; i++) {
    const res = await page(token);
    all.push(...res.flights);
    token = res.next;
    if (!token) break;
  }

  return matchPublic(fixes, all);
}
