import { beforeEach, describe, expect, it, vi } from 'vitest';

import { addPlace, loadPlaces, removePlace } from './places';

describe('forecast places', () => {
  beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v)
    });
  });

  it('adds, replaces by name and removes places', () => {
    addPlace({ name: 'Home', lat: 46, lon: 8 });
    addPlace({ name: 'Home', lat: 47, lon: 9 });
    expect(loadPlaces()).toEqual([{ name: 'Home', lat: 47, lon: 9 }]);
    removePlace({ name: 'Home', lat: 0, lon: 0 });
    expect(loadPlaces()).toEqual([]);
  });

  it('drops broken entries', () => {
    localStorage.setItem(
      'updraft.forecast.places',
      JSON.stringify([
        { name: 'x', lat: 99, lon: 0 },
        { name: 'ok', lat: 1, lon: 1 }
      ])
    );
    expect(loadPlaces()).toEqual([{ name: 'ok', lat: 1, lon: 1 }]);
  });
});
