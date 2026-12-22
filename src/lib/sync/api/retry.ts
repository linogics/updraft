import type { Duration } from '@bufbuild/protobuf/wkt';

export {
  CLUB_FULL,
  CLUB_OWNER,
  CLUB_READ_ONLY,
  CURSOR_EXPIRED,
  EMAIL_DOMAIN,
  ErrorInfoSchema,
  QuotaFailureSchema,
  RetryInfoSchema
} from '@linogics/updraft-kit/details';

/** The wait in ms that a RetryInfo detail asks for, or null without one. */
export function retryDelayMs(details: { retryDelay?: Duration }[]): number | null {
  const d = details[0]?.retryDelay;
  return d ? Number(d.seconds) * 1000 + d.nanos / 1e6 : null;
}
