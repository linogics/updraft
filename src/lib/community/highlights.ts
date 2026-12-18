import type { HighlightName } from '../sync/api/http';

/** The highlight kinds in the order the filter shows them. */
export const HIGHLIGHT_KINDS: HighlightName[] = ['day_longest', 'personal_best', 'first_at_site', 'first_100km'];

/** Adds the kind to the filter or takes it out. The order stays the one of `HIGHLIGHT_KINDS`. */
export const toggleKind = (kinds: HighlightName[], kind: HighlightName): HighlightName[] =>
  HIGHLIGHT_KINDS.filter((k) => (k === kind ? !kinds.includes(k) : kinds.includes(k)));
