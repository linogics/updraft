import { timestampFromDate } from '@bufbuild/protobuf/wkt';
import { Code, ConnectError } from '@connectrpc/connect';
import { describe, expect, it } from 'vitest';

import { Feature } from '../gen/updraft/v1alpha1/meta_pb';
import { NotificationChannel, NotificationKind, SocialService } from '../gen/updraft/v1alpha1/social_pb';
import { withFake } from './fake-features';
import { SyncApi } from './http';
import { createMemoryServer } from './memory-server';

const at = new Date('2026-07-15T10:00:00Z');
const calls: unknown[] = [];
const rec = (entry: unknown[]) => {
  calls.push(entry);
  return {};
};

const kit = createMemoryServer({ tokens: { a: 'acc-a' }, clubs: { c1: { name: 'Alps', members: ['acc-a'] } } });
const handle = withFake(kit, {
  features: [Feature.SOCIAL, Feature.NOTIFICATIONS],
  routes: (router) =>
    router
      .rpc(SocialService.method.addKudos, (req) => rec(['addKudos', req.clubId, req.key]))
      .rpc(SocialService.method.removeKudos, (req) => rec(['removeKudos', req.clubId, req.key]))
      .rpc(SocialService.method.addCommentKudos, (req) => rec(['addCommentKudos', req.clubId, req.commentId]))
      .rpc(SocialService.method.removeCommentKudos, (req) => rec(['removeCommentKudos', req.clubId, req.commentId]))
      .rpc(SocialService.method.listComments, (req) => ({
        nextPageToken: req.pageToken || req.pageSize !== 20 ? '' : 'c2',
        comments: [
          {
            id: 'x1',
            author: { id: 'acc-a', name: 'Pia' },
            text: 'hi',
            createTime: timestampFromDate(at),
            kudosCount: 2,
            kudosGiven: true
          },
          {
            id: 'x2',
            text: 'bye',
            createTime: timestampFromDate(at),
            updateTime: timestampFromDate(at),
            mentionIds: ['acc-a']
          }
        ],
        topComments: req.pageToken ? [] : [{ id: 'x1', text: 'hi', kudosCount: 2 }]
      }))
      .rpc(SocialService.method.addComment, (req) => {
        if (!req.text) throw new ConnectError('empty', Code.InvalidArgument);

        calls.push(['addComment', req.text, req.mentionIds]);
        return { comment: { id: 'n1', author: { id: 'acc-a', name: 'Pia' }, text: req.text } };
      })
      .rpc(SocialService.method.editComment, (req) => ({ comment: { id: req.commentId, text: req.text } }))
      .rpc(SocialService.method.deleteComment, (req) => rec(['deleteComment', req.commentId]))
      .rpc(SocialService.method.listNotifications, (req) => ({
        notifications: [
          {
            id: 'n2',
            kind: NotificationKind.MENTION,
            clubId: 'c1',
            key: 'k1',
            actor: { id: 'acc-b', name: 'Ben' },
            createTime: timestampFromDate(at),
            read: false
          },
          {
            id: 'n3',
            kind: NotificationKind.KUDOS,
            clubId: 'c1',
            key: 'k1',
            commentId: 'x1',
            read: true,
            hasTrack: true
          }
        ],
        nextPageToken: req.pageToken ? '' : 'p2',
        unreadCount: 3
      }))
      .rpc(SocialService.method.markNotificationsRead, (req) => rec(['read', req.notificationId]))
      .rpc(SocialService.method.registerPush, (req) => rec(['push', req.endpoint, req.p256dh, req.auth]))
      .rpc(SocialService.method.unregisterPush, (req) => rec(['unpush', req.endpoint]))
      .rpc(SocialService.method.getNotificationSettings, () => ({
        channels: [NotificationChannel.PUSH],
        settings: [{ kind: NotificationKind.COMMENT, channel: NotificationChannel.PUSH, enabled: false }]
      }))
      .rpc(SocialService.method.updateNotificationSettings, (req) => ({ settings: req.settings }))
});
const api = new SyncApi({ url: 'http://sync.test', token: () => 'a', fetch: (i, n) => handle(new Request(i, n)) });

