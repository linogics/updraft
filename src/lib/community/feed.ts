import type { FeedItem, FeedPage } from '../sync/api/http';

export interface FeedState {
  items: FeedItem[];
  next: string;
}

export const EMPTY_FEED: FeedState = { items: [], next: '' };

/** Appends a page to the shown items. A flight that is already shown keeps its place, so a shifted page adds no copy. */
export function mergePage(state: FeedState, page: FeedPage, append: boolean): FeedState {
  const base = append ? state.items : [];
  const seen = new Set(base.map((i) => i.flight.id));
  return { items: [...base, ...page.items.filter((i) => !seen.has(i.flight.id))], next: page.next };
}

/** Replaces the fields of one item, for a kudos or a comment count that changed. */
export const patchItem = (state: FeedState, id: string, patch: Partial<FeedItem>): FeedState => ({
  ...state,
  items: state.items.map((i) => (i.flight.id === id ? { ...i, ...patch } : i))
});

/** Removes the flights of a pilot, after a block. */
export const dropPilot = (state: FeedState, pilotId: string): FeedState => ({
  ...state,
  items: state.items.filter((i) => i.pilot?.id !== pilotId)
});
