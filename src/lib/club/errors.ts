import { Code } from '@connectrpc/connect';

import { m } from '../paraglide/messages';
import { ApiError } from '../sync/api/http';
import { CLUB_FULL, CLUB_OWNER, CLUB_READ_ONLY } from '../sync/api/retry';

const BY_CODE: Partial<Record<Code, () => string>> = {
  [Code.PermissionDenied]: () => m.club_err_denied(),
  [Code.NotFound]: () => m.club_err_not_found(),
  [Code.FailedPrecondition]: () => m.club_err_precondition(),
  [Code.AlreadyExists]: () => m.club_err_exists()
};

/** The text for a call a club owner must not make before handing the club off, else null. */
export const ownerFirst = (e: unknown): string | null =>
  e instanceof ApiError && e.reason === CLUB_OWNER ? m.club_owner_first() : null;

/** The text for a failed club call. The raw message is only the fallback. */
export function clubError(e: unknown): string {
  const owner = ownerFirst(e);
  if (owner) return owner;
  if (e instanceof ApiError && e.reason === CLUB_FULL) return m.club_full();
  if (e instanceof ApiError && e.reason === CLUB_READ_ONLY) return m.club_read_only();
  const known = e instanceof ApiError ? BY_CODE[e.code] : undefined;
  return known ? known() : m.club_action_error({ error: e instanceof Error ? e.message : String(e) });
}
