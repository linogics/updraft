import { describe, expect, it } from 'vitest';

import { groupPanels } from './panelGroups';

const docks = { left: ['a'], right: ['b', 'h'], bottom: ['c'] };
const panels = ['a', 'b', 'c', 'h', 'x'].map((id) => ({ id }));

describe('groupPanels', () => {
  it('groups by dock and puts hidden or unplaced panels last', () => {
    const groups = groupPanels(panels, docks, ['h']);
    expect(groups.map((g) => [g.key, g.items.map((p) => p.id)])).toEqual([
      ['left', ['a']],
      ['right', ['b']],
      ['bottom', ['c']],
      ['hidden', ['h', 'x']]
    ]);
  });

  it('drops empty groups', () => {
    expect(groupPanels([{ id: 'a' }], docks, []).map((g) => g.key)).toEqual(['left']);
  });
});
