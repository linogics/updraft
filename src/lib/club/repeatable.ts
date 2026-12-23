import { Code } from '@connectrpc/connect';

import { ApiError } from '#lib/sync/api/http';

/** Sends with a UUID the client makes. A retry of the same content keeps its id, so a lost answer is no second send. */
export function repeatable<A extends unknown[]>(send: (id: string, ...args: A) => Promise<void>) {
  let attempt = { content: '', id: '' };

  return async (...args: A) => {
    const content = JSON.stringify(args);
    // Kept after a success too, so a second click repeats the call.
    if (attempt.content !== content) attempt = { content, id: crypto.randomUUID() };

    try {
      await send(attempt.id, ...args);
    } catch (e) {
      // Another entry has the id, for example of the account signed in before.
      if (!(e instanceof ApiError && e.code === Code.AlreadyExists)) throw e;
      attempt.id = crypto.randomUUID();
      await send(attempt.id, ...args);
    }
  };
}
