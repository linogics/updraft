import { describe, expect, it } from 'vitest';

import {
  DEFAULT_GAP,
  distanceValidity,
  type GapPilot,
  type GapTask,
  launchValidity,
  leadingWeightIntegral,
  parseGapParams,
  scoreGap,
  timeValidity,
  weights
} from './gap';

describe('parseGapParams', () => {
  it('returns the defaults for anything that is not an object', () => {
    expect(parseGapParams(null)).toEqual(DEFAULT_GAP);
    expect(parseGapParams('x')).toEqual(DEFAULT_GAP);
  });

  it('keeps valid fields and replaces invalid ones', () => {
    const p = parseGapParams({
      nominalDistance: 40,
      minDistance: -1,
      nominalTime: NaN,
      leadingRatio: 30,
      useLeading: 1
    });
    expect(p).toEqual({ ...DEFAULT_GAP, nominalDistance: 40 });
  });

  it('rounds the pilots present to a whole number', () => {
    expect(parseGapParams({ pilotsPresent: 12.4 }).pilotsPresent).toBe(12);
  });
});

describe('launchValidity', () => {
  it('is 1 at the nominal launch and above', () => {
    expect(launchValidity(96, 100)).toBeCloseTo(1, 3);
    expect(launchValidity(100, 100)).toBe(1);
  });

  it('is about 0.1 when 20% of the pilots launch, as the edition says', () => {
    expect(launchValidity(20, 100)).toBeCloseTo(0.115, 2);
  });

  it('is 0 without pilots', () => {
    expect(launchValidity(0, 100)).toBe(0);
    expect(launchValidity(0, 0)).toBe(0);
  });
});

describe('distanceValidity', () => {
  it('is 1 when everybody flies the nominal distance', () => {
    expect(distanceValidity([70, 70, 70], 70, 70, 5)).toBe(1);
  });

  it('is 0 for a field that stays at the minimum distance, and without pilots', () => {
    expect(distanceValidity([5, 5], 5, 70, 5)).toBe(0);
    expect(distanceValidity([], 0, 70, 5)).toBe(0);
  });

  it('follows the formula for a short task', () => {
    // The area is (1.3 * 20 + 0) / 2 = 13, the sum over the minimum is 10 and two pilots fly.
    expect(distanceValidity([15, 5], 15, 25, 5)).toBeCloseTo(10 / 26, 10);
  });

  it('stays at 1 for a task longer than nominal when the field flies far', () => {
    expect(distanceValidity([100, 90, 100], 100, 70, 5)).toBe(1);
  });
});

describe('timeValidity', () => {
  it('is 1 at and above the nominal time', () => {
    expect(timeValidity(1.5, 1.5, 0, 70)).toBeCloseTo(1, 2);
    expect(timeValidity(3, 1.5, 0, 70)).toBeCloseTo(1, 2);
  });

  it('is 0 for a very short best time', () => {
    expect(timeValidity(0.05, 1.5, 0, 70)).toBe(0);
  });

  it('uses the best distance when nobody reached the end of the speed section', () => {
    expect(timeValidity(null, 1.5, 35, 70)).toBeCloseTo(timeValidity(0.75, 1.5, 0, 70), 10);
    expect(timeValidity(null, 1.5, 70, 70)).toBeCloseTo(1, 2);
  });

  it('never goes down when the best time goes up', () => {
    let last = -1;
    for (let t = 0; t <= 1.5; t += 0.05) {
      const v = timeValidity(t, 1.5, 0, 70);
      expect(v).toBeGreaterThanOrEqual(last);
      last = v;
    }
  });
});

describe('weights', () => {
  it('gives distance 0.9 and all the rest to leading when nobody is in goal', () => {
    const w = weights(0, 0.26, true);
    expect(w.distance).toBeCloseTo(0.9, 10);
    expect(w.leading).toBeCloseTo(0.1, 10);
    expect(w.time).toBeCloseTo(0, 10);
  });

  it('matches the paragliding chart of the edition at 100% in goal', () => {
    const w = weights(1, 0.26, true);
    expect(w.distance).toBeCloseTo(0.361, 3);
    expect(w.leading).toBeCloseTo(0.166, 3);
    expect(w.distance + w.leading + w.time).toBeCloseTo(1, 10);
  });

  it('turns leading off', () => {
    const w = weights(0.5, 0.26, false);
    expect(w.leading).toBe(0);
    expect(w.time).toBeCloseTo(1 - w.distance, 10);
  });
});

const HOUR = 3_600_000;
// A 60 km task, 50 km of it speed section, started at time 0.
const TASK: GapTask = { distance: 60_000, speedDistance: 50_000, firstStart: 0, deadline: null };
const PARAMS = { ...DEFAULT_GAP, nominalDistance: 40, nominalTime: 60 };

/** A pilot in goal after `hours` of speed section who led by `lead` (1 is the front, larger is later along the course). */
function goalPilot(id: string, hours: number, lead = 1): GapPilot {
  const end = hours * HOUR;
  const steps = [1, 2, 3, 4, 5].map((k) => ({ t: (end * k * lead) / 5, togo: 50_000 * (1 - k / 5) }));

  return { id, started: true, distance: 60_000, inGoal: true, reachedEss: true, speedTime: end, endTime: end, steps };
}

const landed = (id: string, km: number, endHours = 2): GapPilot => ({
  id,
  started: true,
  distance: km * 1000,
  inGoal: false,
  reachedEss: false,
  speedTime: null,
  endTime: endHours * HOUR,
  steps: [{ t: 0.5 * HOUR, togo: Math.max(0, 50_000 - km * 1000) }]
});

