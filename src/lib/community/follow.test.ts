import { describe, expect, it } from 'vitest';

import type { Follow } from '../sync/api/http';
import { followLabel, groupFollows, isFollowing, siteTarget, targetKey, targetKind } from './follow';

const follows: Follow[] = [
  { target: { site: 'Fiesch' }, name: 'Fiesch' },
  { target: { pilot: 'p2' }, name: 'Zed' },
  { target: { pilot: 'p1' }, name: 'Abe' },
  { target: { club: 'c1' }, name: '' }
];

describe('follow targets', () => {
  it('names the kind', () => {
    expect([targetKind({ pilot: 'a' }), targetKind({ club: 'a' }), targetKind({ site: 'a' })]).toEqual([
      'pilot',
      'club',
      'site'
    ]);
  });

  it('matches a site without case but a pilot exactly', () => {
    expect(isFollowing(follows, { site: 'FIESCH' })).toBe(true);
    expect(isFollowing(follows, { pilot: 'P1' })).toBe(false);
    expect(targetKey({ pilot: 'p1' })).not.toBe(targetKey({ club: 'p1' }));
  });

  it('trims a typed site and refuses empty or long text', () => {
    expect(siteTarget('  Fiesch ')).toEqual({ site: 'Fiesch' });
    expect(siteTarget('   ')).toBeNull();
    expect(siteTarget('x'.repeat(81))).toBeNull();
  });

  it('falls back to the id when a follow has no name', () => {
    expect(followLabel(follows[3])).toBe('c1');
  });

  it('groups by kind and sorts by name', () => {
    const g = groupFollows(follows);
    expect(g.pilot.map((f) => f.name)).toEqual(['Abe', 'Zed']);
    expect(g.club).toHaveLength(1);
    expect(g.site).toHaveLength(1);
  });
});
