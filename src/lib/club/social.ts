import { fromJson } from '@bufbuild/protobuf';

import { m } from '../paraglide/messages';
import type { Locale } from '../paraglide/runtime';
import type {
  ChannelName,
  ClubComment,
  ClubRole,
  NotificationKindName,
  NotificationSettingEntry,
  SettingsData
} from '../sync/api/http';
import { NotificationKind, NotificationSchema } from '../sync/gen/updraft/v1alpha1/social_pb';
import { formatDate } from '../ui/format';

export const MAX_COMMENT = 2000;

export interface Mention {
  id: string;
  name: string;
}

/** Length in code points, like the server counts characters, so an emoji is one. */
export const commentLength = (text: string): number => [...text.trim()].length;

/** The trimmed text must be 1 to 2000 characters, like the server demands. */
export const canSendComment = (text: string): boolean => {
  const n = commentLength(text);
  return n > 0 && n <= MAX_COMMENT;
};

type Kudos = { id: string; kudos: number; given: boolean };

/** Puts the kudos state of comment `id` into `list`. */
export const withKudos = <T extends Kudos>(list: T[], id: string, given: boolean, kudos: number): T[] =>
  list.map((x) => (x.id === id ? { ...x, given, kudos } : x));

/**
 * The top comments rule of the spec: 2 kudos or more, most first, equal counts newest first like the pages, at most 3.
 * Ranks the server top and the loaded comments together, so a comment that reached 2 kudos since is taken in.
 */
export const rankTop = <T extends Kudos & { created: Date }>(top: T[], loaded: T[] = []): T[] =>
  [...new Map([...top, ...loaded].map((x) => [x.id, x])).values()]
    .filter((x) => x.kudos >= 2)
    .sort((a, b) => b.kudos - a.kudos || b.created.getTime() - a.created.getTime())
    .slice(0, 3);

/** The author, the owner of the flight and the admins and the owner of the club. A former member's comment has no author. */
export const canDeleteComment = (
  comment: Pick<ClubComment, 'author'>,
  userId: string,
  role: ClubRole,
  flightOwner: boolean
): boolean => comment.author?.id === userId || flightOwner || role === 'admin' || role === 'owner';

/** Ids of the picked members whose `@name` is still in the text and not the start of a longer name. */
export const mentionIdsIn = (text: string, picked: Mention[]): string[] => [
  ...new Set(
    picked
      .filter((p) =>
        new RegExp(`@${p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_-])`, 'u').test(text)
      )
      .map((p) => p.id)
  )
];

/**
 * The ids to send for an edit: the picked ones and the ones the comment already had. A known name must still be in
 * the text. An id with no known name stays, because the member list may not be loaded.
 */
export function mentionIdsFor(text: string, picked: Mention[], initialIds: string[], members: Mention[]): string[] {
  const named = new Map(members.map((x) => [x.id, x]));
  const known = [...picked, ...initialIds.flatMap((id) => named.get(id) ?? [])];
  const unknown = initialIds.filter((id) => !named.has(id) && !picked.some((p) => p.id === id));
  return [...new Set([...mentionIdsIn(text, known), ...unknown])];
}

/** The word after the last `@` before the caret, when that `@` starts a word. */
export function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const start = before.lastIndexOf('@');
  if (start < 0 || (start > 0 && !/\s/.test(before[start - 1]))) return null;

  const query = before.slice(start + 1);
  return /\s/.test(query) ? null : { start, query };
}

/** Replaces the typed `@word` with `@name` and a space, and gives the caret behind it. */
export function applyMention(
  text: string,
  at: { start: number; query: string },
  name: string
): { text: string; caret: number } {
  const rest = text.slice(at.start + 1 + at.query.length);
  const inserted = `@${name}${rest.startsWith(' ') ? '' : ' '}`;
  return { text: text.slice(0, at.start) + inserted + rest, caret: at.start + 1 + name.length + 1 };
}

const TEXT: Record<
  NotificationKindName,
  (p: { actor: string; glider: string; date: string }, o?: { locale?: Locale }) => string
> = {
  flight_shared: (p, o) => m.social_notif_flight_shared(p, o),
  comment: (p, o) => m.social_notif_comment(p, o),
  mention: (p, o) => m.social_notif_mention(p, o),
  application: (p, o) => m.social_notif_application(p, o),
  kudos: (p, o) => m.social_notif_kudos(p, o),
  announcement: (p, o) => m.social_notif_announcement(p, o),
  event: (p, o) => m.social_notif_event(p, o),
  glider_check: (p, o) => m.social_notif_glider_check(p, o)
};

