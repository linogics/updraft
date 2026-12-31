import type * as Cesium from 'cesium';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { beginCapture } from './capture';

const UNSIGNALED = 1;
const SIGNALED = 2;

/** A viewer whose globe needs two extra renders and whose GPU finishes on the third poll. */
function fake({ stuck = false } = {}) {
  const log: string[] = [];
  let polls = 0;
  let renders = 0;
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 0,
    SYNC_STATUS: 0,
    SIGNALED,
    fenceSync: () => ((polls = 0), {}),
    flush: () => {},
    deleteSync: () => void log.push('fence deleted'),
    isContextLost: () => false,
    getSyncParameter: () => {
      const done = !stuck && ++polls >= 3;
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
  afterEach(() => void vi.useRealTimers());

  it('queues no render while the GPU still draws the previous one', async () => {
    const { viewer, target, log } = fake();
    const session = await beginCapture(viewer, 640, 480, () => {});
    await session.frame(target);

    expect(log.filter((l) => l !== 'fence deleted')).toEqual(['render', 'gpu done', 'render', 'gpu done', 'render']);
  });

  it('grabs the frame at the deadline when the GPU never finishes', async () => {
    vi.useFakeTimers();
    const { viewer, target, log } = fake({ stuck: true });
    const session = await beginCapture(viewer, 640, 480, () => {});
    const frame = session.frame(target);
    await vi.advanceTimersByTimeAsync(16_000);

    await expect(frame).resolves.toBe(target);
    expect(log).toEqual(['render', 'fence deleted', 'render']);
  });

  it('stops waiting for the GPU when the session ends', async () => {
    vi.useFakeTimers();
    const { viewer, target, log } = fake({ stuck: true });
    const session = await beginCapture(viewer, 640, 480, () => {});
    const frame = session.frame(target);
    // Rejects while the timers advance, before the assertion below listens.
    frame.catch(() => {});
    session.end();
    await vi.advanceTimersByTimeAsync(20);

    await expect(frame).rejects.toThrow();
    expect(log).toEqual(['render', 'fence deleted']);
  });
});
