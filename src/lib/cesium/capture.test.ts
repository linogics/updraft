import type * as Cesium from 'cesium';
import { describe, expect, it } from 'vitest';

import { beginCapture } from './capture';

const UNSIGNALED = 1;
const SIGNALED = 2;

/** A viewer whose globe needs two extra renders and whose GPU finishes on the third poll. */
function fake() {
  const log: string[] = [];
  let polls = 0;
  let renders = 0;
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 0,
    SYNC_STATUS: 0,
    SIGNALED,
    fenceSync: () => ((polls = 0), {}),
    flush: () => {},
    deleteSync: () => {},
    isContextLost: () => false,
    getSyncParameter: () => {
      const done = ++polls >= 3;
      if (done) log.push('gpu done');
      return done ? SIGNALED : UNSIGNALED;
    }
  };
  const globe = {
    get tilesLoaded() {
      return renders >= 3;
    }
  };
  const viewer = {
    isDestroyed: () => false,
    container: { style: { width: '', height: '' } },
    useDefaultRenderLoop: true,
    useBrowserRecommendedResolution: true,
    resolutionScale: 1,
    resize: () => {},
    clock: { currentTime: 0 },
    scene: { globe, canvas: { getContext: () => gl }, render: () => (renders++, log.push('render')) }
  } as unknown as Cesium.Viewer;
  const target = { width: 0, height: 0, getContext: () => ({ drawImage: () => {} }) } as unknown as HTMLCanvasElement;
  return { viewer, target, log };
}

describe('capture', () => {
  it('queues no render while the GPU still draws the previous one', async () => {
    const { viewer, target, log } = fake();
    const session = await beginCapture(viewer, 640, 480, () => {});
    await session.frame(target);

    expect(log).toEqual(['render', 'gpu done', 'render', 'gpu done', 'render']);
  });
});
