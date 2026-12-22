import { type TaskMeta, type TaskPoint } from '@linogics/updraft-analysis/task/model';
import { describe, expect, it } from 'vitest';

import { readXctsk } from './task';
import { decodeTaskQr, encodeTaskQr } from './xctskQr';

const points: TaskPoint[] = [
  { lat: 46.1, lon: 8.2, name: 'Launch', radius: 1000 },
  { lat: 46.20001, lon: -8.3, type: 'sss', radius: 3000 },
  { lat: 46.25, lon: 8.4, name: 'Pass' },
  { lat: -46.3, lon: 8.5, type: 'ess', radius: 2000 },
  { lat: 46.35, lon: 8.6, name: 'Goal', radius: 500 }
];
const task: TaskMeta = {
  sss: { type: 'elapsed', direction: 'exit', gates: ['11:00:00', '12:30:00'] },
  goal: { type: 'line', deadline: '19:00:00' }
};

describe('xctsk qr', () => {
  it('writes the prefix and the spec fields', () => {
    const text = encodeTaskQr(points, task);
    expect(text.startsWith('XCTSK:')).toBe(true);
    const raw = JSON.parse(text.slice(6)) as { t: unknown[] };
    expect(raw).toMatchObject({
      taskType: 'CLASSIC',
      version: 2,
      s: { g: ['11:00:00Z', '12:30:00Z'], d: 2, t: 2 },
      g: { d: '19:00:00Z', t: 1 },
      e: 0
    });
    expect(raw.t[1]).toMatchObject({ n: 'TP02', t: 2 });
  });

  it('round trips points and settings', () => {
    expect(decodeTaskQr(encodeTaskQr(points, task))).toEqual({ points, task });
  });

  it('leaves out the takeoff type, which the spec does not define', () => {
    const text = encodeTaskQr([{ ...points[0], type: 'takeoff' }, points[4]], task);
    expect((JSON.parse(text.slice(6)) as { t: object[] }).t[0]).not.toHaveProperty('t');
  });

  it('accepts surrounding whitespace', () => {
    expect(decodeTaskQr(`  \n${encodeTaskQr(points, task)}\n `).points).toHaveLength(5);
  });

  it('keeps a plain route plain', () => {
    const plain = [
      { lat: 1, lon: 2 },
      { lat: 1.5, lon: 2.5 }
    ];
    expect(decodeTaskQr(encodeTaskQr(plain, { sss: null, goal: { type: 'cylinder', deadline: null } }))).toEqual({
      points: plain,
      task: { sss: null, goal: { type: 'cylinder', deadline: null } }
    });
  });

  it('reads version 2 without prefix and without version key', () => {
    const json = encodeTaskQr(points, task).slice(6);
    expect(readXctsk(json).points).toEqual(points);
    const { version: _, ...rest } = JSON.parse(json) as Record<string, unknown>;
    expect(readXctsk(JSON.stringify(rest)).points).toEqual(points);
  });

  it.each([
    ['empty', ''],
    ['no json', 'XCTSK:abc'],
    ['one point', 'XCTSK:{"taskType":"CLASSIC","version":2,"t":[{"z":"_p~iF~ps|U_ulLnnqC","n":"A"}]}'],
    ['bad z', 'XCTSK:{"taskType":"CLASSIC","version":2,"t":[{"z":"!!","n":"A"},{"z":"!!","n":"B"}]}']
  ])('rejects %s', (_, text) => {
    expect(() => decodeTaskQr(text)).toThrow();
  });
});
