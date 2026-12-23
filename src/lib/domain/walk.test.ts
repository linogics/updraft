import { DEFAULT_TASK, parseTaskPoint, type TaskMeta, type TaskPoint } from '@linogics/updraft-analysis/task/model';
import { describe, expect, it } from 'vitest';

import { flights, writeRouteGpx } from './task';
import { writeKmlTask } from './taskFormats';
import {
  climbOf,
  DEFAULT_WALK_SPEEDS,
  insertPoint,
  keepWalk,
  parseWalkSpeeds,
  removePoint,
  walkRuns,
  walkSeconds
} from './walk';

const a = { lat: 0, lon: 0 };
const b = { lat: 0, lon: 1 };
const c = { lat: 0, lon: 2 };
const x = { lat: 1, lon: 1 };
const walked = (p: TaskPoint): TaskPoint => ({ ...p, walk: true });

describe('walk flag of a point', () => {
  it('keeps true, leaves false and absent out, rejects anything else', () => {
    expect(parseTaskPoint(walked(a))).toEqual(walked(a));
    expect(parseTaskPoint({ ...a, walk: false })).toStrictEqual(a);
    expect(parseTaskPoint(a)).toStrictEqual(a);
    expect(parseTaskPoint({ ...a, walk: 1 })).toBeNull();
  });
});

describe('walkSeconds', () => {
  it('adds half of the smaller of the horizontal and vertical times to the larger (DIN 33466)', () => {
    // 9 km flat takes 2 h, 400 m up takes 1 h.
    expect(walkSeconds(9000, { ascent: 400, descent: 0 }, DEFAULT_WALK_SPEEDS)).toBe(2.5 * 3600);
    // 800 m up and 600 m down take 3 h, 4.5 km takes 1 h.
    expect(walkSeconds(4500, { ascent: 800, descent: 600 }, DEFAULT_WALK_SPEEDS)).toBe(3.5 * 3600);
  });

  it('sums the rises and falls of a profile', () => {
    expect(climbOf([100, 150, 120, 180].map((height) => ({ height })))).toEqual({ ascent: 110, descent: 30 });
  });

  it('takes the default for each stored speed that is no positive number', () => {
    expect(parseWalkSpeeds({ up: 300, flat: -1, down: 'x' })).toEqual({ up: 300, flat: 4.5, down: 600 });
    expect(parseWalkSpeeds(null)).toEqual(DEFAULT_WALK_SPEEDS);
  });
});

describe('route edits', () => {
  it('walks both halves of a split walk leg', () => {
    expect(insertPoint([a, walked(c)], 1, b)).toEqual([a, walked(b), walked(c)]);
    expect(insertPoint([a, c], 1, b)).toEqual([a, b, c]);
  });

  it('walks a merged leg only when both legs were walked', () => {
    expect(removePoint([a, walked(b), walked(c)], 1)).toEqual([a, walked(c)]);
    expect(removePoint([a, walked(b), c], 1)).toStrictEqual([a, c]);
    expect(removePoint([a, b, walked(c)], 1)).toStrictEqual([a, c]);
  });

  it('drops the flag of a new first point and keeps the last leg', () => {
    expect(removePoint([a, walked(b), walked(c)], 0)).toStrictEqual([b, walked(c)]);
    expect(removePoint([a, walked(b), c], 2)).toEqual([a, walked(b)]);
  });
});

describe('keepWalk', () => {
  const prev = [a, walked(b), c];

  it('keeps the flag of an unchanged leg that comes without one', () => {
    expect(keepWalk([a, b, c, x], prev)).toEqual([a, walked(b), c, x]);
  });

  it('finds a leg again after the URL rounded its points', () => {
    const fine = { lat: 1.000004, lon: 2.000004 };
    expect(keepWalk([a, { lat: 1, lon: 2 }], [a, walked(fine)])).toStrictEqual([a, walked({ lat: 1, lon: 2 })]);
  });

  it('does not walk a new leg and obeys false', () => {
    expect(keepWalk([x, b, c], prev)).toStrictEqual([x, b, c]);
    expect(keepWalk([a, { ...b, walk: false }], prev)).toStrictEqual([a, b]);
  });

  it('ignores a flag on the first point', () => {
    expect(keepWalk([walked(a), walked(b)], [])).toStrictEqual([a, walked(b)]);
  });
});

describe('walkRuns', () => {
  it('groups the legs of the same kind into one line', () => {
    expect(walkRuns([a, b, walked(c), walked(x)])).toEqual([
      { walk: false, points: [a, b] },
      { walk: true, points: [b, walked(c), walked(x)] }
    ]);
    expect(walkRuns([a])).toEqual([]);
  });
});

describe('exports of a route with walk legs', () => {
  const route: TaskPoint[] = [a, { ...b, type: 'sss' }, walked({ ...c, name: 'Hut' }), x];
  const task: TaskMeta = {
    sss: { type: 'race', direction: 'exit', gates: ['10:00:00'] },
    goal: { type: 'line', deadline: null }
  };

  it('gives one task per flown stretch', () => {
    expect(flights(route, task)).toEqual([
      {
        points: [
          { ...a, name: 'TP01' },
          { ...b, type: 'sss', name: 'TP02' }
        ],
        task: { ...DEFAULT_TASK, sss: task.sss }
      },
      {
        points: [
          { ...c, name: 'Hut' },
          { ...x, name: 'TP04' }
        ],
        task: { sss: null, goal: task.goal }
      }
    ]);
    expect(flights([a, walked(b)], task)).toEqual([]);
  });

  it('leaves a route without walk legs alone', () => {
    const plain = [a, b];
    expect(flights(plain, task)).toEqual([{ points: plain, task }]);
  });

  it('writes flown stretches as GPX routes and walked ones as tracks after them', () => {
    const gpx = writeRouteGpx(route, 'T');
    expect(gpx.match(/<rte>|<trk>/g)).toEqual(['<rte>', '<rte>', '<trk>']);
    expect(gpx).toContain('<type>hiking</type><trkseg>\n<trkpt lat="0" lon="1"><name>TP02</name></trkpt>');
    expect(writeRouteGpx([a, b], 'T')).not.toContain('<trk>');
  });

  it('draws walk legs of a KML in their own style', () => {
    expect(writeKmlTask(route, 'T').match(/#(route|walk)</g)).toEqual(['#route<', '#walk<', '#route<']);
    expect(writeKmlTask([a, b], 'T')).not.toContain('walk');
  });
});
