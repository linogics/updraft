/** Draws the studio into an export. The video panel and the /render page share it. */

import { tick } from 'svelte';

import type { CaptureSession } from '#lib/cesium/capture';
import { m } from '#lib/paraglide/messages';
import type { LoadedFlight, StudioState } from '#lib/state/studio.svelte';
import { paintPlugins } from '#lib/studio/exportHooks.svelte';
import type { StudioPlugin } from '#lib/studio/plugins';
import { legendOf } from '#lib/ui/legend';
import type { Units } from '#lib/ui/units';

import { untilAborted } from './abort';
import { renderMusic } from './music';
import { type OverlayParts, paintOverlay } from './overlay';
import type { renderVideo, videoEncodable } from './renderVideo';
import type { StudioRange, Timing } from './videoTiming';

export interface OverlayOptions {
  width: number;
  height: number;
  parts: OverlayParts;
  units: Units;
  credits: string;
}

/** Paints the built-in overlay of playback time t, with the legend as it is now. */
export function overlayPainter(
  studio: StudioState,
  selected: LoadedFlight,
  { width, height, parts, units, credits }: OverlayOptions
) {
  const visible = () => studio.flights.filter((f) => f.visible);
  const legend = legendOf(studio.colorBy, studio.colorRange, visible(), units);
  return (ctx: CanvasRenderingContext2D, t: number) =>
    paintOverlay(ctx, width, height, { selected, flights: visible(), studioTime: t, units, legend, credits }, parts);
}

export interface StudioVideo extends OverlayOptions {
  fps: number;
  bitrate: number;
  range: StudioRange;
  timing: Timing;
  /** Fitted to the video length here. */
  music?: AudioBuffer | null;
  plugins: readonly StudioPlugin[];
  onPluginError: (plugin: StudioPlugin) => void;
  onProgress: (done: number) => void;
  signal: AbortSignal;
}

/** Loaded on demand by the panel, so the encoder is passed in. */
interface Encoder {
  renderVideo: typeof renderVideo;
  videoEncodable: typeof videoEncodable;
}

/** Renders the studio with its overlay into an MP4. The playback clock and the viewer are restored afterwards. */
export async function renderStudioVideo(studio: StudioState, encoder: Encoder, job: StudioVideo): Promise<Blob> {
  const { width, height, fps, bitrate, timing } = job;
  const selected = studio.selected;
  const begin = studio.beginCapture;
  if (!selected || !begin) throw new Error(m.capture_unavailable());
  const savedTime = studio.time;
  const failed = new Set<string>();
  let session: CaptureSession | undefined;

  // Any of these can hang, cancel still has to work.
  const wait = <T>(promise: Promise<T>) => untilAborted(promise, job.signal);

  studio.pause();
  // The HUD shows AGL, so wait for the ground heights.
  const release = job.parts.hud ? studio.need('ground') : undefined;
  try {
    await wait(studio.whenReady('ground'));
    if (!(await wait(encoder.videoEncodable(width, height, bitrate, fps)))) {
      throw new Error(m.export_video_cannot_encode({ width, height }));
    }

    const paint = overlayPainter(studio, selected, job);
    const audio = job.music ? await wait(renderMusic(job.music, timing.seconds)) : undefined;
    session = await begin(width, height);
    return await encoder.renderVideo({
      width,
      height,
      fps,
      bitrate,
      range: job.range,
      timing,
      music: audio,
      session,
      seek: async (t) => {
        studio.seek(t);
        // Track tails and labels update in Svelte effects, so wait for them before the frame.
        await tick();
      },
      paint: (ctx, t) => {
        paint(ctx, t);
        paintPlugins(ctx, job.plugins, t, failed, job.onPluginError);
      },
      onProgress: job.onProgress,
      signal: job.signal
    });
  } finally {
    release?.();
    session?.end();
    studio.seek(savedTime);
  }
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
