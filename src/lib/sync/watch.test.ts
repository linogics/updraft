import { describe, expect, it, vi } from 'vitest';

import { withFake } from './api/fake-features';
import { SyncApi } from './api/http';
import { Feature } from './gen/updraft/v1alpha1/meta_pb';
import { Collection, SyncService } from './gen/updraft/v1alpha1/sync_pb';
import { BASE, newServer, serverFetch, TOKEN_A } from './testing';
import { watch } from './watch';

type Event = {
  feed:
    | { case: 'collection'; value: Collection }
    | { case: 'clubId'; value: string }
    | { case: 'notifications'; value: true }
    | { case: 'gliderDesigns'; value: true };
  cursor: string;
};

/** A server whose stream sends `streams[n]` on the n-th call and then ends. A missing entry fails the call. */
function serve(streams: (Event[] | undefined)[]) {
  let calls = 0;
  const handle = withFake(newServer(), {
    features: [Feature.WATCH],
    routes: (router) =>
      router.rpc(SyncService.method.watchChanges, async function* () {
        const events = streams[calls++];
        if (!events) throw new Error('down');
        yield* events;
      })
  });

  return { api: new SyncApi({ url: BASE, token: () => TOKEN_A, fetch: serverFetch(handle) }), calls: () => calls };
}

const collection = (value: Collection, cursor: string): Event => ({ feed: { case: 'collection', value }, cursor });

describe('watch', () => {
  it('pulls on a new cursor, skips a seen one, tells the club and the notifications and opens the stream again', async () => {
    const { api, calls } = serve([
      [
        collection(Collection.FLIGHTS, '5'),
        collection(Collection.ROUTES, '7'),
        { feed: { case: 'clubId', value: 'c1' }, cursor: '9' },
        { feed: { case: 'notifications', value: true }, cursor: '' },
        { feed: { case: 'gliderDesigns', value: true }, cursor: '' }
      ],
      [collection(Collection.PREFS, '2')]
    ]);
    const pull = vi.fn();
    const club = vi.fn();
    const notifications = vi.fn();
    const gliderDesigns = vi.fn();
    const waits: number[] = [];
    let stop = () => {};

    await new Promise<void>((resolve) => {
      stop = watch(
        api,
        { pull, club, notifications, gliderDesigns, seen: async (c, cursor) => c === 'routes' && cursor === '7' },
        async (ms) => {
          waits.push(ms);
          if (calls() === 2) resolve();
        }
      );
    });
    stop();

    expect(pull).toHaveBeenCalledTimes(2);
    expect(club).toHaveBeenCalledWith('c1');
    expect(notifications).toHaveBeenCalledTimes(1);
    expect(gliderDesigns).toHaveBeenCalledTimes(1);
    expect(waits).toEqual([1000, 1000]);
  });

  it('waits longer after each failure and stops when asked', async () => {
    const { api, calls } = serve([]);
    const waits: number[] = [];
    let stop = () => {};

    await new Promise<void>((resolve) => {
      stop = watch(
        api,
        { pull: () => {}, club: () => {}, notifications: () => {}, gliderDesigns: () => {}, seen: async () => false },
        async (ms) => {
          waits.push(ms);
          if (waits.length === 7) {
            stop();
            resolve();
          }
        }
      );
    });
    await new Promise((r) => setTimeout(r, 10));

    expect(waits).toEqual([2000, 4000, 8000, 16000, 32000, 60000, 60000]);
    expect(calls()).toBe(7);
  });
});
