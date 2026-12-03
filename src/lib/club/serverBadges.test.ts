import { describe, expect, it } from 'vitest';

import type { BadgeDef } from '#lib/plugins/badgeKind';

import { loadServerBadges } from './serverBadges';

const defs = [{ id: 'flights' }, { id: 'sites' }] as BadgeDef[];

describe('loadServerBadges', () => {
  it('keeps members with known badges, best first', async () => {
    const api = {
      listMembers: async () => [
        { id: 'a', name: 'Ann', role: 'member' as const },
        { id: 'b', name: 'Bob', role: 'member' as const },
        { id: 'c', name: 'Cy', role: 'member' as const }
      ],
      listPilotBadges: async (_: string, id: string) => ({
        analysisVersion: '1',
        badges:
          id === 'a'
            ? [{ id: 'flights', tier: 'bronze', value: 3, key: 'k' }]
            : id === 'b'
              ? [
                  { id: 'flights', tier: 'gold', value: 90, key: 'k' },
                  { id: 'unknown', tier: 'gold', value: 1, key: 'k' }
                ]
              : []
      })
    };

    const rows = await loadServerBadges(api, 'c1', 'a', defs);

    expect(rows.map((r) => [r.pilot, r.mine, r.badges.length])).toEqual([
      ['Bob', false, 1],
      ['Ann', true, 1]
    ]);
  });

  it('leaves out a member whose call fails and keeps the rest', async () => {
    const members = Array.from({ length: 20 }, (_, i) => ({ id: `m${i}`, name: `P${i}`, role: 'member' as const }));
    const api = {
      listMembers: async () => members,
      listPilotBadges: async (_: string, id: string) => {
        if (id === 'm3') throw new Error('boom');
        return { analysisVersion: '1', badges: [{ id: 'sites', tier: 'bronze', value: 1, key: 'k' }] };
      }
    };

    const rows = await loadServerBadges(api, 'c1', 'm0', defs);

    expect(rows).toHaveLength(19);
    expect(rows.some((r) => r.owner === 'm3')).toBe(false);
  });
});
