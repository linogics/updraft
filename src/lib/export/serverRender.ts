/** The link that hands the current view to the render page of the server, see FEATURE_RENDER in meta.proto. */

import { type CameraTracks, DEFAULT_TRACKS } from '../domain/cameraPath';
import { encodeScene, type SceneConfig } from '../domain/scene';

export interface ServerRender {
  camera: CameraTracks;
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

/** Null when the scene shows no synced flight. */
export function serverRenderHref(
  renderUrl: string,
  scene: SceneConfig,
  synced: ReadonlySet<string>,
  job: ServerRender
): string | null {
  const flightIds = scene.flightIds.filter((id) => synced.has(id));
  if (!flightIds.length) return null;

  const query = encodeScene({
    ...scene,
    flightIds,
    nudges: only(scene.nudges, synced),
    colors: only(scene.colors, synced)
  });
  const params = new URLSearchParams({ scene: query });
  if (job.inMs != null) params.set('in', String(job.inMs));
  if (job.outMs != null) params.set('out', String(job.outMs));
  params.set('w', String(job.width));
  params.set('h', String(job.height));
  params.set('fps', String(job.fps));
  if (job.seconds) params.set('seconds', String(job.seconds));
  if (JSON.stringify(job.camera) !== JSON.stringify(DEFAULT_TRACKS)) params.set('cam', JSON.stringify(job.camera));
  return `${renderUrl}#${params}`;
}