/** `commentId` is set for a kudos on a comment, `check` for a glider check. Without a `locale` the active one applies. */
export const notificationText = (
  kind: NotificationKindName,
  actor: string,
  commentId = '',
  locale?: Locale,
  check = { gliderName: '', checkDate: '' }
): string => {
  const o = { locale };
  const p = {
    actor: actor || m.social_someone(o),
    glider: check.gliderName,
    date: formatDate(check.checkDate, locale)
  };
  return kind === 'kudos' && commentId ? m.social_notif_comment_kudos(p, o) : TEXT[kind](p, o);
};

const KIND_OF_PB: Partial<Record<NotificationKind, NotificationKindName>> = {
  [NotificationKind.FLIGHT_SHARED]: 'flight_shared',
  [NotificationKind.COMMENT]: 'comment',
  [NotificationKind.APPLICATION]: 'application',
  [NotificationKind.MENTION]: 'mention',
  [NotificationKind.KUDOS]: 'kudos',
  [NotificationKind.ANNOUNCEMENT]: 'announcement',
  [NotificationKind.EVENT]: 'event',
  [NotificationKind.GLIDER_CHECK]: 'glider_check'
};

/**
 * The app link of a notification. A glider check opens the logbook. An application opens the club management. The
 * others open the flight in the studio when it has a track, else in the club page.
 */
export function notificationHref(
  n: { kind: NotificationKindName; clubId: string; key: string },
  hasTrack = false
): string {
  if (n.kind === 'glider_check') return '/';

  const q = new URLSearchParams({ club: n.clubId });
  if (n.kind === 'application') q.set('view', 'manage');
  else if (n.key && hasTrack) return `/studio?${new URLSearchParams({ club: n.clubId, key: n.key })}`;
  else if (n.key) q.set('flight', n.key);

  return `/club?${q}`;
}

/** What the service worker shows for a push message, null when the payload is not a known notification. */
export function pushNotification(
  json: unknown,
  locale?: Locale
): { title: string; body: string; tag: string; url: string } | null {
  try {
    const n = fromJson(NotificationSchema, json as never, { ignoreUnknownFields: true });
    const kind = KIND_OF_PB[n.kind];
    if (!kind || !n.id) return null;

    return {
      title: 'updraft',
      body: notificationText(kind, n.actor?.name ?? '', '', locale, n),
      tag: n.id,
      url: notificationHref({ kind, clubId: n.clubId, key: n.key }, n.hasTrack)
    };
  } catch {
    return null;
  }
}

/** The kinds a pilot can switch. KUDOS only shows in the list. */
const SETTING_KINDS = [
  'flight_shared',
  'comment',
  'mention',
  'application',
  'announcement',
  'event',
  'glider_check'
] as const satisfies NotificationKindName[];

/** Not every server has these, so their switches only show when it lists them. */
const OPTIONAL_KINDS: NotificationKindName[] = ['announcement', 'event', 'glider_check'];

export interface SettingsRow {
  kind: (typeof SETTING_KINDS)[number];
  enabled: Partial<Record<ChannelName, boolean>>;
}

/** One row per switchable kind. An entry the server does not list counts as on, like a new account. */
export function matrixOf(data: SettingsData): { channels: ChannelName[]; rows: SettingsRow[] } {
  return {
    channels: data.channels,
    rows: SETTING_KINDS.filter(
      (kind) => !OPTIONAL_KINDS.includes(kind) || data.settings.some((s) => s.kind === kind)
    ).map((kind) => ({
      kind,
      enabled: Object.fromEntries(
        data.channels.map((c) => [c, data.settings.find((s) => s.kind === kind && s.channel === c)?.enabled ?? true])
      )
    }))
  };
}

export function setEntry(
  data: SettingsData,
  kind: NotificationKindName,
  channel: ChannelName,
  enabled: boolean
): SettingsData {
  const entry: NotificationSettingEntry = { kind, channel, enabled };
  return {
    ...data,
    settings: [...data.settings.filter((s) => s.kind !== kind || s.channel !== channel), entry]
  };
}

/** The server key of Web Push is base64url, `subscribe` wants bytes. */
export function vapidKey(key: string): Uint8Array<ArrayBuffer> {
  const bin = atob(
    key
      .replaceAll('-', '+')
      .replaceAll('_', '/')
      .padEnd(Math.ceil(key.length / 4) * 4, '=')
  );
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
