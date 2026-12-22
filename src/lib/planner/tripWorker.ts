import type { Outcome, Style, Trip } from './hikeFly';

/** Runs the trip search in one worker, which keeps the loaded paths and terrain for the next run. */
export class TripWorker {
  private worker: Worker | undefined;
  private id = 0;

  run(url: string, trip: Trip): Promise<Record<Style, Outcome>> {
    const id = ++this.id;
    const worker = (this.worker ??= new Worker(new URL('./hikeFly.worker.ts', import.meta.url), { type: 'module' }));
    return new Promise((resolve, reject) => {
      const onmessage = (e: MessageEvent<{ id: number; result?: Record<Style, Outcome>; error?: string }>) => {
        if (e.data.id !== id) return;
        done();
        if (e.data.result) resolve(e.data.result);
        else reject(new Error(e.data.error));
      };

      const onerror = (e: ErrorEvent) => {
        done();
        this.stop();
        reject(new Error(e.message));
      };

      const done = () => {
        worker.removeEventListener('message', onmessage);
        worker.removeEventListener('error', onerror);
      };

      worker.addEventListener('message', onmessage);
      worker.addEventListener('error', onerror);
      worker.postMessage({ id, url, trip });
    });
  }

  stop() {
    this.worker?.terminate();
    this.worker = undefined;
  }
}
