import { describe, expect, it } from 'vitest';

import type { StudioState } from '../state/studio.svelte';
import { renderStudioVideo, type StudioVideo } from './renderStudio';

const never = new Promise<never>(() => {});
const studio = {
  selected: {},
  beginCapture: () => never,
  time: 0,
  pause: () => {},
  seek: () => {},
  need: () => () => {},
  whenReady: () => never
} as unknown as StudioState;

describe('renderStudioVideo', () => {
  it('stops waiting for the ground heights on cancel', async () => {
    const controller = new AbortController();
    const job = { parts: { hud: true }, signal: controller.signal } as unknown as StudioVideo;
    const render = renderStudioVideo(studio, { renderVideo: () => never, videoEncodable: () => never }, job);
    controller.abort();

    await expect(render).rejects.toMatchObject({ name: 'AbortError' });
  });
});
