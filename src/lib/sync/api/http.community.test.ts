import { Code, ConnectError } from '@connectrpc/connect';
import { describe, expect, it } from 'vitest';

import { CommunityService, HighlightKind } from '../gen/updraft/v1alpha1/community_pb';
import { Feature } from '../gen/updraft/v1alpha1/meta_pb';
import { SocialService } from '../gen/updraft/v1alpha1/social_pb';
import { withFake } from './fake-features';
import { SyncApi } from './http';
import { createMemoryServer } from './memory-server';

const seen: Record<string, unknown> = {};
const flight = { id: 'f1', takeoffTime: 5000n, distanceKm: 120, pilotId: 'p1', pilotName: 'Pia', site: 'Fiesch' };
const item = {
  flight,
  pilot: { id: 'p1', name: 'Pia', flights: 3, followed: true },
  highlights: [HighlightKind.DAY_LONGEST, HighlightKind.UNSPECIFIED, HighlightKind.FIRST_100_KM],
  kudosCount: 2,
  commentCount: 1,
  kudosGiven: true
};
const clubItem = {
  pilot: { id: 'p1', name: 'Pia' },
  kudosCount: 3,
  commentCount: 4,
  clubFlight: {
    clubId: 'c1',
    clubName: 'Annecy club',
    flight: { key: 'k1', ownerId: 'acc-p', hasTrack: true, summary: new TextEncoder().encode('{"v":1}') }
  }
};
const kit = createMemoryServer({ tokens: { a: 'acc-a' } });
const handle = withFake(kit, {
  features: [Feature.DISCOVER, Feature.COMMUNITY],
  routes: (router) =>
    router
      .rpc(CommunityService.method.getProfile, () => ({
        enabled: true,
        name: 'Pia',
        pilotId: 'p1',
        showClubFlights: true
      }))
      .rpc(CommunityService.method.updateProfile, (req) => {
        seen.profile = req;
        if (!req.name) throw new ConnectError('name', Code.InvalidArgument);
        return { enabled: req.enabled, name: req.name, pilotId: 'p1', showClubFlights: req.showClubFlights };
      })
      .rpc(CommunityService.method.getPilot, () => ({ pilot: { id: 'p1', name: 'Pia', flights: 3 } }))
      .rpc(CommunityService.method.follow, (req) => {
        seen.follow = req;
        return {};
      })
      .rpc(CommunityService.method.unfollow, (req) => {
        seen.unfollow = req;
        return {};
      })
      .rpc(CommunityService.method.listFollows, () => ({
        follows: [
          { target: { target: { case: 'pilotId', value: 'p1' } }, name: 'Pia' },
          { target: { target: { case: 'clubId', value: 'c1' } }, name: 'Club' },
          { target: { target: { case: 'site', value: 'Fiesch' } }, name: 'Fiesch' },
          { name: 'broken' }
        ]
      }))
      .rpc(CommunityService.method.getFeed, (req) => {
        seen.feed = req;
        return { items: req.includeClubFlights ? [item, clubItem] : [item], nextPageToken: 'n2' };
      })
      .rpc(CommunityService.method.listHighlights, (req) => {
        seen.highlights = req;
        return { items: [item] };
      })
      .rpc(CommunityService.method.blockPilot, (req) => {
        seen.block = req;
        return {};
      })
      .rpc(CommunityService.method.unblockPilot, () => ({}))
      .rpc(CommunityService.method.listBlocks, () => ({ pilots: [{ id: 'p2', name: 'Bob' }] }))
      .rpc(SocialService.method.addKudos, (req) => {
        seen.kudos = req;
        return {};
      })
      .rpc(SocialService.method.removeKudos, () => ({}))
      .rpc(SocialService.method.listComments, (req) => {
        seen.comments = req;
        return { comments: [{ id: 'c1', text: 'nice', author: { id: 'u', name: 'Ann' } }] };
      })
      .rpc(SocialService.method.addComment, (req) => {
        seen.comment = req;
        return { comment: { id: 'c2', text: req.text } };
      })
      .rpc(SocialService.method.deleteComment, (req) => {
        seen.del = req;
        return {};
      })
});
const api = new SyncApi({ url: 'http://sync.test', token: () => 'a', fetch: (i, n) => handle(new Request(i, n)) });

