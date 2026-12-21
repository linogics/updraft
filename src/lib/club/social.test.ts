import { describe, expect, it } from 'vitest';

import { type SettingsData } from '../sync/api/http';
import {
  applyMention,
  canDeleteComment,
  canSendComment,
  commentLength,
  matrixOf,
  mentionIdsFor,
  mentionIdsIn,
  mentionQuery,
  notificationHref,
  notificationText,
  pushNotification,
  rankTop,
  setEntry,
  vapidKey,
  withKudos
} from './social';

const pia = { id: 'p', name: 'Pia' };
const ben = { id: 'b', name: 'Ben Ho' };

describe('mentions', () => {
  it('keeps only ids whose @name is still in the text', () => {
    expect(mentionIdsIn('hi @Pia and @Ben Ho!', [pia, ben])).toEqual(['p', 'b']);
    expect(mentionIdsIn('hi @Pia', [pia, ben])).toEqual(['p']);
    expect(mentionIdsIn('hi Pia', [pia])).toEqual([]);
    expect(mentionIdsIn('@Pia @Pia', [pia, pia])).toEqual(['p']);
  });

  it('does not match a longer name', () => {
    const ann = { id: 'a', name: 'Ann' };
    const anna = { id: 'n', name: 'Anna' };

    expect(mentionIdsIn('hi @Anna', [ann, anna])).toEqual(['n']);
    expect(mentionIdsIn('hi @Ann, @Anna-Lee', [ann, anna])).toEqual(['a']);
    expect(mentionIdsIn('mail@Ann.x', [ann])).toEqual(['a']);
    expect(mentionIdsIn('@Ann_x', [ann])).toEqual([]);
  });

  it('keeps the ids of an edited comment when the members are not loaded', () => {
    expect(mentionIdsFor('hi', [], ['x'], [])).toEqual(['x']);
    expect(mentionIdsFor('hi', [], ['p'], [pia])).toEqual([]);
    expect(mentionIdsFor('hi @Pia', [], ['p'], [pia])).toEqual(['p']);
    expect(mentionIdsFor('hi @Ben Ho', [ben], ['x'], [])).toEqual(['b', 'x']);
  });

  it('finds the word being typed after an @', () => {
    expect(mentionQuery('hi @Be', 6)).toEqual({ start: 3, query: 'Be' });
    expect(mentionQuery('hi @', 4)).toEqual({ start: 3, query: '' });
    expect(mentionQuery('a@b', 3)).toBeNull();
    expect(mentionQuery('hi @Be x', 8)).toBeNull();
  });

  it('inserts the picked name and moves the caret behind it', () => {
    expect(applyMention('hi @Be later', { start: 3, query: 'Be' }, 'Ben Ho')).toEqual({
      text: 'hi @Ben Ho later',
      caret: 11
    });
  });
});

describe('comments', () => {
  it('allows 1 to 2000 characters after trimming', () => {
    expect(canSendComment('  ')).toBe(false);
    expect(canSendComment(' a ')).toBe(true);
    expect(canSendComment('a'.repeat(2000))).toBe(true);
    expect(canSendComment('a'.repeat(2001))).toBe(false);
    expect(canSendComment('😀'.repeat(1500))).toBe(true);
    expect(canSendComment('😀'.repeat(2001))).toBe(false);
    expect(commentLength(' 😀a ')).toBe(2);
  });

  it('lets the author, the flight owner and club admins delete', () => {
    const c = { author: { id: 'p', name: 'Pia' } };

    expect(canDeleteComment(c, 'p', 'member', false)).toBe(true);
    expect(canDeleteComment(c, 'x', 'member', false)).toBe(false);
    expect(canDeleteComment(c, 'x', 'member', true)).toBe(true);
    expect(canDeleteComment(c, 'x', 'admin', false)).toBe(true);
    expect(canDeleteComment({ author: null }, 'x', 'owner', false)).toBe(true);
    expect(canDeleteComment({ author: null }, 'x', 'member', false)).toBe(false);
  });
});

