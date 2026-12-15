// Club administration for the kit. The spec has no club admin RPCs, so the operator manages clubs with these
// helpers through the CLI. They work on the store and need no running server.
import { emailKey, newToken, type UserRow } from './accounts.ts';
import { Role } from './gen/updraft/v1alpha1/club_pb.js';
import type { Store } from './store.ts';

export interface ClubEntry {
  key: string;
  owner: string;
  flight: string;
  seq: number;
  deleted: boolean;
  summary: Uint8Array;
  hasTrack: boolean;
  allowOriginal: boolean;
}

export interface MemoryClub {
  id: string;
  name: string;
  description: string;
  members: Map<string, Role>;
  invites: Map<string, { token: string; expire: Date }>;
  entries: ClubEntry[];
  seq: number;
}

const DAY_MS = 24 * 3600 * 1000;
export const INVITE_DAYS = [1, 7, 30];

/** The next number of a counter that never repeats: max(last + 1, now in microseconds). */
export const clockAfter = (last: number) => Math.max(last + 1, Date.now() * 1000);

/** Unshares the flights of a pilot in a club, for a removal, a leave and an account delete. */
export function dropEntries(c: MemoryClub, owner: string, after = clockAfter) {
  for (const e of c.entries) {
    if (e.owner !== owner || e.deleted) continue;
    e.deleted = true;
    e.seq = c.seq = after(c.seq);
  }
}

export function nextId(store: Store, kind: string): number {
  const ids = store.map<number>('ids');
  const n = clockAfter(ids.get(kind) ?? 0);
  ids.set(kind, n);
  return n;
}

const clubsOf = (store: Store) => store.map<MemoryClub>('clubs');

/** Finds a club by id, or by name when the name is unique. */
export function findClub(store: Store, ref: string): MemoryClub {
  const clubs = clubsOf(store);
  const byId = clubs.get(ref);
  if (byId) return byId;

  const named = [...clubs.values()].filter((c) => c.name.toLowerCase() === ref.trim().toLowerCase());
  if (named.length > 1) throw new Error(`Several clubs are named ${ref}, use the id`);
  if (!named[0]) throw new Error(`No such club: ${ref}`);
  return named[0];
}

function pilotId(store: Store, email: string): string {
  const user = store.map<UserRow>('users').get(emailKey(email));
  if (!user) throw new Error(`No such user: ${email}`);
  return user.id;
}

const emailOf = (store: Store, id: string) => store.map<string>('accountEmails').get(id) ?? id;

export function parseRole(role: string): Role.MEMBER | Role.ADMIN {
  if (role === 'member') return Role.MEMBER;
  if (role === 'admin') return Role.ADMIN;
  throw new Error('The role is member or admin');
}

/** Creates a club. The owner is an existing pilot. */
export function createClub(store: Store, name: string, ownerEmail: string): MemoryClub {
  if (!name.trim()) throw new Error('A club needs a name');

  const c: MemoryClub = {
    id: `club-new-${nextId(store, 'club')}`,
    name: name.trim(),
    description: '',
    members: new Map([[pilotId(store, ownerEmail), Role.OWNER]]),
    invites: new Map(),
    entries: [],
    seq: 0
  };
  clubsOf(store).set(c.id, c);
  return c;
}

export const listClubs = (store: Store) =>
  [...clubsOf(store).values()].map((c) => ({ id: c.id, name: c.name, members: c.members.size }));

/** Deletes a club with its member list, invites and feed entries. */
export function deleteClub(store: Store, ref: string): void {
  clubsOf(store).delete(findClub(store, ref).id);
}

/** Makes an invite that is valid for 1, 7 or 30 days. The token is the secret of the invite link. */
export function createInvite(store: Store, ref: string, days = 7) {
  if (!INVITE_DAYS.includes(days)) throw new Error('The days are 1, 7 or 30');

  const c = findClub(store, ref);
  const id = String(nextId(store, 'invite'));
  const invite = { token: newToken(), expire: new Date(Date.now() + days * DAY_MS) };
  c.invites.set(id, invite);
  clubsOf(store).set(c.id, c);
  return { id, ...invite };
}

export function listInvites(store: Store, ref: string) {
  const open = [...findClub(store, ref).invites].filter(([, i]) => i.expire.getTime() > Date.now());
  return open.map(([id, i]) => ({ id, expire: i.expire }));
}

export function revokeInvite(store: Store, ref: string, id: string): void {
  const c = findClub(store, ref);
  if (!c.invites.delete(id)) throw new Error(`No such invite: ${id}`);
  clubsOf(store).set(c.id, c);
}

const ROLE_NAMES = { [Role.OWNER]: 'owner', [Role.ADMIN]: 'admin', [Role.MEMBER]: 'member' } as Record<number, string>;

export const listMembers = (store: Store, ref: string) =>
  [...findClub(store, ref).members].map(([id, role]) => ({ email: emailOf(store, id), role: ROLE_NAMES[role] ?? '' }));