describe('leadingWeightIntegral', () => {
  const weight = (q: number) => (1 - 10 ** (9 * q - 9)) ** 5 * (1 - 10 ** (-3 * q)) ** 2;

  it('matches a numeric integral of the weight', () => {
    for (const p of [0.1, 0.5, 0.9, 1]) {
      let sum = 0;
      const n = 20_000;
      for (let i = 0; i < n; i++) sum += weight(((i + 0.5) / n) * p) * (p / n);
      expect(leadingWeightIntegral(p)).toBeCloseTo(sum, 6);
    }
  });

  it('starts at 0 and never goes down', () => {
    expect(leadingWeightIntegral(0)).toBe(0);
    let last = 0;
    for (let p = 0.05; p <= 1; p += 0.05) {
      const v = leadingWeightIntegral(p);
      expect(v).toBeGreaterThanOrEqual(last);
      last = v;
    }
  });

  it('weighs the edition curve like the chart: 0.5 with 18% of the speed section left', () => {
    expect(weight(0.18)).toBeCloseTo(0.5, 1);
  });
});

describe('scoreGap', () => {
  it('gives the fastest pilot in goal all time and distance points on a day everybody lands in goal', () => {
    const pilots = [goalPilot('a', 1), goalPilot('b', 1.2), goalPilot('c', 1.5)];
    const r = scoreGap(pilots, TASK, PARAMS);
    expect(r.goalRatio).toBe(1);
    expect(r.validity.task).toBeGreaterThan(0.9);
    const [a, b, c] = r.pilots;
    expect(a.time).toBeCloseTo(r.available.time, 1);
    expect(a.distance).toBeCloseTo(r.available.distance, 1);
    expect(b.distance).toBe(a.distance);
    expect(a.time).toBeGreaterThan(b.time);
    expect(b.time).toBeGreaterThan(c.time);
    expect(a.total).toBeCloseTo(a.distance + a.time + a.leading, 1);
  });

  it('follows the time points table of the edition for a best time of one hour', () => {
    const pilots = [
      goalPilot('best', 1),
      goalPilot('p80', 1 + (8 * 60 + 42) / 3600),
      goalPilot('p50', 1 + (26 * 60 + 7) / 3600),
      goalPilot('p0', 2)
    ];
    const [best, p80, p50, p0] = scoreGap(pilots, TASK, PARAMS).pilots;
    expect(p80.time / best.time).toBeCloseTo(0.8, 2);
    expect(p50.time / best.time).toBeCloseTo(0.5, 2);
    expect(p0.time).toBe(0);
  });

  it('awards no time points and gives the rest of the day to leading when nobody is in goal', () => {
    const r = scoreGap([landed('a', 30), landed('b', 20)], TASK, PARAMS);
    expect(r.goal).toBe(0);
    expect(r.available.time).toBe(0);
    expect(r.available.distance).toBeCloseTo(9 * r.available.leading, -1);
    expect(r.pilots[0].distance).toBeGreaterThan(r.pilots[1].distance);
  });

  it('lets a single pilot take every available point of the categories he flew', () => {
    const r = scoreGap([goalPilot('only', 1.5)], TASK, { ...PARAMS, pilotsPresent: 0 });
    expect(r.flying).toBe(1);
    expect(r.pilots[0].leading).toBeCloseTo(r.available.leading, 1);
    expect(r.pilots[0].time).toBeCloseTo(r.available.time, 1);
    expect(r.pilots[0].total).toBeCloseTo(r.available.distance + r.available.time + r.available.leading, 0);
  });

  it('gives more leading points to the pilot who led earlier', () => {
    const r = scoreGap([goalPilot('early', 1.2, 0.8), goalPilot('late', 1.2, 1)], TASK, PARAMS);
    expect(r.pilots[0].leading).toBeGreaterThan(r.pilots[1].leading);
    expect(r.pilots[0].leading).toBeCloseTo(r.available.leading, 1);
  });

  it('never gives a further pilot fewer distance points or a faster pilot fewer time points', () => {
    const r = scoreGap(
      [
        goalPilot('s1', 1),
        goalPilot('s2', 1.1),
        goalPilot('s3', 1.4),
        landed('l1', 45),
        landed('l2', 30),
        landed('l3', 10)
      ],
      TASK,
      PARAMS
    );
    const by = (id: string) => r.pilots.find((p) => p.id === id)!;
    expect(by('s1').time).toBeGreaterThanOrEqual(by('s2').time);
    expect(by('s2').time).toBeGreaterThanOrEqual(by('s3').time);
    expect(by('s3').distance).toBeGreaterThanOrEqual(by('l1').distance);
    expect(by('l1').distance).toBeGreaterThanOrEqual(by('l2').distance);
    expect(by('l2').distance).toBeGreaterThanOrEqual(by('l3').distance);
  });

  it('scores a pilot who did not start the minimum distance and no leading', () => {
    const none: GapPilot = { ...landed('n', 0), started: false, steps: [] };
    const r = scoreGap([goalPilot('a', 1), none], TASK, PARAMS);
    expect(r.pilots[1].leading).toBe(0);
    expect(r.pilots[1].distance).toBeCloseTo((5 / 60) * r.available.distance, 1);
  });

  it('returns zero points for an empty field', () => {
    const r = scoreGap([], TASK, PARAMS);
    expect(r.validity.task).toBe(0);
    expect(r.pilots).toEqual([]);
  });
});
