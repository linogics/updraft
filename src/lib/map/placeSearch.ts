import type { Map as MapLibreMap } from 'maplibre-gl';

import type { FlightSummary } from '#lib/storage';

/** The static site has no server config, so the geocoder address is a constant. */
export const PHOTON_URL = 'https://photon.komoot.io/api/';

export interface Place {
  name: string;
  detail: string;
  lat: number;
  lon: number;
  /** [minLon, maxLat, maxLon, minLat], as Photon gives it. */
  extent?: [number, number, number, number];
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    name?: string;
    city?: string;
    state?: string;
    country?: string;
    extent?: [number, number, number, number];
  };
}

export function photonPlaces(json: { features?: PhotonFeature[] }): Place[] {
  const places: Place[] = [];
  for (const f of json.features ?? []) {
    const [lon, lat] = f.geometry?.coordinates ?? [];
    const p = f.properties;
    if (!p?.name || typeof lon !== 'number' || typeof lat !== 'number') continue;
    const detail = [p.city, p.state, p.country].filter(Boolean).join(', ');
    places.push({ name: p.name, detail, lat, lon, extent: p.extent });
  }

  return places;
}

export async function searchPlaces(q: string, lang: string | undefined, signal: AbortSignal): Promise<Place[]> {
  const url = new URL(PHOTON_URL);
  url.searchParams.set('q', q);
  url.searchParams.set('limit', '5');
  if (lang && ['en', 'de', 'fr'].includes(lang)) url.searchParams.set('lang', lang);
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Photon answered ${res.status}`);
  return photonPlaces((await res.json()) as { features?: PhotonFeature[] });
}

export interface SiteEntry {
  name: string;
  /** Newest flight with a track at this site. */
  id: string;
}

/** Distinct sites from summaries sorted newest first. Manual entries have no track to locate. */
export function siteEntries(summaries: Pick<FlightSummary, 'id' | 'site' | 'manual'>[]): SiteEntry[] {
  const seen = new Map<string, SiteEntry>();
  for (const s of summaries) {
    const name = s.site?.trim();
    if (!name || s.manual) continue;
    const key = name.toLowerCase();
    if (!seen.has(key)) seen.set(key, { name, id: s.id });
  }

  return [...seen.values()];
}

export function matchSites(entries: SiteEntry[], q: string, limit = 5): SiteEntry[] {
  const needle = q.trim().toLowerCase();
  return entries.filter((e) => e.name.toLowerCase().includes(needle)).slice(0, limit);
}

/** Centers on the place point, since the extent's center is the admin area's, not the town's. The extent only picks the zoom. */
export function placeView(
  map: Pick<MapLibreMap, 'cameraForBounds'>,
  { lat, lon, extent }: Place
): { center: [number, number]; zoom: number } {
  const zoom = extent
    ? map.cameraForBounds(
        [
          [extent[0], extent[3]],
          [extent[2], extent[1]]
        ],
        { padding: 60 }
      )?.zoom
    : undefined;
  return { center: [lon, lat], zoom: zoom ?? 12 };
}
