import { describe, expect, it } from 'vitest';

import {
  axisLabel,
  chartCsv,
  energySeries,
  fixSeries,
  flightCsv,
  valuesAt,
  windAt,
  windOnGrid,
  windPoints,
  windRows
} from './chartValues';
import { UNIT_PRESETS } from './units';

const fixes = [0, 1000, 2000].map((t, i) => ({ t, lat: 47, lon: 8, alt: 1000 + i * 10 }));
const lf = (ground?: Float32Array, timeOffset = 0) =>
  ({
    flight: { fixes },
    analysis: {
      speed: Float32Array.from([10, 20, 30]),
      vario: Float32Array.from([0, 1, 2]),
      phases: [],
      wind: { samples: [{ t: 1000, alt: 1500, speed: 5, direction: 270, quality: 1 }] }
    },
    ground,
    altOffset: 0,
    timeOffset
  }) as never;

describe('energySeries', () => {
  it('adds the speed height v^2 / 2g', () => {
    const e = energySeries([1000, 1000], [0, 20]);
    expect(e[0]).toBe(1000);
    expect(e[1]).toBeCloseTo(1000 + 400 / 19.62, 6);
  });
});

describe('fixSeries', () => {
  it('has no AGL without ground, no wind series, and an energy series', () => {
    expect(Array.from(fixSeries(lf(), 'agl')!).every(Number.isNaN)).toBe(true);
    expect(Array.from(fixSeries(lf(new Float32Array([100, 100, 100])), 'agl')!)).toEqual([900, 910, 920]);
    expect(fixSeries(lf(), 'wind')).toBeNull();
    expect(fixSeries(lf(), 'energy')![0]).toBeCloseTo(1000 + 100 / 19.62, 6);
    expect(Array.from(fixSeries(lf(), 'vario')!)).toEqual([0, 1, 2]);
  });
});

describe('wind series', () => {
  it('maps samples to the studio clock in seconds', () => {
    expect(windPoints(lf(undefined, 500))).toEqual([{ t: 1.5, speed: 5, direction: 270 }]);
  });

  it('puts a sample on the nearest grid point and leaves the rest empty', () => {
    expect(windOnGrid([0, 2, 4], [{ t: 3.4, speed: 5, direction: 90 }])).toEqual([null, null, 5]);
    expect(windOnGrid([0, 2, 4], [{ t: 20, speed: 5, direction: 90 }])).toEqual([null, null, null]);
  });

  it('finds the nearest sample within reach only', () => {
    const pts = [{ t: 10, speed: 5, direction: 90 }];
    expect(windAt(pts, 60)).toBe(pts[0]);
    expect(windAt(pts, 500)).toBeNull();
  });
});

describe('valuesAt', () => {
  it('lists only the values that exist', () => {
    const rows = valuesAt({ vario: [1], agl: [NaN] }, { t: 0, speed: 5, direction: 270 }, 0, UNIT_PRESETS.metric);
    expect(rows.map((r) => r.text)).toEqual(['+1.0 m/s', '18 km/h 270°']);
  });
});

describe('windRows', () => {
  it('lists the nearby wind of each pilot that has one', () => {
    const rows = windRows(
      [
        { name: 'A', color: 'red', points: [{ t: 0, speed: 5, direction: 270 }] },
        { name: 'B', color: 'blue', points: [{ t: 900, speed: 3, direction: 90 }] }
      ],
      30,
      UNIT_PRESETS.metric
    );
    expect(rows).toEqual([{ name: 'A', color: 'red', text: '18 km/h 270°' }]);
  });
});

describe('axisLabel', () => {
  it('uses the display unit', () => {
    expect(axisLabel('alt', 1000, UNIT_PRESETS.imperial)).toBe('3281 ft');
    expect(axisLabel('vario', 1.26, UNIT_PRESETS.metric)).toBe('1.3 m/s');
    expect(axisLabel('glide', 12.4, UNIT_PRESETS.metric)).toBe('12 :1');
  });
});

describe('chartCsv', () => {
  it('writes ISO times and leaves missing values empty', () => {
    expect(chartCsv([0, 1000], [{ header: 'a (m)', values: [1.234, NaN] }])).toBe(
      'time,a (m)\n1970-01-01T00:00:00.000Z,1.23\n1970-01-01T00:00:01.000Z,\n'
    );
  });

  it('builds one row per fix in the unit preferences, with wind at the nearest fix', () => {
    const lines = flightCsv(lf(undefined, 0), UNIT_PRESETS.imperial).trim().split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toContain('(ft)');
    expect(lines[0].endsWith('(°)')).toBe(true);
    expect(lines[2].endsWith(',18,270')).toBe(false);
    expect(lines[2].endsWith(',270')).toBe(true);
    expect(lines[1].endsWith(',,')).toBe(true);
  });
});
