import { describe, expect, it } from 'vitest';

import type { FeedItem } from '../sync/api/http';
import { dropPilot, EMPTY_FEED, itemKey, mergePage, patchItem } from './feed';

const item = (id: string, pilot = 'p1'): FeedItem => ({
  flight: {
    id,
    summary: null,
    takeoffTime: 1,
    takeoff: { lat: 0, lon: 0 },
    landing: { lat: 0, lon: 0 },
    distanceKm: 1,
    gliderClass: '',
    hasTrack: false,
    pilotId: pilot,
    pilotName: 'Pia',
    site: ''
  },
  pilot: { id: pilot, name: 'Pia' },
  highlights: [],
  kudos: 0,
  comments: 0,
  given: false
});

const STATS = {
  v: 1,
  pilot: 'Pia',
  date: '2026-07-15',
  site: null,
  glider: null,
  durationS: 1,
  freeDistanceKm: 1,
  maxAltMsl: 1,
  maxGain: 1,
  bestClimb: 1,
  bestThermalGain: 1
};

const clubItem = (key: string, summary: Record<string, unknown> | null = STATS): FeedItem => ({
  club: {
    id: 'c1',
    name: 'Club',
    flight: {
      key,
      owner: 'o',
      mine: false,
      version: '1',
      deleted: false,
      hasTrack: true,
      allowOriginal: false,
      tags: [],
      kudosCount: 0,
      commentCount: 0,
      kudosGiven: false,
      summary
    }
  },
  pilot: { id: 'p1', name: 'Pia' },
  highlights: [],
  kudos: 0,
  comments: 0,
  given: false
});

describe('feed paging', () => {
  it('keeps club flights apart from public ones and drops a bad summary', () => {
    const page = { items: [item('a'), clubItem('a'), clubItem('b', { v: 1 })], next: '' };
    const s = mergePage(EMPTY_FEED, page, false);
    expect(s.items.map(itemKey)).toEqual(['a', 'c1/a']);
    expect(mergePage(s, page, true).items).toHaveLength(2);
    expect(patchItem(s, 'c1/a', { kudos: 2 }).items.map((i) => i.kudos)).toEqual([0, 2]);
  });

  it('replaces on a first page and appends on the next', () => {
    const first = mergePage(EMPTY_FEED, { items: [item('a'), item('b')], next: 't' }, false);
    const more = mergePage(first, { items: [item('b'), item('c')], next: '' }, true);
    expect(more.items.map((i) => i.flight?.id)).toEqual(['a', 'b', 'c']);
    expect(more.next).toBe('');
    expect(mergePage(more, { items: [item('z')], next: '' }, false).items).toHaveLength(1);
  });

  it('patches one item only', () => {
    const s = mergePage(EMPTY_FEED, { items: [item('a'), item('b')], next: '' }, false);
    const p = patchItem(s, 'b', { kudos: 3, given: true });
    expect(p.items.map((i) => i.kudos)).toEqual([0, 3]);
    expect(p.items[1].given).toBe(true);
  });

  it('drops the flights of a blocked pilot', () => {
    const s = mergePage(EMPTY_FEED, { items: [item('a', 'p1'), item('b', 'p2')], next: '' }, false);
    expect(dropPilot(s, 'p1').items.map((i) => i.flight?.id)).toEqual(['b']);
  });
});
