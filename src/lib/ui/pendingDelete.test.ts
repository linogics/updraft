import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createPendingDeletes } from './pendingDelete';

describe('pending deletes', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('runs the delete only after the delay', () => {
    const run = vi.fn<(id: string) => void>();
    const p = createPendingDeletes(run, 8000);
    p.schedule('a');

    expect(p.has('a')).toBe(true);
    vi.advanceTimersByTime(7999);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledWith('a');
    expect(p.has('a')).toBe(false);
  });

  it('undo cancels the delete', () => {
    const run = vi.fn<(id: string) => void>();
    const p = createPendingDeletes(run, 8000);
    p.schedule('a');

    expect(p.undo('a')).toBe(true);
    vi.advanceTimersByTime(20000);
    expect(run).not.toHaveBeenCalled();
    expect(p.has('a')).toBe(false);
    expect(p.undo('a')).toBe(false);
  });

  it('flush runs it once, early', () => {
    const run = vi.fn<(id: string) => void>();
    const p = createPendingDeletes(run, 8000);
    p.schedule('a');
    p.flush('a');
    p.flush('a');
    vi.advanceTimersByTime(20000);

    expect(run).toHaveBeenCalledTimes(1);
  });

  it('flushAll runs every pending delete, for a page unload', () => {
    const run = vi.fn<(id: string) => void>();
    const p = createPendingDeletes(run, 8000);
    p.schedule('a');
    p.schedule('b');
    p.flushAll();

    expect(run.mock.calls.map((c) => c[0]).sort()).toEqual(['a', 'b']);
    vi.advanceTimersByTime(20000);
    expect(run).toHaveBeenCalledTimes(2);
  });
});
