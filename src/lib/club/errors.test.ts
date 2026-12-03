import { Code } from '@connectrpc/connect';
import { describe, expect, it } from 'vitest';

import { ApiError } from '../sync/api/http';
import { clubError } from './errors';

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
});
