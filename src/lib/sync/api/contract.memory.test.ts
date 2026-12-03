// Runs the contract suite against the in-memory server, so the spec and the suite are checked in normal CI.
import { createRouterTransport } from '@connectrpc/connect';
import { describe } from 'vitest';

import { contractSuite } from './contract';
import { memoryRoutes } from './memory-server';

const transport = createRouterTransport(
  memoryRoutes({
    tokens: { 'token-a': 'account-a', 'token-b': 'account-b', 'token-c': 'account-c' },
    password: { identity: 'pilot@example.org', password: 'secret-pass', token: 'token-a' },
    clubs: { 'club-1': { name: 'Test club', members: ['account-a', 'account-b'] } },
    signup: { token: 'token-c' },
    clubExtras: true,
    limits: { storageBytes: 1_500_000 },
    league: true
  })
);

describe('memory server', () => {
  contractSuite({ url: '', token: 'token-a', token2: 'token-b', club: 'club-1', transport });
});
