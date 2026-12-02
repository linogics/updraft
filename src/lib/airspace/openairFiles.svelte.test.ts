import 'fake-indexeddb/auto';

import { describe, expect, it } from 'vitest';

import { listOpenAir } from './openairDb';
import { openAirFiles } from './openairFiles.svelte';

const TEXT = 'AC D\nAN T\nAL GND\nAH FL50\nDP 48 N 11 E\nDP 48 N 12 E\nDP 49 N 12 E\nAC D\nAL GND\nDP bad';

describe('openAirFiles', () => {
  it('adds, toggles, recolours and removes files and persists them', async () => {
    await openAirFiles.add(new File([TEXT], 'a.txt'));
    const [f] = openAirFiles.files;
    expect(f).toMatchObject({ name: 'a.txt', visible: true, color: '#e91e63' });
    expect(f.features).toHaveLength(1);
    expect(f.errors).toHaveLength(1);
    expect(openAirFiles.visibleFeatures[0].properties.color).toBe('#e91e63');

    await openAirFiles.setVisible(f.id, false);
    expect(openAirFiles.visibleFeatures).toEqual([]);
    await openAirFiles.setColor(f.id, '#000000');
    expect(await listOpenAir()).toEqual([expect.objectContaining({ id: f.id, visible: false, color: '#000000' })]);

    await openAirFiles.remove(f.id);
    expect(openAirFiles.files).toEqual([]);
    expect(await listOpenAir()).toEqual([]);
  });
});
