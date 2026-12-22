import { describe, expect, it } from 'vitest';

import {
  DEFAULT_TASK,
  parseTaskMeta,
  parseTaskPoint,
  readXctsk,
  type TaskMeta,
  type TaskPoint,
  writeRouteGpx,
  writeXctsk
} from './task';

const route = [
  { lat: 46.1, lon: 8.2 },
  { lat: 46.3, lon: 8.5 }
];

describe('route export', () => {
  it('writes an XCTrack task with one cylinder per point', () => {
    const task = JSON.parse(writeXctsk(route)) as { turnpoints: unknown[] };
    expect(task).toMatchObject({ taskType: 'CLASSIC', version: 1, earthModel: 'WGS84' });
    expect(task.turnpoints).toEqual([
      { radius: 400, waypoint: { name: 'TP01', description: '', lat: 46.1, lon: 8.2, altSmoothed: 0 } },
      { radius: 400, waypoint: { name: 'TP02', description: '', lat: 46.3, lon: 8.5, altSmoothed: 0 } }
    ]);
  });

  it('writes a GPX route with escaped title', () => {
    const gpx = writeRouteGpx(route, 'A & B');
    expect(gpx).toContain('<name>A &amp; B</name>');
    expect(gpx).toContain('<rtept lat="46.3" lon="8.5"><name>TP02</name></rtept>');
  });
});

describe('xctsk round trip', () => {
  const points: TaskPoint[] = [
    { lat: 46.1, lon: 8.2, name: 'Launch', type: 'takeoff', radius: 1000 },
    { lat: 46.2, lon: 8.3, type: 'sss', radius: 3000 },
    { lat: 46.25, lon: 8.4, name: 'Pass' },
    { lat: 46.3, lon: 8.5, type: 'ess', radius: 2000 },
    { lat: 46.35, lon: 8.6, name: 'Goal', radius: 500 }
  ];
  const task: TaskMeta = {
    sss: { type: 'elapsed', direction: 'exit', gates: ['11:00:00', '12:30:00'] },
    goal: { type: 'line', deadline: '19:00:00' }
  };

  it('keeps points and settings', () => {
    expect(readXctsk(writeXctsk(points, task))).toEqual({ points, task });
  });

  it('keeps a plain route plain', () => {
    expect(readXctsk(writeXctsk(route))).toEqual({ points: route, task: DEFAULT_TASK });
  });

  it('reads an XCTrack file', () => {
    const file = JSON.stringify({
      taskType: 'CLASSIC',
      version: 1,
      turnpoints: [
        { type: 'TAKEOFF', radius: 400, waypoint: { name: 'A', lat: 1, lon: 2, altSmoothed: 100 } },
        { type: 'SSS', radius: 5000, waypoint: { name: 'B', lat: 1.1, lon: 2.1 } },
        { radius: 400.4, waypoint: { name: 'TP03', lat: 1.2, lon: 2.2 } }
      ],
      sss: { type: 'RACE', direction: 'ENTER', timeGates: ['11:00:00Z'] },
      goal: { type: 'CYLINDER', deadline: '23:00:00Z' }
    });
    expect(readXctsk(file)).toEqual({
      points: [
        { lat: 1, lon: 2, name: 'A', type: 'takeoff' },
        { lat: 1.1, lon: 2.1, name: 'B', type: 'sss', radius: 5000 },
        { lat: 1.2, lon: 2.2 }
      ],
      task: {
        sss: { type: 'race', direction: 'enter', gates: ['11:00:00'] },
        goal: { type: 'cylinder', deadline: '23:00:00' }
      }
    });
  });

  it.each([
    ['not json', 'x'],
    ['version 3', '{"version":3,"turnpoints":[]}'],
    ['one point', '{"version":1,"turnpoints":[{"waypoint":{"lat":1,"lon":2}}]}'],
    ['bad position', '{"version":1,"turnpoints":[{"waypoint":{"lat":1,"lon":2}},{"waypoint":{"lat":91,"lon":2}}]}'],
    [
      'two starts',
      '{"version":1,"turnpoints":[{"type":"SSS","waypoint":{"lat":1,"lon":2}},{"type":"SSS","waypoint":{"lat":1,"lon":3}}]}'
    ]
  ])('rejects %s', (_, text) => {
    expect(() => readXctsk(text)).toThrow();
  });
});

describe('stored task data', () => {
  it('checks points', () => {
    expect(parseTaskPoint({ lat: 1, lon: 2 })).toEqual({ lat: 1, lon: 2 });
    expect(parseTaskPoint({ lat: 1, lon: 2, name: 'A', radius: 5, type: 'ess', x: 1 })).toEqual({
      lat: 1,
      lon: 2,
      name: 'A',
      radius: 5,
      type: 'ess'
    });

    for (const bad of [
      { radius: 0 },
      { radius: 1.5 },
      { radius: 1e6 },
      { type: 'goal' },
      { name: 1 },
      { name: ' a' },
      { name: '\ud800' },
      { name: 'a\udc00b' }
    ]) {
      expect(parseTaskPoint({ lat: 1, lon: 2, ...bad })).toBeNull();
    }
  });

  it('checks settings', () => {
    expect(parseTaskMeta(DEFAULT_TASK)).toEqual(DEFAULT_TASK);
    expect(parseTaskMeta({ sss: null, goal: { type: 'line', deadline: '25:00:00' } })).toBeNull();
    expect(parseTaskMeta({ sss: { type: 'race', direction: 'up', gates: [] }, goal: DEFAULT_TASK.goal })).toBeNull();
  });
});

describe('a point name from a file', () => {
  const cut = `${'a'.repeat(39)}\u{1F600}`;
  const read = (name: string) =>
    readXctsk(
      JSON.stringify({
        taskType: 'CLASSIC',
        version: 1,
        turnpoints: [{ waypoint: { name, lat: 1, lon: 2 } }, { waypoint: { lat: 3, lon: 4 } }]
      })
    ).points[0];

  it('keeps no half of a character', () => {
    expect(read(cut).name).toBe('a'.repeat(39));
    expect(read('\ud800Ridge').name).toBe('Ridge');
  });
});
