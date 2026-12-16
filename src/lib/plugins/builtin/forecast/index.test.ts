import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { foehnToday } from './foehn';
import plugin from './index';

vi.mock('./foehn', () => ({ foehnToday: vi.fn(async () => false) }));
vi.mock('./ForecastPanel.svelte', () => ({ default: {} }));

const days = () => vi.mocked(foehnToday).mock.calls.map((c) => c[1]);

describe('forecast watch', () => {
  const listeners = new Set<() => void>();
  const unroute = vi.fn();
  const ctx = { use: () => ({ points: () => [{ lat: 46.6, lon: 8.6 }], on: () => unroute }) };
  const watch = () => plugin.watch!(ctx as never, () => {}) as () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    // 23:59:30 in Zurich.
    vi.setSystemTime(new Date('2026-12-16T22:59:30Z'));
    vi.stubGlobal('document', {
      addEventListener: (_: string, fn: () => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => listeners.delete(fn)
    });
    vi.mocked(foehnToday).mockClear();
    listeners.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('checks again once after midnight in Zurich', async () => {
    const stop = watch();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(days()).toEqual(['2026-12-16']);

    await vi.advanceTimersByTimeAsync(180_000);
    expect(days()).toEqual(['2026-12-16', '2026-12-17']);
    stop();
  });

  it('checks when the page becomes visible on a new day and stops after cleanup', async () => {
    const stop = watch();
    vi.setSystemTime(new Date('2026-12-17T08:00:00Z'));
    listeners.forEach((fn) => fn());
    listeners.forEach((fn) => fn());
    expect(days()).toEqual(['2026-12-16', '2026-12-17']);

    stop();
    expect(listeners.size).toBe(0);
    expect(unroute).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(48 * 3600_000);
    expect(days()).toHaveLength(2);
  });
});
