import { flushSync } from 'svelte';
import { describe, expect, it, vi } from 'vitest';

import { MeasureState } from './measure.svelte';

vi.mock('#lib/map/groundHeights', () => ({
  groundSeries: async (pts: unknown[]) => Float32Array.from(pts, () => 1000)
}));
vi.mock('#lib/map/terrainService', () => ({
  groundProfile: async () => [
    { lat: 0, lon: 0, distance: 0, height: 1000 },
    { lat: 0, lon: 1, distance: 500, height: 1300 },
    { lat: 0, lon: 2, distance: 1000, height: 1000 }
  ]
}));

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('MeasureState', () => {
  it('measures segments with ground heights, typed heights and clearance', async () => {
    const m = new MeasureState();
    m.add({ lat: 46.5, lon: 8 });
    m.add({ lat: 46.5, lon: 8.013 });
    await tick();
    flushSync();
    expect(m.rows).toHaveLength(1);
    expect(m.rows[0].distance).toBeGreaterThan(900);
    expect(m.rows[0].heightDiff).toBe(0);
    expect(m.rows[0].clearance!.min).toBe(-300);

    m.setAlt(0, 1600);
    m.setAlt(1, 1500);
    flushSync();
    expect(m.rows[0].heightDiff).toBe(-100);
    expect(m.rows[0].glide).toBeGreaterThan(9);
    expect(m.total.clearance).toBe(250);
  });

  it('removes the selected point and clears', () => {
    const m = new MeasureState();
    m.add({ lat: 1, lon: 1 });
    m.add({ lat: 2, lon: 2 });
    m.remove();
    expect(m.points).toHaveLength(1);
    expect(m.selected).toBe(0);
    m.clear();
    expect(m.points).toHaveLength(0);
    expect(m.selected).toBeNull();
  });

  it('drops the flight height of a moved point', () => {
    const m = new MeasureState();
    m.add({ lat: 1, lon: 1 }, 2000);
    m.move(0, { lat: 1.1, lon: 1 });
    expect(m.points[0].alt).toBeNull();
  });
});

describe('MeasureState.key', () => {
  const ev = (key: string, target: unknown = { closest: () => null }) => ({ key, target }) as unknown as KeyboardEvent;

  it('toggles with M, adds the centre with Enter, removes with Delete and leaves with Escape', () => {
    const m = new MeasureState();
    expect(m.key(ev('Enter'), () => ({ lat: 1, lon: 1 }))).toBe(false);
    expect(m.key(ev('m'), () => null)).toBe(true);
    expect(m.active).toBe(true);
    m.key(ev('Enter'), () => ({ lat: 1, lon: 1 }));
    expect(m.points).toHaveLength(1);
    m.key(ev('Delete'), () => null);
    expect(m.points).toHaveLength(0);
    m.key(ev('Escape'), () => null);
    expect(m.active).toBe(false);
  });

  it('leaves keys in inputs alone', () => {
    const m = new MeasureState();
    expect(m.key(ev('m', { closest: () => ({}) }), () => null)).toBe(false);
    expect(m.active).toBe(false);
  });
});

describe('MeasureState.key on controls', () => {
  it('leaves Enter and Delete to a focused button', () => {
    const m = new MeasureState();
    m.toggle(true);
    m.add({ lat: 1, lon: 1 });
    const onButton = (key: string) =>
      ({ key, target: { closest: (s: string) => (s.includes('button') ? {} : null) } }) as unknown as KeyboardEvent;
    expect(m.key(onButton('Enter'), () => ({ lat: 2, lon: 2 }))).toBe(false);
    expect(m.key(onButton('Delete'), () => null)).toBe(false);
    expect(m.points).toHaveLength(1);
  });
});
