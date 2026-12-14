/** A saved forecast place. */
export interface Place {
  name: string;
  lat: number;
  lon: number;
}

const KEY = 'updraft.forecast.places';
const MAX = 50;

const valid = (p: unknown): p is Place => {
  const { name, lat, lon } = (p ?? {}) as Record<string, unknown>;
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    typeof lat === 'number' &&
    Math.abs(lat) <= 90 &&
    typeof lon === 'number' &&
    Math.abs(lon) <= 180
  );
};

/** The saved places of this browser. Broken entries are left out. */
export function loadPlaces(): Place[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list.filter(valid) : [];
  } catch {
    return [];
  }
}

function save(list: Place[]): Place[] {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Not kept, the list still holds for this visit.
  }

  return list;
}

/** Adds a place, or replaces the one with the same name. Returns the new list. */
export function addPlace(p: Place): Place[] {
  const name = p.name.slice(0, 60);
  return save([...loadPlaces().filter((x) => x.name !== name), { ...p, name }].slice(-MAX));
}

export function removePlace(p: Place): Place[] {
  return save(loadPlaces().filter((x) => x.name !== p.name));
}
