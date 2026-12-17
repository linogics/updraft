// Pure helpers of public scenes: the scene file, the link and the match of local flights to public ones.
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

/**
 * The public flight that belongs to a local track, picked from a search over the track box.
 * Its takeoff must fall inside the track times. The closest to the first fix wins.
 */
export function matchPublic(fixes: Fix[], candidates: PublicFlight[]): PublicFlight | undefined {
  const [start, end] = [fixes[0].t, fixes[fixes.length - 1].t];
  return candidates
    .filter((c) => c.takeoffTime >= start - 60_000 && c.takeoffTime <= end)
    .sort((a, b) => Math.abs(a.takeoffTime - start) - Math.abs(b.takeoffTime - start))[0];
}
