// Node entry of the server. Usage: node main.ts serve | user add <email> [name] | user reset <email> | user list | club ...
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';

import { createContextValues } from '@connectrpc/connect';
import { connectNodeAdapter } from '@connectrpc/connect-node';

import { addUser, listUsers, resetPassword } from './accounts.ts';
import { CLUB_USAGE, clubCommand } from './clubs.ts';
import { authRateLimit, remoteAddress } from './ratelimit.ts';
import { memoryRoutes } from './server.ts';
import { sqliteStore } from './sqlite.ts';

const env = process.env;
const USAGE = `Usage:
  node main.ts serve
  node main.ts user add <email> [name]   (password in UPDRAFT_PASSWORD)
  node main.ts user reset <email>        (password in UPDRAFT_PASSWORD)
  node main.ts user list
${CLUB_USAGE}`;

// The headers a Connect browser client sends and reads.
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': '*',
  'access-control-allow-headers': '*',
  'access-control-expose-headers': '*',
  'access-control-max-age': '7200'
};

const say = (line: string) => process.stdout.write(`${line}\n`);
const number = (value: string | undefined) => Number(value) || 0;

function openStore() {
  const dir = env.UPDRAFT_DATA ?? './data';
  mkdirSync(dir, { recursive: true });
  // shortcut: track files live in the SQLite file and the whole database is cached in memory, move them out when it grows past a few GB.
  return sqliteStore(join(dir, 'updraft.db'));
}

function serve() {
  const store = openStore();

  if (env.UPDRAFT_SEED === 'true' && listUsers(store).length === 0) {
    for (const email of ['pilot-a@test.local', 'pilot-b@test.local']) addUser(store, email, 'secret-pass-1');
  }

  const routes = memoryRoutes({
    store,
    accounts: true,
    clock: true,
    tokens: {},
    clubs: {},
    signup: env.UPDRAFT_SIGNUP === 'true' ? true : undefined
  });
  const app = connectNodeAdapter({
    routes,
    grpc: false,
    grpcWeb: false,
    interceptors: [authRateLimit(undefined, undefined, env.UPDRAFT_TRUST_PROXY === 'true')],
    readMaxBytes: 6_000_000,
    contextValues: (req) => createContextValues().set(remoteAddress, req.socket.remoteAddress ?? '')
  });

  const server = createServer((req, res) => {
    for (const [name, value] of Object.entries(CORS)) res.setHeader(name, value);

    if (req.method === 'OPTIONS') {
      res.writeHead(204).end();
      return;
    }

    app(req, res);
  });

  const stop = () => {
    server.close(() => {
      store.close();
      process.exit(0);
    });
    server.closeAllConnections();
  };

  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);

  const port = number(env.UPDRAFT_PORT) || 8090;
  server.listen(port, '0.0.0.0', () => say(`updraft server listens on port ${port}`));
}

function password() {
  const value = env.UPDRAFT_PASSWORD;
  if (!value) throw new Error('Set the password in the environment variable UPDRAFT_PASSWORD');
  return value;
}

function user(args: string[]) {
  const [action, email = '', name] = args;
  if (!['add', 'reset', 'list'].includes(action ?? '') || (action !== 'list' && !email)) throw new Error(USAGE);

  const store = openStore();

  try {
    if (action === 'add') say(`Added ${email}, id ${addUser(store, email, password(), name)}`);
    else if (action === 'reset') {
      resetPassword(store, email, password());
      say(`New password set for ${email}. All sessions ended.`);
    } else for (const u of listUsers(store)) say(`${u.id}\t${u.email}\t${u.name}`);
  } finally {
    store.close();
  }
}

function club(args: string[]) {
  const store = openStore();

  try {
    for (const line of clubCommand(store, args)) say(line);
  } finally {
    store.close();
  }
}

try {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'serve') serve();
  else if (command === 'user') user(args);
  else if (command === 'club') club(args);
  else throw new Error(USAGE);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
