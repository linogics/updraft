import { m } from '#lib/paraglide/messages';

import { ApiError } from './api/http';
import { CLUB_READ_ONLY, EMAIL_DOMAIN } from './api/retry';

/** The text for a failed sync call. The raw message is the fallback. */
export function message(e: unknown): string {
  if (e instanceof ApiError && e.reason === EMAIL_DOMAIN) return m.sync_email_domain();
  if (e instanceof ApiError && e.reason === CLUB_READ_ONLY) return m.club_read_only();
  return e instanceof Error ? e.message : String(e);
}
