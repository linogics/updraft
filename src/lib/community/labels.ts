import { m } from '#lib/paraglide/messages';

import type { HighlightName } from '../sync/api/http';

/** The text of each highlight kind. */
export const HIGHLIGHT_LABEL: Record<HighlightName, () => string> = {
  day_longest: () => m.community_highlight_day_longest(),
  personal_best: () => m.community_highlight_personal_best(),
  first_at_site: () => m.community_highlight_first_at_site(),
  first_100km: () => m.community_highlight_first_100km()
};
