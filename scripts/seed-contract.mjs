#!/usr/bin/env node
// Prepares a fresh kit server for the contract suite: two pilots and a club both belong to. The spec has no club
// admin, so the club comes from the kit CLI, run with `docker exec` in the container. Needs signup on (UPDRAFT_SIGNUP=true).
// Prints T1, T2 and CLUB as KEY=value lines.
//
// Usage: node scripts/seed-contract.mjs --url <server> --container <name>
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { url: { type: 'string' }, container: { type: 'string' } } });

if (!values.url || !values.container) {
  console.error('Usage: node scripts/seed-contract.mjs --url <server> --container <name>');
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

const club = (...args) =>
  execFileSync('docker', ['exec', values.container, 'node', 'packages/kit/src/main.ts', 'club', ...args], {
    encoding: 'utf8'
  });

const created = club('create', 'Contract club', '--owner', 'contract1@example.org');
const id = /id (\S+)/.exec(created)?.[1];
if (!id) throw new Error(`The kit did not print a club id: ${created}`);
club('add', id, 'contract2@example.org');

console.log(`T1=${tokens[0]}\nT2=${tokens[1]}\nCLUB=${id}`);
