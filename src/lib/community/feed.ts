import { isClubStats } from '../storage/validate';
import type { FeedItem, FeedPage } from '../sync/api/http';

export interface FeedState {
  items: FeedItem[];
  next: string;
}

export const EMPTY_FEED: FeedState = { items: [], next: '' };

/** A public flight id, or the club and the key of a club flight. */
export const itemKey = (i: FeedItem): string => (i.club ? `${i.club.id}/${i.club.flight.key}` : i.flight.id);

/**
 * Appends a page to the shown items. A flight that is already shown keeps its place, so a shifted page adds no copy.
 * A club flight with a bad summary is dropped, like on the club page.
 */
export function mergePage(state: FeedState, page: FeedPage, append: boolean): FeedState {
  const base = append ? state.items : [];
  const seen = new Set(base.map(itemKey));
  const added = page.items.filter((i) => !seen.has(itemKey(i)) && (!i.club || isClubStats(i.club.flight.summary)));
  return { items: [...base, ...added], next: page.next };
}

/** Replaces the counts of one item, for a kudos or a comment count that changed. */
export const patchItem = (
  state: FeedState,
  key: string,
  patch: Partial<Pick<FeedItem, 'kudos' | 'comments' | 'given'>>
): FeedState => ({
  ...state,
  items: state.items.map((i) => (itemKey(i) === key ? { ...i, ...patch } : i))
});

/** Removes the flights of a pilot, after a block. */
export const dropPilot = (state: FeedState, pilotId: string): FeedState => ({
  ...state,
  items: state.items.filter((i) => i.pilot?.id !== pilotId)
});
