import { timestampFromDate } from '@bufbuild/protobuf/wkt';
import { Code, ConnectError } from '@connectrpc/connect';
import type { Page } from '@playwright/test';

import { type Fake, withFake } from '../src/lib/sync/api/fake-features';
import { type Item, SyncApi } from '../src/lib/sync/api/http';
import { createMemoryServer, type MemoryServerOptions } from '../src/lib/sync/api/memory-server';
import { ClubRouteService } from '../src/lib/sync/gen/updraft/v1alpha1/club_route_pb';
import { ClubTaskService } from '../src/lib/sync/gen/updraft/v1alpha1/club_task_pb';
import { Feature } from '../src/lib/sync/gen/updraft/v1alpha1/meta_pb';
import { NotificationKind, SocialService } from '../src/lib/sync/gen/updraft/v1alpha1/social_pb';

export const SERVER = 'http://localhost:8090';
export const EMAIL = 'pilot@test.local';
export const PASSWORD = 'secret-pass-1';
export const NAME = 'Test Pilot';
export const TOKEN = 'token-a';
const OTHER_TOKEN = 'token-b';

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
  const feed = async (collection: 'flights' | 'camera-paths' | 'routes' | 'gliders') => {
    const items: Item[] = [];
    await me.listChanges(collection, null, 100, (p) => void items.push(...p.items));
    return items;
  };

  return { handle, writes, other, me, feed };
}

const EDITED = new Date('2026-07-15T11:00:00Z');

/** The signed in pilot of `mockServer`, as the account the fake social service writes comments for. */
const SELF = { id: 'account-a', name: NAME };

/** The pilot who shared the flight of the social tests. */
const OTHER = { id: 'account-b', name: 'Ranked Pilot' };

/** A comment of `OTHER` on every flight, with the kudos it already has. */
export type SeedComment = { text: string; kudos: number };

/**
 * A fake `SocialService` the kit does not offer, with state so that a reload sees what the pilot did.
 * `unread` seeds the bell, `seed` the first comments of every flight. `commentKudos` is by comment id.
 */
export function socialFake({ unread = 0, seed = [] }: { unread?: number; seed?: SeedComment[] } = {}) {
  const kudos = new Set<string>();
  const commentKudos = new Map<string, { count: number; given: boolean }>();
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

  const seeded = seed.map((c, i) => ({
    id: `seed${i + 1}`,
    author: OTHER,
    text: c.text,
    mentionIds: [],
    edited: false
  }));
  seed.forEach((c, i) => commentKudos.set(`seed${i + 1}`, { count: c.kudos, given: false }));
  const giveKudos = (id: string, given: boolean) => {
    const k = commentKudos.get(id) ?? { count: 0, given: false };
    if (k.given !== given) commentKudos.set(id, { count: k.count + (given ? 1 : -1), given });
    return {};
  };

  const fake: Fake = {
    features: [Feature.SOCIAL, Feature.NOTIFICATIONS],
    routes: (router) =>
      router
        .rpc(SocialService.method.addKudos, (req) => (kudos.add(req.key), {}))
        .rpc(SocialService.method.removeKudos, (req) => (kudos.delete(req.key), {}))
        .rpc(SocialService.method.addCommentKudos, (req) => giveKudos(req.commentId, true))
        .rpc(SocialService.method.removeCommentKudos, (req) => giveKudos(req.commentId, false))
        .rpc(SocialService.method.listComments, (req) => {
          const list = [...seeded, ...comments.filter((c) => c.key === req.key)].toReversed().map((c) => ({
            id: c.id,
            author: c.author,
            text: c.text,
            mentionIds: c.mentionIds,
            createTime: timestampFromDate(new Date('2026-07-15T10:00:00Z')),
            updateTime: c.edited ? timestampFromDate(EDITED) : undefined,
            kudosCount: commentKudos.get(c.id)?.count ?? 0,
            kudosGiven: commentKudos.get(c.id)?.given ?? false
          }));
          // The page token is the offset of the page, so a page past the first can leave a top comment out.
          const from = Number(req.pageToken || 0);
          const to = req.pageSize ? from + req.pageSize : list.length;
          const top = list
            .filter((c) => c.kudosCount >= 2)
            .toSorted((a, b) => b.kudosCount - a.kudosCount)
            .slice(0, 3);
          return {
            comments: list.slice(from, to),
            nextPageToken: to < list.length ? String(to) : '',
            topComments: from ? [] : top
          };
        })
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
            actor: OTHER,
            createTime: timestampFromDate(new Date('2026-07-15T12:00:00Z')),
            read: unreadCount === 0
          }))
        }))
        .rpc(SocialService.method.markNotificationsRead, () => ((unreadCount = 0), {}))
  };

  return { fake, kudos, commentKudos, comments };
}