describe('SyncApi social', () => {
  it('sends kudos and comment calls', async () => {
    await api.addKudos('c1', 'k1');
    await api.removeKudos('c1', 'k1');
    await api.addCommentKudos('c1', 'x1');
    await api.removeCommentKudos('c1', 'x1');
    await api.deleteComment('c1', 'x1');
    const added = await api.addComment('c1', 'k1', 'hello', ['acc-b']);

    expect(added).toMatchObject({ id: 'n1', text: 'hello', author: { id: 'acc-a', name: 'Pia' } });
    expect(calls).toEqual([
      ['addKudos', 'c1', 'k1'],
      ['removeKudos', 'c1', 'k1'],
      ['addCommentKudos', 'c1', 'x1'],
      ['removeCommentKudos', 'c1', 'x1'],
      ['deleteComment', 'x1'],
      ['addComment', 'hello', ['acc-b']]
    ]);
    await expect(api.addComment('c1', 'k1', '', [])).rejects.toMatchObject({ code: Code.InvalidArgument });
  });

  it('maps comments, a former member, the edit time and the top comments', async () => {
    const { items: list, next, top } = await api.listComments('c1', 'k1');

    expect(next).toBe('c2');
    expect(top).toMatchObject([{ id: 'x1', kudos: 2, given: false }]);
    expect(await api.listComments('c1', 'k1', 'c2')).toMatchObject({ next: '', top: [] });
    // The top block asks a first page of one comment again after a kudos, and that still carries the whole top.
    expect(await api.listComments('c1', 'k1', '', 1)).toMatchObject({ next: '', top: [{ id: 'x1', kudos: 2 }] });
    expect(list[0]).toEqual({
      id: 'x1',
      author: { id: 'acc-a', name: 'Pia' },
      text: 'hi',
      created: at,
      updated: null,
      mentionIds: [],
      kudos: 2,
      given: true
    });
    expect(list[1]).toMatchObject({ author: null, updated: at, mentionIds: ['acc-a'], kudos: 0, given: false });
    expect((await api.editComment('c1', 'x1', 'new', [])).text).toBe('new');
  });

  it('maps notifications with paging and the unread count', async () => {
    const page = await api.listNotifications('', 20);

    expect(page).toEqual({
      items: [
        {
          id: 'n2',
          kind: 'mention',
          clubId: 'c1',
          key: 'k1',
          commentId: '',
          actor: 'Ben',
          time: at,
          read: false,
          hasTrack: false,
          gliderName: '',
          checkDate: ''
        },
        {
          id: 'n3',
          kind: 'kudos',
          clubId: 'c1',
          key: 'k1',
          commentId: 'x1',
          actor: '',
          time: new Date(0),
          read: true,
          hasTrack: true,
          gliderName: '',
          checkDate: ''
        }
      ],
      next: 'p2',
      unread: 3
    });
    expect((await api.listNotifications('p2', 20)).next).toBe('');
    await api.markNotificationsRead('n2');
    await api.registerPush('https://push/1', 'pk', 'au');
    await api.unregisterPush('https://push/1');
    expect(calls.slice(-3)).toEqual([
      ['read', 'n2'],
      ['push', 'https://push/1', 'pk', 'au'],
      ['unpush', 'https://push/1']
    ]);
  });

  it('reads and writes the notification settings', async () => {
    expect(await api.getNotificationSettings()).toEqual({
      channels: ['push'],
      settings: [{ kind: 'comment', channel: 'push', enabled: false }]
    });
    expect(await api.updateNotificationSettings([{ kind: 'mention', channel: 'push', enabled: true }])).toEqual([
      { kind: 'mention', channel: 'push', enabled: true }
    ]);
  });
});