/** Adds a pilot without an invite. */
export function addMember(store: Store, ref: string, email: string, role: Role.MEMBER | Role.ADMIN = Role.MEMBER) {
  const c = findClub(store, ref);
  const id = pilotId(store, email);
  if (c.members.has(id)) throw new Error('Already a member');

  c.members.set(id, role);
  clubsOf(store).set(c.id, c);
}

export function setRole(store: Store, ref: string, email: string, role: Role.MEMBER | Role.ADMIN): void {
  const c = findClub(store, ref);
  const id = pilotId(store, email);
  if (!c.members.has(id)) throw new Error('Not a member');
  if (c.members.get(id) === Role.OWNER) throw new Error('The owner keeps the role, transfer the club first');

  c.members.set(id, role);
  clubsOf(store).set(c.id, c);
}

/** Removes a member and unshares their flights in the club feed. */
export function removeMember(store: Store, ref: string, email: string): void {
  const c = findClub(store, ref);
  const id = pilotId(store, email);
  if (!c.members.has(id)) throw new Error('Not a member');
  if (c.members.get(id) === Role.OWNER) throw new Error('The owner stays, transfer the club first');

  c.members.delete(id);
  dropEntries(c, id);
  clubsOf(store).set(c.id, c);
}

/** Makes a member the owner. The old owner becomes admin, so a club has one owner. */
export function transferOwner(store: Store, ref: string, email: string): void {
  const c = findClub(store, ref);
  const id = pilotId(store, email);
  if (!c.members.has(id)) throw new Error('Not a member');
  if (c.members.get(id) === Role.OWNER) throw new Error('Pick another member');

  for (const [member, role] of c.members) if (role === Role.OWNER) c.members.set(member, Role.ADMIN);
  c.members.set(id, Role.OWNER);
  clubsOf(store).set(c.id, c);
}

export const CLUB_USAGE = `  node main.ts club create <name> --owner <email>
  node main.ts club list
  node main.ts club invite <club> [--days 1|7|30]
  node main.ts club invites <club>
  node main.ts club revoke <club> <invite>
  node main.ts club members <club>
  node main.ts club add <club> <email> [--role member|admin]
  node main.ts club role <club> <email> <role>
  node main.ts club remove <club> <email>
  node main.ts club owner <club> <email>
  node main.ts club delete <club>`;

function option(args: string[], name: string): { rest: string[]; value?: string } {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return { rest: args };
  const value = args[i + 1];
  if (!value) throw new Error(`Missing value for --${name}`);
  return { rest: [...args.slice(0, i), ...args.slice(i + 2)], value };
}

/** Runs one `club` CLI command on the store and returns the lines to print. A club is an id or a unique name. */
export function clubCommand(store: Store, args: string[]): string[] {
  const [action = '', ...more] = args;
  const owner = option(more, 'owner');
  const days = option(owner.rest, 'days');
  const role = option(days.rest, 'role');
  const [club = '', arg = '', arg2 = ''] = role.rest;
  const need = (n: number) => {
    if (role.rest.length !== n) throw new Error(`Usage:\n${CLUB_USAGE}`);
  };

  switch (action) {
    case 'create': {
      need(1);
      if (!owner.value) throw new Error('Set the owner with --owner <email>');
      const c = createClub(store, club, owner.value);
      return [`Created ${c.name}, id ${c.id}`];
    }

    case 'list':
      need(0);
      return listClubs(store).map((c) => `${c.id}\t${c.name}\t${c.members} members`);

    case 'invite': {
      need(1);
      const i = createInvite(store, club, days.value ? Number(days.value) : 7);
      return [`Invite ${i.id}, valid until ${i.expire.toISOString()}`, `Token: ${i.token}`];
    }

    case 'invites':
      need(1);
      return listInvites(store, club).map((i) => `${i.id}\t${i.expire.toISOString()}`);
    case 'revoke':
      need(2);
      revokeInvite(store, club, arg);
      return [`Revoked invite ${arg}`];
    case 'members':
      need(1);
      return listMembers(store, club).map((m) => `${m.email}\t${m.role}`);
    case 'add':
      need(2);
      addMember(store, club, arg, parseRole(role.value ?? 'member'));
      return [`Added ${arg}`];
    case 'role':
      need(3);
      setRole(store, club, arg, parseRole(arg2));
      return [`Set ${arg} to ${arg2}`];
    case 'remove':
      need(2);
      removeMember(store, club, arg);
      return [`Removed ${arg}`];
    case 'owner':
      need(2);
      transferOwner(store, club, arg);
      return [`${arg} owns the club now`];
    case 'delete':
      need(1);
      deleteClub(store, club);
      return ['Deleted the club'];
    default:
      throw new Error(`Usage:\n${CLUB_USAGE}`);
  }
}
