import type { ClubStats } from '@linogics/updraft-analysis/club/stats';
import type { Flight } from '@linogics/updraft-analysis/domain/model';

import { slugify } from '../export/filename';
import { m } from '../paraglide/messages';
import { isClubStats } from '../storage/validate';
import type { ClubFlight, ClubFlightPage } from '../sync/api/http';
import { ORIGINAL_TYPES } from '../sync/types';

export interface ValidClubEntry {
  /** Pass it to the track routes. */
  key: string;
  /** Opaque account id. All flights of one pilot share it. */
  owner: string;
  mine: boolean;
  /** The tags of the flight as its owner wrote them. */
  tags: string[];
  /** The owner lets members download the original file. */
  allowOriginal: boolean;
  /** The flight has a track the studio can open. */
  hasTrack: boolean;
  kudosCount: number;
  commentCount: number;
  kudosGiven: boolean;
  stats: ClubStats;
}

type Feed = (onPage: (page: ClubFlightPage) => void) => Promise<void>;

/** Reads the whole club feed from the start, page by page. Deleted rows and rows with a bad summary are dropped. */
export async function loadClubFeed(feed: Feed): Promise<ValidClubEntry[]> {
  const rows = new Map<string, ClubFlight>();
  // Later rows replace earlier ones, a flight that was unshared after being shared ends as deleted.
  await feed((page) => {
    for (const row of page.items) rows.set(row.key, row);
  });

  return [...rows.values()].flatMap((row) =>
    !row.deleted && isClubStats(row.summary)
      ? [
          {
            key: row.key,
            owner: row.owner,
            mine: row.mine,
            tags: row.tags,
            allowOriginal: row.allowOriginal,
            hasTrack: row.hasTrack,
            kudosCount: row.kudosCount,
            commentCount: row.commentCount,
            kudosGiven: row.kudosGiven,
            stats: { ...row.summary, pilot: row.summary.pilot || m.sync_pilot_fallback() }
          }
        ]
      : []
  );
}

/** A club flight as the studio shows it, built from the summary and the fixes of the track. */
export function clubFlightOf(entry: ValidClubEntry, fixes: Flight['fixes']): Flight {
  const { pilot, glider, site, date } = entry.stats;
  return { id: entry.key, sourceName: '', pilot, glider, site, date, fixes };
}

/** The download name of a shared original. The app uploads it under the flight id, so the type gives the extension. */
export function originalName(stats: Pick<ClubStats, 'pilot' | 'date'>, name: string, type: string): string {
  const ext =
    /\.(\w+)$/.exec(name)?.[1] ?? Object.keys(ORIGINAL_TYPES).find((k) => ORIGINAL_TYPES[k] === type) ?? 'bin';
  return `${slugify(`${stats.pilot} ${stats.date}`)}.${ext}`;
}

/** Studio URL that opens club flights read-only. */
export const clubStudioHref = (clubId: string, ...keys: string[]) =>
  `/studio?${new URLSearchParams([['club', clubId], ...keys.map((k) => ['key', k])])}`;

/** The link an admin hands out. The app opens it on the club page. */
export const inviteLink = (origin: string, token: string) => `${origin}/club?${new URLSearchParams({ join: token })}`;

/** The invite token of a location search string, empty when there is none. */
export const inviteToken = (search: string) => new URLSearchParams(search).get('join') ?? '';

/** sessionStorage key of an invite the pilot opened but did not join or dismiss yet. */
export const PENDING_JOIN = 'updraft_join';
