import type { CircleStat, Fix, FlightCircling, Thermal } from '../model.ts';
import { circles } from './circles.ts';
import { fitCircle, type Vec, velocity } from './wind.ts';

const M_PER_DEG = 111_320;
const RAD = Math.PI / 180;
const G = 9.81;
/** Same plausible airspeed range as the wind fit, m/s. */
const MIN_AIRSPEED = 5;
const MAX_AIRSPEED = 30;

/**
 * Figures of each full turn of a climb. `wind` (m/s toward east, north) is taken out of the centre
 * movement, pass null to keep the drift in.
 */
export function circleStats(
  fixes: Fix[],
  vario: number[],
  heading: number[],
  thermal: Pick<Thermal, 'start' | 'end'>,
  wind: Vec | null
): CircleStat[] {
  const o = fixes[thermal.start];
  const kx = M_PER_DEG * Math.cos(o.lat * RAD);
  const xy = (f: Fix): Vec => ({ x: (f.lon - o.lon) * kx, y: (f.lat - o.lat) * M_PER_DEG });

  let prev: { c: Vec; t: number; best: Vec } | null = null;
  return circles(heading, thermal).map(({ start, end }) => {
    const duration = (fixes[end].t - fixes[start].t) / 1000;
    // The end fix is the start of the next turn, so it is left out of centre, lift and fit.
    const idx = Array.from({ length: end - start }, (_, k) => start + k);
    const pts = idx.map((i) => xy(fixes[i]));
    const c = { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
    const t = idx.reduce((s, i) => s + fixes[i].t, 0) / idx.length;
    const bestAt = idx.reduce((b, i) => (vario[i] > vario[b] ? i : b), start);
    const best = xy(fixes[bestAt]);

    let centring: number | null = null;
    if (prev) {
      const dt = (t - prev.t) / 1000;
      const mx = c.x - prev.c.x - (wind?.x ?? 0) * dt;
      const my = c.y - prev.c.y - (wind?.y ?? 0) * dt;
      const tx = prev.best.x - prev.c.x;
      const ty = prev.best.y - prev.c.y;
      const len2 = tx * tx + ty * ty;
      if (len2 >= 1) centring = Math.max(-1, Math.min(1, (mx * tx + my * ty) / len2));
    }

    prev = { c, t, best };

    const vs = idx.map((i) => velocity(fixes, i)).filter((v): v is Vec => v !== null);
    const fit = vs.length >= 8 ? fitCircle(vs) : null;
    const airspeed = fit && fit.r >= MIN_AIRSPEED && fit.r <= MAX_AIRSPEED ? fit.r : null;
    let turn = 0;
    for (let i = start + 1; i <= end; i++) turn += ((heading[i] - heading[i - 1] + 540) % 360) - 180;

    return {
      start,
      end,
      duration,
      direction: turn >= 0 ? 'right' : 'left',
      climb: duration > 0 ? (fixes[end].alt - fixes[start].alt) / duration : 0,
      airspeed,
      radius: airspeed && duration > 0 ? (airspeed * duration) / (2 * Math.PI) : null,
      bank: airspeed && duration > 0 ? Math.atan((2 * Math.PI * airspeed) / (G * duration)) / RAD : null,
      centring
    };
  });
}

/** Turns of every climb and the left against right summary of the flight. */
export function circlingOf(
  fixes: Fix[],
  vario: number[],
  heading: number[],
  thermals: Thermal[],
  wind: Vec | null
): FlightCircling {
  const list = thermals.map((th) => ({
    start: th.start,
    end: th.end,
    circles: circleStats(fixes, vario, heading, th, wind)
  }));
  const all = list.flatMap((th) => th.circles);
  const time = (side: 'left' | 'right') => all.filter((c) => c.direction === side).reduce((s, c) => s + c.duration, 0);
  const climb = (side: 'left' | 'right') => {
    const cs = all.filter((c) => c.direction === side);
    const t = cs.reduce((s, c) => s + c.duration, 0);
    return t > 0 ? cs.reduce((s, c) => s + c.climb * c.duration, 0) / t : null;
  };

  const avg = (v: (number | null)[]) => {
    const known = v.filter((x): x is number => x !== null);
    return known.length ? known.reduce((s, x) => s + x, 0) / known.length : null;
  };

  const total = time('left') + time('right');

  return {
    thermals: list,
    summary: {
      leftShare: total > 0 ? time('left') / total : 0,
      rightShare: total > 0 ? time('right') / total : 0,
      leftClimb: climb('left'),
      rightClimb: climb('right'),
      avgBank: avg(all.map((c) => c.bank)),
      avgRadius: avg(all.map((c) => c.radius))
    }
  };
}
