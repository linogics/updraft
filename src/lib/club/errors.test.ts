import { Code } from '@connectrpc/connect';
import { describe, expect, it } from 'vitest';

import { m } from '../paraglide/messages';
import { ApiError } from '../sync/api/http';
import { CLUB_FULL, CLUB_OWNER, CLUB_READ_ONLY } from '../sync/api/retry';
import { clubError, ownerFirst } from './errors';

describe('clubError', () => {
  it('turns the codes a club call answers into readable text', () => {
    const texts = [Code.PermissionDenied, Code.NotFound, Code.FailedPrecondition, Code.AlreadyExists].map((c) =>
      clubError(new ApiError('raw', c))
    );

    expect(new Set(texts).size).toBe(4);
    expect(texts.join()).not.toContain('raw');
  });

  it('keeps the raw message for other errors', () => {
    expect(clubError(new ApiError('boom', Code.Internal))).toContain('boom');
    expect(clubError(new Error('offline'))).toContain('offline');
    expect(clubError('x')).toContain('x');
  });

  it('asks a club owner to hand the club off first', () => {
    const owner = new ApiError('raw', Code.FailedPrecondition, CLUB_OWNER);
    expect(ownerFirst(owner)).toBeTruthy();
    expect(clubError(owner)).toBe(ownerFirst(owner));
    expect(clubError(owner)).not.toBe(clubError(new ApiError('raw', Code.FailedPrecondition)));
    expect(ownerFirst(new ApiError('raw', Code.FailedPrecondition))).toBeNull();
    expect(ownerFirst(new Error('x'))).toBeNull();
  });

  it('says that a club is full', () => {
    const full = clubError(new ApiError('raw', Code.FailedPrecondition, CLUB_FULL));
    expect(full).not.toContain('raw');
    expect(full).not.toBe(clubError(new ApiError('raw', Code.FailedPrecondition)));
  });
});

it('says that a club is read-only', () => {
  const locked = clubError(new ApiError('raw', Code.FailedPrecondition, CLUB_READ_ONLY));
  expect(locked).toBe(m.club_read_only());
  expect(locked).not.toBe(m.club_full());
});