/** A fake `ClubRouteService` the kit does not offer. `routes` is what the server holds, a test may seed it.
 * A page holds `pageSize` routes. */
export function routeFake({ pageSize = 50 } = {}) {
  type Stored = { clubId: string; id: string; name: string; data: Uint8Array; author?: typeof SELF; canDelete?: false };
  const routes: Stored[] = [];
  const fake: Fake = {
    features: [Feature.CLUB_ROUTES],
    routes: (router) =>
      router
        .rpc(ClubRouteService.method.listClubRoutes, (req) => {
          const all = routes.filter((r) => r.clubId === req.clubId).toReversed();
          const end = Number(req.pageToken || 0) + pageSize;
          return {
            routes: all.slice(end - pageSize, end).map((r) => ({
              ...r,
              createTime: timestampFromDate(new Date('2026-07-15T10:00:00Z')),
              mine: r.author?.id === SELF.id,
              canDelete: r.canDelete ?? true
            })),
            nextPageToken: end < all.length ? String(end) : ''
          };
        })
        .rpc(ClubRouteService.method.shareRoute, (req) => {
          routes.push({ clubId: req.clubId, id: req.id, name: req.name, data: req.data, author: SELF });
          return { route: { id: req.id } };
        })
        .rpc(ClubRouteService.method.deleteClubRoute, (req) => {
          routes.splice(
            routes.findIndex((r) => r.id === req.id),
            1
          );
          return {};
        })
  };

  return { fake, routes };
}

type StoredTask = {
  clubId: string;
  id: string;
  name: string;
  data: Uint8Array;
  firstDay: string;
  lastDay: string;
};

type Entry = {
  rank: number;
  pilot: { id: string; name: string };
  key: string;
  inGoal: boolean;
  distanceKm: number;
  timeMs?: bigint;
};

/** A fake `ClubTaskService` and `ClubRouteService`. `tasks` and `routes` are what the server holds, `results` the
 * entries by task id. The first `lost` creations are stored but answer with an error. */
export function taskFake({ pageSize = 50, lost = 0 } = {}) {
  const club = routeFake();
  const tasks: StoredTask[] = [];
  const results: Record<string, Entry[]> = {};
  const created: string[] = [];
  const fake: Fake = {
    features: [...club.fake.features, Feature.CLUB_TASKS],
    routes: (router) => {
      club.fake.routes(router);
      router
        .rpc(ClubTaskService.method.listClubTasks, (req) => {
          const all = tasks
            .filter((t) => t.clubId === req.clubId)
            .toSorted((a, b) => b.firstDay.localeCompare(a.firstDay));
          const end = Number(req.pageToken || 0) + pageSize;
          return { tasks: all.slice(end - pageSize, end), nextPageToken: end < all.length ? String(end) : '' };
        })
        .rpc(ClubTaskService.method.createClubTask, (req) => {
          const { clubId, id, name, data, firstDay, lastDay } = req;
          created.push(id);
          if (!tasks.some((t) => t.id === id)) tasks.push({ clubId, id, name, data, firstDay, lastDay });
          if (created.length <= lost) throw new ConnectError('lost', Code.Unavailable);

          return { task: { id } };
        })
        .rpc(ClubTaskService.method.deleteClubTask, (req) => {
          tasks.splice(
            tasks.findIndex((t) => t.id === req.id),
            1
          );
          return {};
        })
        .rpc(ClubTaskService.method.getClubTaskResults, (req) => ({
          entries: results[req.id] ?? [],
          analysisVersion: '1.0.0'
        }));
    }
  };

  return { fake, tasks, results, created, routes: club.routes };
}
