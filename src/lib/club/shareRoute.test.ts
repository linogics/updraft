import { Code } from '@connectrpc/connect';
import { describe, expect, it, vi } from 'vitest';

import { m } from '#lib/paraglide/messages';
import { ApiError, QuotaError } from '#lib/sync/api/http';

import { routeSharer, shareError } from './shareRoute';

/** A server that records the id of each try and fails the ones `failures` lists, in order. */
function server(...failures: (Error | undefined)[]) {
  const ids: string[] = [];
  const shareClubRoute = vi.fn(async (_: string, id: string) => {
    const failure = failures[ids.push(id) - 1];
    if (failure) throw failure;
  });

  return { ids, share: routeSharer(() => ({ shareClubRoute })) };
}

const data = { points: [] };

describe('routeSharer', () => {
  it('keeps the id of a failed try and takes a new one for other content', async () => {
    const s = server(new Error('lost'));

    await expect(s.share('club', 'Ridge', data)).rejects.toThrow('lost');
    await s.share('club', 'Ridge', data);
    await s.share('club', 'Ridge 2', data);
    await s.share('other', 'Ridge 2', data);

    expect(s.ids[1]).toBe(s.ids[0]);
    expect(new Set(s.ids).size).toBe(3);
  });

  it('repeats the id when the same content is shared again', async () => {
    const s = server();
    await s.share('club', 'Ridge', data);
    await s.share('club', 'Ridge', data);

    expect(s.ids[1]).toBe(s.ids[0]);
  });

  it('takes a new id once when the server says the id is taken', async () => {
    const taken = new ApiError('taken', Code.AlreadyExists);
    const s = server(taken, undefined, taken, taken);

    await s.share('club', 'Ridge', data);
    expect(s.ids[1]).not.toBe(s.ids[0]);
    await expect(s.share('club', 'Ridge', data)).rejects.toBe(taken);
    expect(s.ids).toHaveLength(4);
  });
});

describe('shareError', () => {
  it('says that the club has no room for a route', () => {
    expect(shareError(new QuotaError())).toBe(m.club_route_full());
    expect(shareError(new Error('lost'))).not.toBe(m.club_route_full());
  });
});
