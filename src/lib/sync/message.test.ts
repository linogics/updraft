import { Code } from '@connectrpc/connect';
import { expect, it } from 'vitest';

import { ApiError } from './api/http';
import { EMAIL_DOMAIN } from './api/retry';
import { message } from './message';

it('explains a refused email domain and keeps every other message', () => {
  expect(message(new ApiError('raw', Code.InvalidArgument, EMAIL_DOMAIN))).not.toContain('raw');
  expect(message(new ApiError('raw', Code.InvalidArgument))).toBe('raw');
  expect(message('x')).toBe('x');
});
