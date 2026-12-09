import { getLocale, isLocale, type Locale } from '#lib/paraglide/runtime';

// Not "updraft-" prefixed, so the service worker's activate cleanup keeps it across versions.
const CACHE = 'app-prefs';
const KEY = '/locale';

/** The stored value when it is a known locale, undefined otherwise so the browser language applies. */
export const storedLocale = (value: string | undefined): Locale | undefined => (isLocale(value) ? value : undefined);

/** The service worker cannot read localStorage, so the page hands it the chosen locale through Cache Storage. */
export async function saveLocale(): Promise<void> {
  const cache = await caches.open(CACHE);
  await cache.put(KEY, new Response(getLocale()));
}

export async function loadLocale(): Promise<Locale | undefined> {
  const hit = await (await caches.open(CACHE)).match(KEY);
  return storedLocale(await hit?.text());
}
