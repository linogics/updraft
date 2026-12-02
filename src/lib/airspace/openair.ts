import { bearing, destination, distance, type LatLon } from '@linogics/updraft-analysis/domain/geo';

import type { AirspaceFeature } from './tiles';

export interface OpenAirError {
  line: number;
  message: string;
}

const NM = 1852;
const ARC_STEP = 2;
// Higher than any real ceiling, so an unlimited airspace draws to the top.
const UNLIMITED_FL = 999;

const TYPES: Record<string, string> = {
  R: 'restricted',
  Q: 'danger',
  P: 'prohibited',
  CTR: 'ctr',
  TMZ: 'tmz',
  RMZ: 'rmz',
  W: 'wave',
  GP: 'glider_prohibited',
  GSEC: 'glider_sector'
};

interface Limit {
  value: number;
  unit: 'FT' | 'FL' | 'M';
  datum: 'GND' | 'MSL' | 'STD';
}

/** Parses `GND`, `FL95`, `3500ft AMSL`, `1000 ft AGL`, `1500m` or `UNL`. Feet is the default unit. */
function parseLimit(text: string): Limit | undefined {
  const s = text.toUpperCase().replace(/\s+/g, '');
  if (/^(GND|SFC|GROUND|SURFACE)$/.test(s)) return { value: 0, unit: 'FT', datum: 'GND' };
  if (s === 'MSL') return { value: 0, unit: 'FT', datum: 'MSL' };
  if (/^(UNL|UNLIM|UNLIMITED)$/.test(s)) return { value: UNLIMITED_FL, unit: 'FL', datum: 'STD' };
  const fl = /^FL(\d+(?:\.\d+)?)$/.exec(s);
  if (fl) return { value: Number(fl[1]), unit: 'FL', datum: 'STD' };
  const h = /^(\d+(?:\.\d+)?)(FT|M)?(AGL|GND|SFC|AMSL|MSL|STD)?$/.exec(s);
  if (!h) return undefined;
  const ref = h[3];
  const datum = ref === 'AGL' || ref === 'GND' || ref === 'SFC' ? 'GND' : ref === 'STD' ? 'STD' : 'MSL';
  return { value: Number(h[1]), unit: h[2] === 'M' ? 'M' : 'FT', datum };
}

const COORD = String.raw`(\d+(?:\.\d+)?)(?::(\d+(?:\.\d+)?))?(?::(\d+(?:\.\d+)?))?`;
const COORD_RE = new RegExp(String.raw`^${COORD}\s*([NS])\s*,?\s*${COORD}\s*([EW])$`, 'i');

/** Parses `48:12:30 N 011:30:00 E`, `48:12.5 N 11:30.25 E` or decimal degrees. */
function parseCoord(text: string): LatLon | undefined {
  const m = COORD_RE.exec(text.trim());
  if (!m) return undefined;
  const dms = (a: string, b?: string, c?: string) => Number(a) + Number(b ?? 0) / 60 + Number(c ?? 0) / 3600;
  const lat = dms(m[1], m[2], m[3]) * (m[4].toUpperCase() === 'S' ? -1 : 1);
  const lon = dms(m[5], m[6], m[7]) * (m[8].toUpperCase() === 'W' ? -1 : 1);
  const minutesOk = [m[2], m[3], m[6], m[7]].every((x) => x === undefined || Number(x) < 60);
  return minutesOk && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : undefined;
}

type Pos = [number, number];
const pos = (p: LatLon): Pos => [p.lon, p.lat];

/** Points along an arc around `c`, angles in degrees clockwise from north. `dir` +1 is clockwise. */
function arc(c: LatLon, radius: number, from: number, to: number, dir: 1 | -1): Pos[] {
  const sweep = dir > 0 ? (((to - from) % 360) + 360) % 360 : -((((from - to) % 360) + 360) % 360);
  return arcSweep(c, radius, from, sweep);
}

function arcSweep(c: LatLon, radius: number, from: number, sweep: number): Pos[] {
  const steps = Math.max(1, Math.ceil(Math.abs(sweep) / ARC_STEP));
  return Array.from({ length: steps + 1 }, (_, i) => pos(destination(c, from + (sweep * i) / steps, radius)));
}

interface Draft {
  line: number;
  ac: string;
  props: Record<string, unknown>;
  lower?: Limit;
  upper?: Limit;
  ring: Pos[];
  center?: LatLon;
  dir: 1 | -1;
  bad: boolean;
}

