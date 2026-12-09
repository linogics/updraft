/// <reference types="@sveltejs/kit" />
/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />
import { version } from '$app/env';
import { assets, immutable, prerendered } from '$app/manifest';

import { pushNotification } from '#lib/club/social';
import { loadLocale } from '#lib/locale-pref';
import { m } from '#lib/paraglide/messages';

const sw = globalThis as unknown as ServiceWorkerGlobalScope;
const CACHE = `updraft-${version}`;
// Plugin modules the page stored by URL. Not "updraft-" prefixed, so activate keeps it across versions.
const PLUGIN_CACHE = 'plugins';
const absolute = (path: string) => (path.startsWith('/') ? path : `/${path}`);
// Cesium runtime is large and only needed online, so it stays out of the precache.
// config.json is the self-hoster's deploy setting, a cached copy would hide a change.
const PRECACHE = [...immutable, ...assets, ...prerendered]
  .map((file) => absolute(file.path))
  .filter((path) => !path.startsWith('/cesium/') && path !== '/CNAME' && path !== '/config.json');
const PRECACHED = new Set(PRECACHE);
const PAGES = new Set(prerendered.map((page) => absolute(page.path)));

sw.addEventListener('install', (event) => {
  // Bypass the HTTP cache so a new version never stores a stale page.
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE.map((path) => new Request(path, { cache: 'reload' }))))
      .then(() => sw.skipWaiting())
  );
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key.startsWith('updraft-') && key !== CACHE).map((key) => caches.delete(key)))
      )
      .then(() => sw.clients.claim())
  );
});

sw.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET') return;

  // A plugin is imported as a script from another origin. Whether it is stored is only known asynchronously.
  if (url.origin !== sw.location.origin) {
    if (request.destination === 'script') event.respondWith(plugin(request));
    return;
  }
  // Other origins (map tiles, terrain, fonts) are not touched.

  if (request.mode === 'navigate') {
    event.respondWith(navigate(request, url.pathname));
  } else if (PRECACHED.has(url.pathname)) {
    event.respondWith(
      caches
        .open(CACHE)
        .then((cache) => cache.match(url.pathname))
        .then((hit) => hit ?? fetch(request))
    );
  }
});

async function navigate(request: Request, path: string): Promise<Response> {
  try {
    // Revalidate past the browser's HTTP cache, GitHub Pages lets it keep HTML for 10 minutes.
    return await fetch(request, { cache: 'no-cache' });
  } catch {
    const cache = await caches.open(CACHE);
    const page = (PAGES.has(path) && (await cache.match(path))) || (await cache.match('/'));
    return page ?? Response.error();
  }
}

/** Network first, so an updated plugin is picked up. A stored plugin falls back to its copy when offline. */
async function plugin(request: Request): Promise<Response> {
  const cache = await caches.open(PLUGIN_CACHE);
  if (!(await cache.match(request.url))) return fetch(request);

  try {
    const res = await fetch(request);
    if (res.ok) await cache.put(request.url, res.clone());
    return res;
  } catch (err) {
    return (await cache.match(request.url)) ?? Promise.reject(err);
  }
}

async function showPush(data: PushMessageData | null): Promise<void> {
  let json: unknown = null;
  try {
    json = data?.json();
  } catch {
    // Not JSON, so there is nothing to show.
  }

  // The page stored the chosen language, without it the browser language applies.
  const locale = await loadLocale().catch(() => undefined);
  // A payload that does not parse still tells the pilot that something happened.
  const n = pushNotification(json, locale) ?? {
    title: 'updraft',
    body: m.social_push_fallback({}, { locale }),
    tag: 'updraft-push',
    url: '/club'
  };

  await sw.registration.showNotification(n.title, { body: n.body, tag: n.tag, data: { url: n.url } });
}

sw.addEventListener('push', (event) => event.waitUntil(showPush(event.data)));

sw.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data as { url?: string } | null)?.url ?? '/club', sw.location.origin).href;

  event.waitUntil(
    sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((all) => {
      const open = all.find((c) => new URL(c.url).origin === sw.location.origin);
      if (!open) return sw.clients.openWindow(url);

      // navigate rejects for a window the worker does not control.
      return open
        .navigate(url)
        .then((c) => c?.focus())
        .catch(() => sw.clients.openWindow(url));
    })
  );
});
