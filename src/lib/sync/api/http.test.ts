import { Code, ConnectError } from '@connectrpc/connect';
import { describe, expect, it, vi } from 'vitest';

import { AuthService } from '../gen/updraft/v1alpha1/auth_pb';
import { MetaService } from '../gen/updraft/v1alpha1/meta_pb';
import { ApiError, QuotaError, SyncApi } from './http';
import { fetchHandler } from './memory-server';
import { QuotaFailureSchema, RetryInfoSchema } from './retry';

const limited = (retryDelay?: { seconds: bigint }) =>
  new ConnectError(
    'Slow down',
    Code.ResourceExhausted,
    undefined,
    retryDelay ? [{ desc: RetryInfoSchema, value: { retryDelay } }] : undefined
  );

/** A server whose capabilities call fails `fails` times with `error`, then answers. */
const api = (error: ConnectError, fails: number) => {
  let calls = 0;
  const sleeps: number[] = [];
  const handle = fetchHandler((router) =>
    router.service(MetaService, {
      getCapabilities: () => {
        if (++calls <= fails) throw error;
        return { auth: { password: true } };
      }
    })
  );
  const client = new SyncApi({
    url: 'http://sync.test',
    fetch: (input, init) => handle(new Request(input, init)),
    sleep: async (ms) => void sleeps.push(ms)
  });
  return { client, sleeps, calls: () => calls };
};

describe('SyncApi rate limits', () => {
  it('waits for the RetryInfo delay and tries again', async () => {
    const { client, sleeps } = api(limited({ seconds: 2n }), 2);

    expect((await client.capabilities()).auth.password).toBe(true);

    expect(sleeps).toEqual([2000, 2000]);
  });

  it('caps the wait and gives up after a few tries', async () => {
    const { client, sleeps, calls } = api(limited({ seconds: 9999n }), 99);

    await expect(client.capabilities()).rejects.toBeInstanceOf(ApiError);

    expect(calls()).toBe(4);
    expect(Math.max(...sleeps)).toBe(30_000);
  });

  it('shows an account limit without trying again', async () => {
    const { client, sleeps, calls } = api(limited(), 99);
    const fail = vi.fn();

    await client.capabilities().catch(fail);

    expect(fail.mock.calls[0][0]).toMatchObject({ message: 'Slow down', code: Code.ResourceExhausted });
    expect(calls()).toBe(1);
    expect(sleeps).toEqual([]);
  });

  it('does not retry a quota failure and says the limit is reached', async () => {
    const quota = new ConnectError('over', Code.ResourceExhausted, undefined, [
      { desc: QuotaFailureSchema, value: { violations: [{ subject: 'storage', description: 'full' }] } },
      { desc: RetryInfoSchema, value: { retryDelay: { seconds: 1n } } }
    ]);
    const { client, sleeps, calls } = api(quota, 99);

    const err = await client.capabilities().catch((e: unknown) => e);

    expect(err).toBeInstanceOf(QuotaError);
    expect((err as QuotaError).message).toContain('storage limit');
    expect(calls()).toBe(1);
    expect(sleeps).toEqual([]);
  });
});

describe('SyncApi sign in discovery', () => {
  const handle = fetchHandler((router) =>
    router.rpc(AuthService.method.discoverSignIn, (req) =>
      req.email.endsWith('@club.example')
        ? { password: false, provider: { id: 'club', label: 'Club' } }
        : { password: true }
    )
  );
  const client = new SyncApi({ url: 'http://sync.test', fetch: (input, init) => handle(new Request(input, init)) });

  it('maps the provider of an organization address', async () => {
    expect(await client.discoverSignIn('pia@club.example')).toEqual({
      password: false,
      provider: { id: 'club', label: 'Club' }
    });
  });

  it('answers password without a provider for other addresses', async () => {
    expect(await client.discoverSignIn('pia@mail.example')).toEqual({ password: true });
  });
});
