import type { Page } from '@playwright/test';

import { type Fake, withFake } from '../src/lib/sync/api/fake-features';
import { type Item, SyncApi } from '../src/lib/sync/api/http';
import { createMemoryServer, type MemoryServerOptions } from '../src/lib/sync/api/memory-server';

export const SERVER = 'http://localhost:8090';
export const EMAIL = 'pilot@test.local';
export const PASSWORD = 'secret-pass-1';
export const NAME = 'Test Pilot';
export const TOKEN = 'token-a';
export const OTHER_TOKEN = 'token-b';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': '*',
  'access-control-expose-headers': '*'
};

/**
 * Serves the in-memory reference server of the server spec on `SERVER`. It is spec exact, so the app is tested
 * against the same behavior as the contract suite. `fake` adds RPCs of features the kit does not offer. `writes` lists every write call of the signed in pilot.
 */
export async function mockServer(page: Page, { fake, ...extra }: Partial<MemoryServerOptions> & { fake?: Fake } = {}) {
  const kit = createMemoryServer({
    tokens: { [TOKEN]: 'account-a', [OTHER_TOKEN]: 'account-b' },
    password: { identity: EMAIL, password: PASSWORD, token: TOKEN, name: NAME },
    ...extra
  });
  const handle = fake ? withFake(kit, fake) : kit;
  const writes: string[] = [];

  await page.route(`${SERVER}/**`, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });

    const path = new URL(req.url()).pathname;
    const authed = req.headers().authorization === `Bearer ${TOKEN}`;
    if (authed && /\/SyncService\/(Put|Delete)/.test(path)) writes.push(path.split('/').pop() ?? '');

    const body = req.postDataBuffer();
    const res = await handle(
      new Request(req.url(), {
        method: req.method(),
        headers: req.headers(),
        body: body && !['GET', 'HEAD'].includes(req.method()) ? new Uint8Array(body) : undefined
      })
    );
    const headers = Object.fromEntries(res.headers);
    await route.fulfill({
      status: res.status,
      headers: { ...headers, ...CORS },
      body: Buffer.from(await res.arrayBuffer())
    });
  });

  const api = (token: string) =>
    new SyncApi({ url: SERVER, token: () => token, fetch: (i, init) => handle(new Request(i, init)) });

  /** The other pilot, for seeding the server. */
  const other = api(OTHER_TOKEN);
  const me = api(TOKEN);

  /** What the signed in pilot has stored, for checks. */
  const feed = async (collection: 'flights' | 'camera-paths' | 'routes') => {
    const items: Item[] = [];
    await me.listChanges(collection, null, 100, (p) => void items.push(...p.items));
    return items;
  };

  return { handle, writes, other, me, feed };
}
