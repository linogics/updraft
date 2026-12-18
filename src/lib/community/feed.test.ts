import { describe, expect, it } from 'vitest';

import type { FeedItem } from '../sync/api/http';
import { dropPilot, EMPTY_FEED, mergePage, patchItem } from './feed';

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

describe('feed paging', () => {
  it('replaces on a first page and appends on the next', () => {
    const first = mergePage(EMPTY_FEED, { items: [item('a'), item('b')], next: 't' }, false);
    const more = mergePage(first, { items: [item('b'), item('c')], next: '' }, true);
    expect(more.items.map((i) => i.flight.id)).toEqual(['a', 'b', 'c']);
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
    expect(dropPilot(s, 'p1').items.map((i) => i.flight.id)).toEqual(['b']);
  });
});
