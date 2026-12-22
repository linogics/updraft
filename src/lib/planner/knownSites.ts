import { siteEntries } from '#lib/map/placeSearch';
import { flightRepository } from '#lib/storage';

/** Takeoffs of the newest logbook flights of each site, the first fix is the takeoff. */
export async function knownSites(): Promise<{ lat: number; lon: number; alt: number }[]> {
  try {
    const entries = siteEntries(await flightRepository.list()).slice(0, 40);
    const flights = await Promise.all(entries.map((e) => flightRepository.get(e.id)));

    return flights.flatMap((f) =>
      f?.fixes[0] ? [{ lat: f.fixes[0].lat, lon: f.fixes[0].lon, alt: f.fixes[0].alt }] : []
    );
  } catch {
    return [];
  }
}
