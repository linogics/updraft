import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { History } from './history.svelte';

function setup(opts?: { limit?: number }) {
  const box = { v: 0 };
  const applied: number[] = [];
  const h = new History(
    () => box.v,
    (v) => {
      box.v = v;
      applied.push(v);
    },
    opts
  );
  h.reset();

  const set = (v: number) => {
    box.v = v;
    h.track();
  };

  return { box, h, set, applied };
}

describe('History', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('pushes a step per change', () => {
    const { h, set } = setup();
    expect(h.canUndo).toBe(false);
    set(1);
    vi.advanceTimersByTime(500);
    set(2);
    h.undo();
    expect(h.canUndo).toBe(true);
  });

  it('coalesces a burst into one step', () => {
    const { box, h, set } = setup();
    for (let i = 1; i <= 5; i++) {
      set(i);
      vi.advanceTimersByTime(100);
    }

    h.undo();
    expect(box.v).toBe(0);
    expect(h.canUndo).toBe(false);
  });

  it('undoes and redoes', () => {
    const { box, h, set } = setup();
    set(1);
    vi.advanceTimersByTime(500);
    set(2);
    h.undo();
    expect(box.v).toBe(1);
    h.undo();
    expect(box.v).toBe(0);
    h.redo();
    h.redo();
    expect(box.v).toBe(2);
    expect(h.canRedo).toBe(false);
  });

  it('clears redo on a new change', () => {
    const { h, set } = setup();
    set(1);
    vi.advanceTimersByTime(500);
    h.undo();
    expect(h.canRedo).toBe(true);
    set(5);
    expect(h.canRedo).toBe(false);
  });

  it('does not record the changes that apply makes', () => {
    const { h, set, applied } = setup();
    set(1);
    vi.advanceTimersByTime(500);
    h.undo();
    h.track();
    expect(applied).toEqual([0]);
    expect(h.canUndo).toBe(false);
    expect(h.canRedo).toBe(true);
  });

  it('reset drops all steps', () => {
    const { h, set } = setup();
    set(1);
    h.reset();
    expect(h.canUndo).toBe(false);
    expect(h.canRedo).toBe(false);
  });

  it('keeps at most the limit', () => {
    const { box, h, set } = setup({ limit: 3 });
    for (let i = 1; i <= 6; i++) {
      set(i);
      vi.advanceTimersByTime(500);
    }

    for (let i = 0; i < 10; i++) h.undo();
    expect(box.v).toBe(3);
  });
});
