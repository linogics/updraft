import { timestampFromDate } from '@bufbuild/protobuf/wkt';
import type { Page } from '@playwright/test';

import { type Fake, withFake } from '../src/lib/sync/api/fake-features';
import { type Item, SyncApi } from '../src/lib/sync/api/http';
import { createMemoryServer, type MemoryServerOptions } from '../src/lib/sync/api/memory-server';
import { Feature } from '../src/lib/sync/gen/updraft/v1alpha1/meta_pb';
import { NotificationKind, SocialService } from '../src/lib/sync/gen/updraft/v1alpha1/social_pb';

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

const EDITED = new Date('2026-07-15T11:00:00Z');

/** The signed in pilot of `mockServer`, as the account the fake social service writes comments for. */
const SELF = { id: 'account-a', name: NAME };

/**
 * A fake `SocialService` the kit does not offer, with state so that a reload sees what the pilot did.
 * `unread` seeds the bell, `comments` the first comments of every flight.
 */
export function socialFake({ unread = 0 }: { unread?: number } = {}) {
  const kudos = new Set<string>();
  const comments: {
    id: string;
    key: string;
    author: { id: string; name: string };
    text: string;
    mentionIds: string[];
    edited: boolean;
  }[] = [];
  let unreadCount = unread;
  let n = 0;

  const fake: Fake = {
    features: [Feature.SOCIAL, Feature.NOTIFICATIONS],
    routes: (router) =>
      router
        .rpc(SocialService.method.addKudos, (req) => (kudos.add(req.key), {}))
        .rpc(SocialService.method.removeKudos, (req) => (kudos.delete(req.key), {}))
        .rpc(SocialService.method.addCommentKudos, () => ({}))
        .rpc(SocialService.method.removeCommentKudos, () => ({}))
        .rpc(SocialService.method.listComments, (req) => ({
          comments: comments
            .filter((c) => c.key === req.key)
            .toReversed()
            .map((c) => ({
              id: c.id,
              author: c.author,
              text: c.text,
              mentionIds: c.mentionIds,
              createTime: timestampFromDate(new Date('2026-07-15T10:00:00Z')),
              updateTime: c.edited ? timestampFromDate(EDITED) : undefined
            }))
        }))
        .rpc(SocialService.method.addComment, (req) => {
          const c = {
            id: `c${++n}`,
            key: req.key,
            author: SELF,
            text: req.text,
            mentionIds: req.mentionIds,
            edited: false
          };
          comments.push(c);

          return { comment: { id: c.id, author: SELF, text: c.text, mentionIds: c.mentionIds } };
        })
        .rpc(SocialService.method.editComment, (req) => {
          const c = comments.find((x) => x.id === req.commentId);
          if (c) Object.assign(c, { text: req.text, mentionIds: req.mentionIds, edited: true });

          return {
            comment: {
              id: req.commentId,
              author: SELF,
              text: req.text,
              mentionIds: req.mentionIds,
              updateTime: timestampFromDate(EDITED)
            }
          };
        })
        .rpc(SocialService.method.deleteComment, (req) => {
          comments.splice(
            comments.findIndex((x) => x.id === req.commentId),
            1
          );
          return {};
        })
        .rpc(SocialService.method.listNotifications, () => ({
          unreadCount,
          notifications: Array.from({ length: Math.min(unread, 1) }, () => ({
            id: 'n1',
            kind: NotificationKind.MENTION,
            clubId: 'club1',
            key: 'shared-flight',
            actor: { id: 'account-b', name: 'Ranked Pilot' },
            createTime: timestampFromDate(new Date('2026-07-15T12:00:00Z')),
            read: unreadCount === 0
          }))
        }))
        .rpc(SocialService.method.markNotificationsRead, () => ((unreadCount = 0), {}))
  };

  return { fake, kudos, comments };
}
