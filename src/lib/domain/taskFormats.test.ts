import { DEFAULT_TASK, type TaskMeta, type TaskPoint } from '@linogics/updraft-analysis/task/model';
import { describe, expect, it } from 'vitest';

import { writeCup, writeFormatGeo, writeKmlTask, writeXcsoarTask } from './taskFormats';

const points: TaskPoint[] = [
  { lat: 46.1, lon: 8.2, name: 'Take "off"', type: 'takeoff' },
  { lat: -47.5, lon: -8.25, name: 'Start', type: 'sss', radius: 1000 },
  { lat: 47, lon: 9 }
];
const task: TaskMeta = {
  sss: { type: 'race', direction: 'enter', gates: ['10:00:00'] },
  goal: { type: 'line', deadline: '13:30:00' }
};
const plain: TaskMeta = { sss: null, goal: { type: 'cylinder', deadline: null } };

describe('writeCup', () => {
  it('numbers repeated names, CUP needs unique ones', () => {
    const rows = writeCup(
      [
        { lat: 1, lon: 1, name: 'Pass' },
        { lat: 2, lon: 2, name: 'Pass' }
      ],
      DEFAULT_TASK,
      'T'
    ).split('\r\n');
    expect(rows[1]).toMatch(/^"Pass",/);
    expect(rows[2]).toMatch(/^"Pass 2",/);
  });

  it('writes waypoints, task, options and zones', () => {
    expect(writeCup(points, task, 'Day 1').split('\r\n')).toEqual([
      'name,code,country,lat,lon,elev,style,rwdir,rwlen,rwwidth,freq,desc,userdata,pics',
      '"Take ""off""",,,4606.000N,00812.000E,0m,1,,,,,,,',
      '"Start",,,4730.000S,00815.000W,0m,1,,,,,,,',
      '"TP03",,,4700.000N,00900.000E,0m,1,,,,,,,',
      '-----Related Tasks-----',
      '"Day 1","Take ""off""","Start","TP03","TP03"',
      'Options,NoStart=10:00:00,TaskTime=03:30:00',
      'ObsZone=0,Style=1,R1=1000m,A1=180',
      'ObsZone=1,Style=3,R1=400m,A1=180,Line=1',
      ''
    ]);
  });

  it('repeats the first point as takeoff without a takeoff point', () => {
    const out = writeCup(
      [
        { lat: 1, lon: 2 },
        { lat: 3, lon: 4 }
      ],
      plain,
      'T'
    );
    expect(out).toContain('"T","TP01","TP01","TP02","TP02"\r\nObsZone=0,Style=1,R1=400m,A1=180\r\nObsZone=1,');
    expect(out).not.toContain('Options');
  });

  it('carries minutes that round to 60', () => {
    expect(
      writeCup(
        [
          { lat: 10.99999999, lon: 0 },
          { lat: 0, lon: 0 }
        ],
        plain,
        'T'
      )
    ).toContain(',1100.000N,00000.000E,');
  });
});

describe('writeXcsoarTask', () => {
  it('skips takeoff and escapes names', () => {
    const out = writeXcsoarTask([{ ...points[0], name: 'A&B' }, ...points.slice(1)], task);
    expect(out).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<Task type="RT">
  <Point type="Start">
    <Waypoint name="Start" id="1" comment="">
      <Location longitude="-8.25" latitude="-47.5"/>
    </Waypoint>
    <ObservationZone type="Cylinder" radius="1000"/>
  </Point>
  <Point type="Finish">
    <Waypoint name="TP03" id="2" comment="">
      <Location longitude="9" latitude="47"/>
    </Waypoint>
    <ObservationZone type="Line" length="800"/>
  </Point>
</Task>
`);
  });

  it('keeps a takeoff point of a two point task', () => {
    const out = writeXcsoarTask(
      [
        { lat: 1, lon: 2, name: 'A&B', type: 'takeoff' },
        { lat: 3, lon: 4 }
      ],
      plain
    );
    expect(out).toContain('<Point type="Start">\n    <Waypoint name="A&amp;B"');
  });
});

describe('writeKmlTask', () => {
  it('writes route, placemarks and closed 64 step zones', () => {
    const out = writeKmlTask(points, 'A<B');
    expect(out).toContain('<name>A&lt;B</name>');
    expect(out).toContain('<coordinates>8.2,46.1,0 -8.25,-47.5,0 9,47,0</coordinates>');
    expect(out).toContain('<name>Take &quot;off&quot;</name>');
    const ring = /<LinearRing><coordinates>(.*?)<\/coordinates>/.exec(out)![1].split(' ');
    expect(ring).toHaveLength(65);
    expect(ring[0]).toBe(ring[64]);
  });
});

describe('writeFormatGeo', () => {
  it('writes fixed width rows', () => {
    expect(writeFormatGeo(points)).toBe(
      [
        '$FormatGEO',
        'TAKEOF  N 46 06 00.00    E 008 12 00.00      0  Take "off"',
        'START   S 47 30 00.00    W 008 15 00.00      0  Start',
        'TP03    N 47 00 00.00    E 009 00 00.00      0  TP03',
        ''
      ].join('\r\n')
    );
  });
});
