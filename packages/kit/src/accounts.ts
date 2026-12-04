// Real accounts for the server: users with a scrypt hash, and sessions as random bearer tokens.
// The helpers also serve a CLI that manages users without a running server.
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';

import type { Store } from './store.ts';

export interface UserRow {
  id: string;
  /** `salt:hash`, both in hex. */
  hash: string;
  name: string;
}

export const MIN_PASSWORD = 8;
export const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+$/;

const KEY_BYTES = 64;

export const emailKey = (email: string) => email.trim().toLowerCase();

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${scryptSync(password, salt, KEY_BYTES).toString('hex')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt = '', hash = ''] = stored.split(':');
  const want = Buffer.from(hash, 'hex');
  const got = scryptSync(password, Buffer.from(salt, 'hex'), KEY_BYTES);
  return want.length === got.length && timingSafeEqual(want, got);
}

export const newToken = () => randomBytes(32).toString('base64url');

/** Creates a user and returns the account id. Throws for a bad email or password or a taken email. */
export function addUser(store: Store, email: string, password: string, name = ''): string {
  const users = store.map<UserRow>('users');
  const key = emailKey(email);
  if (!EMAIL_PATTERN.test(key) || password.length < MIN_PASSWORD) throw new Error('Invalid email or password');
  if (users.has(key)) throw new Error('This email is taken');

  const id = randomUUID();
  users.set(key, { id, hash: hashPassword(password), name });
  store.map<string>('accountEmails').set(id, key);
  if (name) store.map<string>('names').set(id, name);
  return id;
}

/** Sets a new password and ends all sessions of the user. */
export function resetPassword(store: Store, email: string, password: string): void {
  const users = store.map<UserRow>('users');
  const user = users.get(emailKey(email));
  if (!user) throw new Error('No such user');
  if (password.length < MIN_PASSWORD) throw new Error('Invalid email or password');

  users.set(emailKey(email), { ...user, hash: hashPassword(password) });
  dropSessions(store, user.id);
}

export function listUsers(store: Store): { id: string; email: string; name: string }[] {
  return [...store.map<UserRow>('users')].map(([email, u]) => ({ id: u.id, email, name: u.name }));
}

export function dropSessions(store: Store, id: string): void {
  const sessions = store.map<string>('sessions');
  for (const [token, account] of [...sessions]) if (account === id) sessions.delete(token);
}
