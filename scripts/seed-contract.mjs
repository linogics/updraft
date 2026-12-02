#!/usr/bin/env node
// Prepares a fresh server for the contract suite: two pilots that are members of one club.
// Needs signup on (UPDRAFT_SIGNUP=true on the PocketBase kit). Prints T1, T2 and CLUB as KEY=value lines.
//
// Usage: node scripts/seed-contract.mjs --url <server>
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { url: { type: 'string' } } });

if (!values.url) {
  console.error('Usage: node scripts/seed-contract.mjs --url <server>');
  process.exit(1);
}

const base = values.url.replace(/\/$/, '');

// Connect JSON over plain fetch. Sign up is rate limited, so wait and retry on RESOURCE_EXHAUSTED.
async function call(method, body, token) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const res = await fetch(`${base}/updraft.v1alpha1.${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body)
    });

    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, 1500));
      continue;
    }

    if (!res.ok) throw new Error(`${method} answered ${res.status}: ${await res.text()}`);
    return res.json();
  }

  throw new Error(`${method} stayed rate limited`);
}

const tokens = [];
for (const n of [1, 2]) {
  const { session } = await call('AuthService/SignUp', {
    email: `contract${n}@example.org`,
    password: 'contract-pass-1'
  });
  tokens.push(session.token);
}

const { club } = await call('ClubService/CreateClub', { name: 'Contract club' }, tokens[0]);
const { invite } = await call('ClubService/CreateInvite', { clubId: club.id }, tokens[0]);
await call('ClubService/JoinClub', { token: invite.token }, tokens[1]);

console.log(`T1=${tokens[0]}\nT2=${tokens[1]}\nCLUB=${club.id}`);