describe('SyncApi community', () => {
  it('announces the feature', async () => {
    expect((await api.capabilities()).features).toContain(Feature.COMMUNITY);
  });

  it('reads and sets the profile', async () => {
    expect(await api.getProfile()).toEqual({ enabled: true, name: 'Pia', pilotId: 'p1', showClubFlights: true });
    expect(await api.updateProfile(false, 'Pia')).toMatchObject({ enabled: false });
    expect(seen.profile).toMatchObject({ enabled: false, name: 'Pia' });
    await expect(api.updateProfile(true, '')).rejects.toMatchObject({ code: Code.InvalidArgument });
    expect(await api.getPilot('p1')).toMatchObject({ name: 'Pia', flights: 3, followed: false });
  });

  it('sends the club flight setting only when given', async () => {
    await api.updateProfile(true, 'Pia');
    expect((seen.profile as { showClubFlights?: boolean }).showClubFlights).toBeUndefined();
    expect(await api.updateProfile(true, 'Pia', true)).toMatchObject({ showClubFlights: true });
    expect(await api.updateProfile(true, 'Pia', false)).toMatchObject({ showClubFlights: false });
    expect(seen.profile).toMatchObject({ showClubFlights: false });
  });

  it('asks for club flights and maps them', async () => {
    expect((await api.getFeed()).items).toHaveLength(1);
    const [, club] = (await api.getFeed('', 20, true)).items;
    expect(seen.feed).toMatchObject({ includeClubFlights: true });
    expect(club.flight).toBeUndefined();
    expect(club).toMatchObject({
      kudos: 3,
      comments: 4,
      highlights: [],
      club: { id: 'c1', name: 'Annecy club', flight: { key: 'k1', hasTrack: true, kudosCount: 0, summary: { v: 1 } } }
    });
  });

  it('follows each kind of target and drops an unreadable follow', async () => {
    await api.follow({ club: 'c1' });
    expect(seen.follow).toMatchObject({ target: { target: { case: 'clubId', value: 'c1' } } });
    await api.unfollow({ site: 'Fiesch' });
    expect(seen.unfollow).toMatchObject({ target: { target: { case: 'site', value: 'Fiesch' } } });
    expect(await api.listFollows()).toEqual([
      { target: { pilot: 'p1' }, name: 'Pia' },
      { target: { club: 'c1' }, name: 'Club' },
      { target: { site: 'Fiesch' }, name: 'Fiesch' }
    ]);
  });

  it('reads the feed and highlights with mapped kinds', async () => {
    const page = await api.getFeed('t', 5);
    expect(seen.feed).toMatchObject({ pageToken: 't', pageSize: 5 });
    expect(page.next).toBe('n2');
    expect(page.items[0]).toMatchObject({
      flight: { id: 'f1', pilotName: 'Pia', site: 'Fiesch', takeoffTime: 5000 },
      pilot: { id: 'p1', name: 'Pia' },
      highlights: ['day_longest', 'first_100km'],
      kudos: 2,
      comments: 1,
      given: true
    });
    await api.listHighlights(['personal_best']);
    expect(seen.highlights).toMatchObject({ kinds: [HighlightKind.PERSONAL_BEST] });
  });

  it('blocks and lists blocks', async () => {
    await api.blockPilot('p2');
    expect(seen.block).toMatchObject({ pilotId: 'p2' });
    await api.unblockPilot('p2');
    expect(await api.listBlocks()).toEqual([{ id: 'p2', name: 'Bob', flights: 0, followed: false }]);
  });

  it('reacts to a public flight with flight_id', async () => {
    await api.addFlightKudos('f1');
    expect(seen.kudos).toMatchObject({ flightId: 'f1', clubId: '', key: '' });
    await api.removeFlightKudos('f1');
    expect((await api.listFlightComments('f1')).items[0]).toMatchObject({ id: 'c1', text: 'nice' });
    expect(seen.comments).toMatchObject({ flightId: 'f1', clubId: '' });
    expect((await api.addFlightComment('f1', 'hi')).id).toBe('c2');
    expect(seen.comment).toMatchObject({ flightId: 'f1', text: 'hi' });
    await api.deleteFlightComment('c2');
    expect(seen.del).toMatchObject({ commentId: 'c2', clubId: '' });
  });
});