/** Parses an OpenAir file. A broken line drops only its airspace, the rest stays. */
export function parseOpenAir(text: string): { features: AirspaceFeature[]; errors: OpenAirError[] } {
  const features: AirspaceFeature[] = [];
  const errors: OpenAirError[] = [];
  let rec: Draft | undefined;

  const finish = () => {
    if (!rec || rec.bad) return;
    const { ring, lower, upper, props, line } = rec;
    if (!lower || !upper) return void errors.push({ line, message: 'missing AL or AH' });
    if (ring.length < 3) return void errors.push({ line, message: 'fewer than 3 points' });
    const first = ring[0];
    const last = ring[ring.length - 1];
    const closed = first[0] === last[0] && first[1] === last[1] ? ring : [...ring, first];
    const lim = (side: string, l: Limit) => ({
      [`${side}_limit_value`]: l.value,
      [`${side}_limit_unit`]: l.unit,
      [`${side}_limit_reference_datum`]: l.datum
    });
    features.push({
      type: 'Feature',
      properties: { ...props, ...lim('lower', lower), ...lim('upper', upper) },
      geometry: { type: 'Polygon', coordinates: [closed] }
    });
  };

  text
    .replace(/^\uFEFF/, '')
    .split(/\r\n|\r|\n/)
    .forEach((raw, i) => {
      const line = i + 1;
      const s = raw.trim();
      if (!s || s.startsWith('*')) return;
      const kw = /^([A-Za-z]+)\s*(.*)$/.exec(s);
      if (!kw) return;
      const key = kw[1].toUpperCase();
      const arg = kw[2].trim();

      if (key === 'AC') {
        finish();
        const ac = arg.toUpperCase();
        const letter = /^[A-G]$/.test(ac);
        rec = {
          line,
          ac,
          props: {
            name: undefined,
            icao_class: letter ? ac : null,
            type: TYPES[ac] ?? (letter ? 'other' : ac.toLowerCase())
          },
          ring: [],
          dir: 1,
          bad: !ac
        };
        if (!ac) errors.push({ line, message: 'missing class after AC' });
        return;
      }

      // Lines before the first AC are file headers.
      if (!rec) return;
      const r = rec;
      const fail = (message: string) => {
        r.bad = true;
        errors.push({ line, message });
      };

      const point = (t: string) => {
        const p = parseCoord(t);
        if (!p) fail(`bad coordinate "${t}"`);
        return p;
      };

      const number = (t: string) => {
        const n = Number(t);
        if (!t || !Number.isFinite(n) || n <= 0) fail(`bad number "${t}"`);
        return n;
      };

      if (key === 'AL' || key === 'AH') {
        const l = parseLimit(arg);
        if (!l) return fail(`bad limit "${arg}"`);
        if (key === 'AL') r.lower = l;
        else r.upper = l;
        return;
      }

      switch (key) {
        case 'AN':
          r.props.name = arg;
          break;
        case 'AY':
          r.props.type = arg.toLowerCase();
          break;
        case 'AF':
          r.props.frequency = arg;
          break;
        case 'AG':
          r.props.station = arg;
          break;

        case 'DP': {
          const p = point(arg);
          if (p) r.ring.push(pos(p));
          break;
        }

        case 'V': {
          const v = /^([A-Za-z])\s*=\s*(.*)$/.exec(arg);
          if (v?.[1].toUpperCase() === 'X') r.center = point(v[2]);
          else if (v?.[1].toUpperCase() === 'D') {
            if (v[2].trim() !== '+' && v[2].trim() !== '-') return fail(`bad direction "${v[2]}"`);
            r.dir = v[2].trim() === '-' ? -1 : 1;
          }

          break;
        }

        case 'DC': {
          const radius = number(arg) * NM;
          if (!r.center) return fail('DC without V X=');
          if (radius > 0) r.ring = arcSweep(r.center, radius, 0, 360);
          break;
        }

        case 'DA': {
          const [rad, a1, a2] = arg.split(',').map((x) => x.trim());
          const radius = number(rad) * NM;
          const from = Number(a1);
          const to = Number(a2);
          if (!Number.isFinite(from) || !Number.isFinite(to) || !a1 || !a2) return fail('bad arc angles');
          if (!r.center) return fail('DA without V X=');
          if (radius > 0) r.ring.push(...arc(r.center, radius, from, to, r.dir));
          break;
        }

        case 'DB': {
          const [t1, ...rest] = arg.split(',');
          const p1 = point(t1);
          const p2 = point(rest.join(','));
          if (!r.center) return fail('DB without V X=');
          if (!p1 || !p2) return;
          const pts = arc(r.center, distance(r.center, p1), bearing(r.center, p1), bearing(r.center, p2), r.dir);
          // Snap the ends to the given points, the computed ones differ by rounding only.
          pts[0] = pos(p1);
          pts[pts.length - 1] = pos(p2);
          r.ring.push(...pts);
          break;
        }

        default:
        // Other keywords (SP, SB, AT, TO, TC, V Z, V W) do not change the geometry.
      }
    });

  finish();
  return { features, errors };
}
