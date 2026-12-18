import type { Follow, FollowTarget } from '../sync/api/http';

export const MAX_SITE_LENGTH = 80;

export type FollowKind = 'pilot' | 'club' | 'site';

export const targetKind = (t: FollowTarget): FollowKind => ('pilot' in t ? 'pilot' : 'club' in t ? 'club' : 'site');

const targetValue = (t: FollowTarget) => ('pilot' in t ? t.pilot : 'club' in t ? t.club : t.site);

/** A site matches without case on the server, so the key does the same. */
export const targetKey = (t: FollowTarget) => {
  const v = targetValue(t);
  return `${targetKind(t)}:${'site' in t ? v.toLowerCase() : v}`;
};

export const isFollowing = (follows: Follow[], target: FollowTarget) =>
  follows.some((f) => targetKey(f.target) === targetKey(target));

/** A site target from typed text, or null when the text is empty or too long. */
export function siteTarget(text: string): FollowTarget | null {
  const site = text.trim();
  return site && site.length <= MAX_SITE_LENGTH ? { site } : null;
}

/** The text of a follow. A follow without a name shows its id or site. */
export const followLabel = (f: Follow) => f.name || targetValue(f.target);

/** Follows grouped for the list: pilots, clubs, sites, each sorted by name. */
export const groupFollows = (follows: Follow[]): Record<FollowKind, Follow[]> => {
  const out: Record<FollowKind, Follow[]> = { pilot: [], club: [], site: [] };
  for (const f of follows) out[targetKind(f.target)].push(f);
  for (const k of Object.keys(out) as FollowKind[]) out[k].sort((a, b) => followLabel(a).localeCompare(followLabel(b)));
  return out;
};
