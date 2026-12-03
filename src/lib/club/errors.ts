import { Code } from '@connectrpc/connect';

import { m } from '../paraglide/messages';
import { ApiError } from '../sync/api/http';

const BY_CODE: Partial<Record<Code, () => string>> = {
  [Code.PermissionDenied]: () => m.club_err_denied(),
  [Code.NotFound]: () => m.club_err_not_found(),
  [Code.FailedPrecondition]: () => m.club_err_precondition(),
  [Code.AlreadyExists]: () => m.club_err_exists()
};

/** The text for a failed club call. The raw message is only the fallback. */
export function clubError(e: unknown): string {
  const known = e instanceof ApiError ? BY_CODE[e.code] : undefined;
  return known ? known() : m.club_action_error({ error: e instanceof Error ? e.message : String(e) });
}
