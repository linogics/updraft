import { describe, expect, it } from 'vitest';

import type { ClubFlight } from '../sync/api/http';
import { clubFlightOf, clubStudioHref, inviteLink, inviteToken, loadClubFeed, originalName } from './index';

const good = {
  v: 1,
  pilot: 'P',
  date: '2026-01-01',
  site: null,
  glider: null,
  durationS: 1,
  freeDistanceKm: 1,
  maxAltMsl: 1,
  maxGain: 1,
  bestClimb: 1,
  bestThermalGain: 1
};
const row = (key: string, extra: Partial<ClubFlight> = {}): ClubFlight => ({
  key,
  owner: 'o',
  mine: false,
  version: '1',
  deleted: false,
  hasTrack: true,
  tags: [],
  allowOriginal: false,
  kudosCount: 0,
  commentCount: 0,
  kudosGiven: false,
  summary: good,
  ...extra
});

describe('club feed', () => {
  it('pages from the start and drops deleted rows and bad summaries', async () => {
    const pages = [
      {
        items: [row('1'), row('2', { summary: { ...good, durationS: 'x' } }), row('3', { summary: null })],
        cursor: 'a'
      },
      { items: [row('4'), row('1', { deleted: true, summary: undefined })], cursor: 'b' }
    ];

    const entries = await loadClubFeed(async (onPage) => {
      for (const p of pages) onPage(p);
    });

    expect(entries.map((e) => e.key)).toEqual(['4']);
  });

  it('builds a studio flight and a link with both ids', () => {
    const entry = {
      key: 'k 1',
      owner: 'o',
      mine: false,
      tags: [],
      allowOriginal: false,
      hasTrack: true,
      kudosCount: 0,
      commentCount: 0,
      kudosGiven: false,
      stats: { ...good, v: 1 as const }
    };

    expect(clubFlightOf(entry, [{ t: 0, lat: 1, lon: 1, alt: 1 }])).toMatchObject({ id: 'k 1', pilot: 'P' });
    expect(clubStudioHref('c1', 'k 1')).toBe('/studio?club=c1&key=k+1');
  });

  it('keeps the tags of an entry', async () => {
    const [entry] = await loadClubFeed(async (onPage) => onPage({ items: [row('1', { tags: ['xc'] })], cursor: 'a' }));

    expect(entry.tags).toEqual(['xc']);
  });

  it('keeps whether the owner allows the original', async () => {
    const entries = await loadClubFeed(async (onPage) =>
      onPage({ items: [row('1', { allowOriginal: true }), row('2')], cursor: 'a' })
    );

    expect(entries.map((e) => e.allowOriginal)).toEqual([true, false]);
  });

  it('names a downloaded original after pilot and date', () => {
    const stats = { pilot: 'Anna Ö', date: '2026-05-01' };

    expect(originalName(stats, 'f1', 'application/vnd.fai.igc')).toBe('anna-o-2026-05-01.igc');
    expect(originalName(stats, 'a.GPX', 'x')).toBe('anna-o-2026-05-01.GPX');
    expect(originalName(stats, 'f1', 'x/y')).toBe('anna-o-2026-05-01.bin');
  });

  it('builds an invite link and reads the token back', () => {
    const link = inviteLink('https://app.test', 'a b');

    expect(link).toBe('https://app.test/club?join=a+b');
    expect(inviteToken(new URL(link).search)).toBe('a b');
    expect(inviteToken('?x=1')).toBe('');
  });
});

describe('clubStudioHref with several flights', () => {
  it('repeats the key parameter', () => {
    expect(clubStudioHref('c1', 'a', 'b')).toBe('/studio?club=c1&key=a&key=b');
  });
});
