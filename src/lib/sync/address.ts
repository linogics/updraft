import { m } from '../paraglide/messages';
import { NOT_SYNC } from './api/http';
import { syncUrl } from './config';

/** A plain text for an address that cannot be used, or null when it is fine. */
export function addressError(raw: string): string | null {
  if (syncUrl(raw)) return null;

  try {
    const { protocol } = new URL(raw.trim());
    if (protocol === 'http:') return m.sync_invalid_server();
  } catch {
    // Falls through to the generic text.
  }

  return m.sync_error_not_address();
}

/** Turns a failed probe into a text a pilot can act on. Raw fetch errors never reach the screen. */
export function probeError(e: unknown): string {
  return e instanceof Error && e.message === NOT_SYNC ? m.sync_error_not_updraft() : m.sync_error_unreachable();
}
