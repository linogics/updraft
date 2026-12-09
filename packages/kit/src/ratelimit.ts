// A Connect interceptor that limits sign in and sign up per client address.
import { create } from '@bufbuild/protobuf';
import { Code, ConnectError, createContextKey, type Interceptor } from '@connectrpc/connect';

import { RetryInfoSchema } from './details.ts';

/** The socket address of the caller. The Node entry sets it, it is the fallback without `X-Forwarded-For`. */
export const remoteAddress = createContextKey('');

const LIMITED = new Set(['SignIn', 'SignUp']);

/** At most `max` calls per `windowMs` from one client. With `trustProxy`, the last `X-Forwarded-For` entry is the one the proxy added. Without it the header is ignored, a client could forge it. */
export function authRateLimit(max = 2, windowMs = 3000, trustProxy = false): Interceptor {
  // Entries older than the window are dropped on each call, so the map stays small.
  const buckets = new Map<string, { start: number; count: number }>();

  return (next) => (req) => {
    if (req.service.typeName !== 'updraft.v1alpha1.AuthService' || !LIMITED.has(req.method.name)) return next(req);

    const now = Date.now();
    for (const [key, b] of buckets) if (now - b.start >= windowMs) buckets.delete(key);

    const forwarded = trustProxy ? req.header.get('x-forwarded-for')?.split(',').pop()?.trim() : undefined;
    const client = forwarded || req.contextValues.get(remoteAddress);
    const bucket = buckets.get(client);

    if (!bucket) {
      buckets.set(client, { start: now, count: 1 });
    } else if (bucket.count >= max) {
      const seconds = Math.ceil((bucket.start + windowMs - now) / 1000);
      throw new ConnectError('Too many requests', Code.ResourceExhausted, undefined, [
        {
          desc: RetryInfoSchema,
          value: create(RetryInfoSchema, { retryDelay: { seconds: BigInt(seconds), nanos: 0 } })
        }
      ]);
    } else {
      bucket.count++;
    }

    return next(req);
  };
}
