import { Code, createContextValues, type Interceptor } from '@connectrpc/connect';
import { describe, expect, it } from 'vitest';

import { authRateLimit, remoteAddress } from './ratelimit.ts';

// A SignIn call from `socket`, optionally with an X-Forwarded-For header.
async function call(limit: Interceptor, socket: string, forwarded?: string) {
  const req = {
    service: { typeName: 'updraft.v1alpha1.AuthService' },
    method: { name: 'SignIn' },
    header: new Headers(forwarded ? { 'x-forwarded-for': forwarded } : {}),
    contextValues: createContextValues().set(remoteAddress, socket)
  };
  await limit((async () => ({})) as never)(req as never);
}

describe('authRateLimit', () => {
  it('keys on the socket address and ignores X-Forwarded-For by default', async () => {
    const limit = authRateLimit(1, 60_000);
    await call(limit, '1.1.1.1', 'a');
    await expect(call(limit, '1.1.1.1', 'b')).rejects.toMatchObject({ code: Code.ResourceExhausted });
  });

  it('keys on the last X-Forwarded-For entry behind a trusted proxy', async () => {
    const limit = authRateLimit(1, 60_000, true);
    await call(limit, '10.0.0.1', 'spoofed, 2.2.2.2');
    await call(limit, '10.0.0.1', 'other, 3.3.3.3');
    await expect(call(limit, '10.0.0.1', 'x, 2.2.2.2')).rejects.toMatchObject({ code: Code.ResourceExhausted });
  });
});
