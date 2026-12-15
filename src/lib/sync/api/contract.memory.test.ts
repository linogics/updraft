// Runs the contract suite against the in-memory server, so the spec and the suite are checked in normal CI.
import { createRouterTransport } from '@connectrpc/connect';
import { createConnectTransport } from '@connectrpc/connect-web';
import { describe } from 'vitest';

import { AuthService } from '../gen/updraft/v1alpha1/auth_pb';
import { Feature } from '../gen/updraft/v1alpha1/meta_pb';
import { contractSuite } from './contract';
import { withFake } from './fake-features';
import { createMemoryServer, memoryRoutes } from './memory-server';

const options = {
  tokens: { 'token-a': 'account-a', 'token-b': 'account-b', 'token-c': 'account-c' },
  password: { identity: 'pilot@example.org', password: 'secret-pass', token: 'token-a' },
  clubs: { 'club-1': { name: 'Test club', members: ['account-a', 'account-b'] } },
  signup: { token: 'token-c' }
};

describe('memory server', () => {
  contractSuite({
    url: '',
    token: 'token-a',
    token2: 'token-b',
    club: 'club-1',
    transport: createRouterTransport(memoryRoutes(options))
  });
});

describe('memory server with proof of work', () => {
  contractSuite({
    url: '',
    token: 'token-a',
    token2: 'token-b',
    club: 'club-1',
    transport: createRouterTransport(memoryRoutes({ ...options, proofOfWork: 8 }))
  });
});

describe('memory server that confirms the email', () => {
  contractSuite({
    url: '',
    token: 'token-a',
    token2: 'token-b',
    club: 'club-1',
    transport: createRouterTransport(memoryRoutes({ ...options, proofOfWork: 8, emailConfirmation: true }))
  });
});

// The kit has no organization sign in, so a fake answers discovery and checks the cases of a server that has it.
const sso = withFake(createMemoryServer(options), {
  features: [Feature.SSO_DISCOVERY],
  oauth: [{ id: 'club-idp', label: 'Club' }],
  routes: (router) =>
    router.rpc(AuthService.method.discoverSignIn, (req) =>
      req.email.endsWith('@club.example')
        ? { password: false, provider: { id: 'club-idp', label: 'Club' } }
        : { password: true }
    )
});

describe('memory server with sign in discovery', () => {
  contractSuite({
    url: '',
    token: 'token-a',
    token2: 'token-b',
    club: 'club-1',
    ssoEmail: 'pilot@club.example',
    transport: createConnectTransport({
      baseUrl: 'http://contract.test',
      useBinaryFormat: true,
      fetch: (input, init) => sso(new Request(input, init))
    })
  });
});
