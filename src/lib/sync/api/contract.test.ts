// Runs the contract suite against a real server. Skipped unless CONTRACT_URL is set, see docs/server/README.md.
import { describe } from 'vitest';

import { contractSuite } from './contract';

const { CONTRACT_URL, CONTRACT_TOKEN, CONTRACT_TOKEN2, CONTRACT_CLUB, CONTRACT_SSO_EMAIL } = process.env;
const run = CONTRACT_URL && CONTRACT_TOKEN ? describe : describe.skip;

// A sign up waits up to 15 seconds when the server limits them, more than the default of 5.
run('sync contract', { timeout: 30_000 }, () => {
  contractSuite({
    url: CONTRACT_URL ?? '',
    token: CONTRACT_TOKEN ?? '',
    token2: CONTRACT_TOKEN2,
    club: CONTRACT_CLUB,
    ssoEmail: CONTRACT_SSO_EMAIL
  });
});
