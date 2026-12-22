import { describe, expect, it, vi } from 'vitest';

import type { ClubRoute, ClubRoutePage } from '#lib/sync/api/http';

import { type RouteApi, RouteList } from './routeList.svelte';

const route = (id: string): ClubRoute => ({
  id,
  name: id,
  data: null,
  created: new Date(0),
  author: null,
  mine: false,
  canDelete: false
});

/** Serves `pages` by their position, the token of page 2 is "1". */
const serve = (...pages: string[][]): RouteApi => ({
  listClubRoutes: async (_, token): Promise<ClubRoutePage> => {
    const i = Number(token || 0);
    return { items: pages[i].map(route), next: i + 1 < pages.length ? String(i + 1) : '' };
  },
  deleteClubRoute: async () => {}
});

const ids = (list: RouteList) => list.rows.map((r) => r.id);

describe('RouteList', () => {
  it('appends the next page', async () => {
    const api = serve(['a', 'b'], ['c']);
    const list = new RouteList('club', () => api);

    await list.more();
    expect([ids(list), list.next, list.loaded, list.busy]).toEqual([['a', 'b'], '1', true, false]);

    await list.more(list.next);
    expect([ids(list), list.next]).toEqual([['a', 'b', 'c'], '']);
  });

  it('shows a route once when a page repeats it', async () => {
    const api = serve(['a', 'b'], ['b', 'c', 'c']);
    const list = new RouteList('club', () => api);
    await list.more();
    await list.more(list.next);

    expect(ids(list)).toEqual(['a', 'b', 'c']);
  });

  it('keeps a late page of another club out', async () => {
    const answers: ((p: ClubRoutePage) => void)[] = [];
    const api: RouteApi = { ...serve(), listClubRoutes: () => new Promise((r) => answers.push(r)) };
    const first = new RouteList('one', () => api);
    const late = first.more();
    const second = new RouteList('two', () => api);
    const now = second.more();

    answers[1]({ items: [route('b')], next: '' });
    answers[0]({ items: [route('a')], next: '' });
    await Promise.all([late, now]);

    expect(ids(second)).toEqual(['b']);
  });

  it('removes a deleted route and shows a failure', async () => {
    const api = serve(['a', 'b']);
    const list = new RouteList('club', () => api);
    await list.more();

    await list.remove('a');
    expect(ids(list)).toEqual(['b']);

    api.deleteClubRoute = vi.fn().mockRejectedValue(new Error('no'));
    await list.remove('b');
    expect([ids(list), list.error !== '']).toEqual([['b'], true]);
  });
});
