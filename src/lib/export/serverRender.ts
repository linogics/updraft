/** The link that hands the current view to the render page of the server, see FEATURE_RENDER in meta.proto. */

import { type CameraTracks, DEFAULT_TRACKS } from '../domain/cameraPath';
import { encodeScene, type SceneConfig } from '../domain/scene';
import type { SyncMode } from '../domain/sync';
import { MAX_SECONDS } from './renderJob';

export interface ServerRender {
  camera: CameraTracks;
  /** The alignment in effect, used when the scene names none. */
  syncMode: SyncMode;
  /** The colour of each pilot in the studio, by flight id. */
  colors: Record<string, string>;
  /** Only set when the pilot set a mark, so the server otherwise renders the whole range of what it has. */
  inMs?: number | null;
  outMs?: number | null;
  width: number;
  height: number;
  fps: number;
  seconds?: number;
}

const only = <T>(record: Record<string, T>, ids: ReadonlySet<string>) =>
  Object.fromEntries(Object.entries(record).filter(([id]) => ids.has(id)));

/**
 * Null when the scene shows no synced flight, or when the other flights are aligned to a first flight that is not
 * synced: without it the range and the camera path would be on another clock.
 */
export function serverRenderHref(
  renderUrl: string,
  scene: SceneConfig,
  synced: ReadonlySet<string>,
  job: ServerRender
): string | null {
  const flightIds = scene.flightIds.filter((id) => synced.has(id));
  if (!flightIds.length) return null;
  const sync = scene.sync ?? job.syncMode;
  if (sync !== 'real' && !synced.has(scene.flightIds[0])) return null;
  // Colours follow the position of a pilot, so a dropped flight would shift them.
  const colors = flightIds.length < scene.flightIds.length ? { ...job.colors, ...scene.colors } : scene.colors;

  const query = encodeScene({
    ...scene,
    flightIds,
    sync,
    nudges: only(scene.nudges, synced),
    colors: only(colors, synced)
  });
  const params = new URLSearchParams({ scene: query });
  if (job.inMs != null) params.set('in', String(job.inMs));
  if (job.outMs != null) params.set('out', String(job.outMs));
  params.set('w', String(job.width));
  params.set('h', String(job.height));
  params.set('fps', String(job.fps));
  if (job.seconds && job.seconds <= MAX_SECONDS) params.set('seconds', String(job.seconds));
  if (JSON.stringify(job.camera) !== JSON.stringify(DEFAULT_TRACKS)) params.set('cam', JSON.stringify(job.camera));
  return `${renderUrl}#${params}`;
}
