import { afterEach, describe, expect, it, vi } from 'vitest';

import { coachWorker } from './worker';

describe('coachWorker', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('rejects every later call after the worker failed', async () => {
    let posted = 0;
    class Dying {
      onerror?: (e: { message: string }) => void;
      postMessage() {
        if (posted++ === 0) queueMicrotask(() => this.onerror?.({ message: 'gone' }));
      }
      terminate() {}
    }
    vi.stubGlobal('Worker', Dying);
    const w = coachWorker();
    await expect(w.compute([], false)).rejects.toThrow('gone');
    await expect(w.compute([], false)).rejects.toThrow('gone');
  });
});
