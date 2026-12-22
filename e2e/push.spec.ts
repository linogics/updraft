import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';

import { type BrowserContext, chromium, expect, type Page, test } from '@playwright/test';

const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml'
};

let server: Server;
let origin: string;
/** Appended to the worker script, so the browser sees a new version. */
let release = '';
let context: BrowserContext;
let page: Page;

// An own server, because a new worker version needs a changed script on the same origin.
test.beforeEach(async () => {
  release = '';
  server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    void readFile(join('build', extname(path) ? path : `${path === '/' ? '/index' : path}.html`))
      .catch(() => readFile('build/404.html'))
      .then((body) => {
        res.setHeader('content-type', TYPES[extname(path) || '.html'] ?? 'application/octet-stream');
        res.end(path === '/service-worker.js' ? body.toString() + release : body);
      });
  });
  await new Promise<void>((done) => server.listen(0, done));
  origin = `http://localhost:${(server.address() as AddressInfo).port}`;

  // The headless shell shows no notifications. The browser language differs from every app language of the tests.
  context = await chromium.launchPersistentContext('', { channel: 'chromium', locale: 'fr-FR' });
  await context.grantPermissions(['notifications'], { origin });
  page = await context.newPage();
});

test.afterEach(async () => {
  await context.close();
  server.close();
});

const ready = () => page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));

/** Sends a push to the worker like the push service does and returns the text of the notification. */
async function push(kind: string): Promise<string> {
  const id = crypto.randomUUID();
  const cdp = await context.newCDPSession(page);
  const registration = new Promise<string>((found) =>
    cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
      if (registrations[0]) found(registrations[0].registrationId);
    })
  );
  await cdp.send('ServiceWorker.enable');
  const registrationId = await registration;
  const data = JSON.stringify({ id, kind: `NOTIFICATION_KIND_${kind}`, clubId: 'c', actor: { id: 'a', name: 'Mia' } });

  let body = '';
  // Chromium drops a message while a new worker still settles. A push service sends it again, and so does the test.
  await expect(async () => {
    await cdp.send('ServiceWorker.deliverPushMessage', { origin, registrationId, data });
    body = await page.evaluate(async (tag) => {
      const reg = await navigator.serviceWorker.ready;
      for (let i = 0; i < 20; i++) {
        const [shown] = await reg.getNotifications({ tag });
        if (shown) return shown.body;
        await new Promise((done) => setTimeout(done, 50));
      }

      return '';
    }, id);
    expect(body).not.toBe('');
  }).toPass({ timeout: 15_000 });
  return body;
}

async function choose(language: string) {
  await page.getByRole('button', { name: /^(Language|Langue|Sprache)$/ }).click();
  await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: language }).click()]);
  await expect(page.locator('html')).toHaveAttribute('lang', { Deutsch: 'de', English: 'en' }[language]!);
  await expect
    .poll(() => page.evaluate(async () => (await (await caches.open('app-prefs')).match('/locale'))?.text()))
    .toBe({ Deutsch: 'de', English: 'en' }[language]);
}

test('a push shows in the app language and follows a language switch', async () => {
  await page.goto(origin);
  await ready();
  await choose('Deutsch');
  expect(await push('COMMENT')).toBe('Mia hat einen Flug kommentiert');
  expect(await push('MENTION')).toBe('Mia hat dich in einem Kommentar erwähnt');
  expect(await push('KUDOS')).toBe('Mia hat deinem Flug Kudos gegeben');

  await choose('English');
  expect(await push('COMMENT')).toBe('Mia commented on a flight');
});

test('a new service worker version keeps the push language', async () => {
  await page.goto(origin);
  await ready();
  await choose('Deutsch');

  release = '\n// next version';
  await page.evaluate(async () => {
    const changed = new Promise((done) =>
      navigator.serviceWorker.addEventListener('controllerchange', done, { once: true })
    );
    await (await navigator.serviceWorker.ready).update();
    await changed;
  });
  expect(await push('COMMENT')).toBe('Mia hat einen Flug kommentiert');
});

test('without a stored language a push shows in the browser language', async () => {
  await page.goto(origin);
  await ready();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expect.poll(() => page.evaluate(() => caches.has('app-prefs'))).toBe(true);
  await page.evaluate(() => caches.delete('app-prefs'));
  expect(await push('COMMENT')).toBe('Mia a commenté un vol');
});
