import type { Fix } from '@linogics/updraft-analysis/domain/model';

import type { Computed } from './local';

/** One worker for a run over the logbook. `compute` takes one track at a time. */
export function coachWorker() {
  const worker = new Worker(new URL('./coach.worker.ts', import.meta.url), { type: 'module' });
  return {
    compute: (fixes: Fix[], terrain: boolean) =>
      new Promise<Computed>((resolve, reject) => {
        worker.onmessage = (e: MessageEvent<{ out?: Computed; error?: string }>) =>
          e.data.out ? resolve(e.data.out) : reject(new Error(e.data.error));
        worker.onerror = (e) => reject(new Error(e.message));
        worker.postMessage({ fixes, terrain });
      }),
    close: () => worker.terminate()
  };
}