describe('top comments', () => {
  // Page order is newest first, so a later position in `order` is an older comment.
  const order = 'abcdefgh';
  const c = (id: string, kudos: number) => ({
    id,
    kudos,
    given: false,
    created: new Date(Date.UTC(2026, 0, 1) - order.indexOf(id) * 1000)
  });

  it('moves the new kudos state into the list', () => {
    expect(withKudos([c('a', 2), c('b', 3)], 'a', true, 3)).toEqual([{ ...c('a', 3), given: true }, c('b', 3)]);
  });

  it('keeps comments with 2 kudos or more, most first, equal counts in page order', () => {
    expect(rankTop([c('a', 2), c('b', 4), c('c', 1), c('d', 4)]).map((x) => x.id)).toEqual(['b', 'd', 'a']);
  });

  it('ranks from page order again after a change, so ties follow the page', () => {
    const page = [c('a', 5), c('b', 3), c('c', 4)];
    expect(rankTop(withKudos(page, 'b', true, 4)).map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('top comments from loaded comments', () => {
  const order = 'abcdefgh';
  const c = (id: string, kudos: number) => ({
    id,
    kudos,
    given: false,
    created: new Date(Date.UTC(2026, 0, 1) - order.indexOf(id) * 1000)
  });
  const ids = (x: { id: string }[]) => x.map((y) => y.id);

  it('takes in a loaded comment that reached 2 kudos', () => {
    expect(ids(rankTop([c('a', 3)], [c('d', 2), c('c', 0)]))).toEqual(['a', 'd']);
  });

  it('keeps equal counts in page order across both lists, even when loaded is oldest first', () => {
    expect(ids(rankTop([c('b', 2), c('d', 2)], [c('c', 2), c('a', 2)]))).toEqual(['a', 'b', 'c']);
  });

  it('takes at most 3', () => {
    expect(ids(rankTop([c('a', 2), c('b', 2)], [c('c', 2), c('d', 9)]))).toEqual(['d', 'a', 'b']);
  });

  it('drops a comment that fell below 2 kudos', () => {
    expect(ids(rankTop([c('a', 2)], withKudos([c('a', 2), c('b', 2)], 'a', false, 1)))).toEqual(['b']);
  });
});

describe('notifications', () => {
  it('words each kind with the actor', () => {
    expect(notificationText('comment', 'Ben')).toContain('Ben');
    expect(notificationText('flight_shared', 'Ben')).toContain('Ben');
    expect(notificationText('mention', 'Ben')).toContain('Ben');
    expect(notificationText('kudos', 'Ben')).toContain('Ben');
    expect(notificationText('application', 'Ben')).toContain('Ben');
    expect(notificationText('kudos', 'Ben', 'x1')).toContain('Ben');
    expect(notificationText('kudos', 'Ben', 'x1')).not.toBe(notificationText('kudos', 'Ben'));
  });

  it('turns a push payload into a title, a body, a tag and a link', () => {
    const json = {
      id: 'n1',
      kind: 'NOTIFICATION_KIND_COMMENT',
      clubId: 'c 1',
      key: 'k1',
      actor: { id: 'b', name: 'Ben' }
    };

    expect(pushNotification(json)).toMatchObject({
      tag: 'n1',
      body: notificationText('comment', 'Ben'),
      url: '/club?club=c+1&flight=k1'
    });
    expect(pushNotification({ ...json, hasTrack: true })?.url).toBe('/studio?club=c+1&key=k1');
    expect(pushNotification({ ...json, kind: 'NOTIFICATION_KIND_APPLICATION' })?.url).toBe(
      '/club?club=c+1&view=manage'
    );
    expect(pushNotification({ id: 'n1', kind: 'NOTIFICATION_KIND_UNSPECIFIED' })).toBeNull();
    expect(pushNotification('nope')).toBeNull();

    const de = pushNotification(json, 'de');
    expect(de?.body).toBe(notificationText('comment', 'Ben', '', 'de'));
    expect(de?.body).not.toBe(notificationText('comment', 'Ben', '', 'en'));
  });

  it('names the glider and the date of a check and opens the logbook', () => {
    const json = {
      id: 'n2',
      kind: 'NOTIFICATION_KIND_GLIDER_CHECK',
      gliderName: 'Aspen',
      checkDate: '2027-03-31'
    };
    expect(pushNotification(json, 'en')).toMatchObject({
      body: 'The check of Aspen is due on Mar 31, 2027',
      url: '/'
    });
    expect(pushNotification(json, 'de')?.body).toBe('Der Check von Aspen ist am 31.03.2027 fällig');
  });
});

describe('notification link', () => {
  const n = { kind: 'comment', clubId: 'c 1', key: 'k1' } as const;

  it('opens the studio for a flight with a track and the club page without one', () => {
    expect(notificationHref(n, true)).toBe('/studio?club=c+1&key=k1');
    expect(notificationHref(n)).toBe('/club?club=c+1&flight=k1');
  });

  it('opens the club management for an application', () => {
    expect(notificationHref({ ...n, kind: 'application', key: '' }, true)).toBe('/club?club=c+1&view=manage');
  });
});

describe('settings', () => {
  const data: SettingsData = {
    channels: ['push'],
    settings: [
      { kind: 'comment', channel: 'push', enabled: false },
      { kind: 'mention', channel: 'push', enabled: true }
    ]
  };

  it('builds rows for the four kinds and the offered channels', () => {
    const m = matrixOf(data);

    expect(m.channels).toEqual(['push']);
    expect(m.rows.map((r) => r.kind)).toEqual(['flight_shared', 'comment', 'mention', 'application']);
    expect(m.rows.map((r) => r.enabled.push)).toEqual([true, false, true, true]);
    expect(matrixOf({ channels: [], settings: [] }).channels).toEqual([]);
  });

  it('replaces one entry', () => {
    expect(setEntry(data, 'comment', 'push', true).settings).toContainEqual({
      kind: 'comment',
      channel: 'push',
      enabled: true
    });
    expect(setEntry(data, 'application', 'push', false).settings).toHaveLength(3);
  });
});

describe('web push key', () => {
  it('decodes base64url', () => {
    expect([...vapidKey('AQID_-A')]).toEqual([1, 2, 3, 255, 224]);
  });
});

it('shows switches for announcements and events only when the server lists them', () => {
  const kinds = (settings: Parameters<typeof matrixOf>[0]['settings']) =>
    matrixOf({ channels: ['push'], settings }).rows.map((r) => r.kind);

  expect(kinds([])).not.toContain('announcement');
  expect(kinds([{ kind: 'event', channel: 'push', enabled: true }])).toContain('event');
});
