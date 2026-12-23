import type { LatLon } from '@linogics/updraft-analysis/domain/geo';
import { destination } from '@linogics/updraft-analysis/domain/geo';
import { radiusOf, type TaskMeta, type TaskPoint } from '@linogics/updraft-analysis/task/model';

import { xmlEscape } from './formats/common';
import { nameOf } from './task';
import { walkRuns } from './walk';

const CIRCLE_STEPS = 64;
const CRLF = '\r\n';

/** Hemisphere letter, whole degrees and the rest as units of `perDeg` per degree, rounded so the rest never reaches `perDeg`. */
function split(value: number, perDeg: number) {
  const total = Math.round(Math.abs(value) * perDeg);
  return { neg: value < 0, deg: Math.floor(total / perDeg), rest: total % perDeg };
}

const pad = (n: number, w: number) => String(n).padStart(w, '0');
const fixed = (n: number, w: number, d: number) => n.toFixed(d).padStart(w, '0');

/** `DDMM.mmmN` or `DDDMM.mmmE`, the coordinate format of SeeYou. */
const cupCoord = (v: number, lat: boolean) => {
  const { neg, deg, rest } = split(v, 60_000);
  return `${pad(deg, lat ? 2 : 3)}${fixed(rest / 1000, 6, 3)}${lat ? (neg ? 'S' : 'N') : neg ? 'W' : 'E'}`;
};

/** `N 46 06 00.00` or `E 008 12 00.00`, the coordinate format of FormatGEO. */
const geoCoord = (v: number, lat: boolean) => {
  const { neg, deg, rest } = split(v, 360_000);
  const hemi = lat ? (neg ? 'S' : 'N') : neg ? 'W' : 'E';
  return `${hemi} ${pad(deg, lat ? 2 : 3)} ${pad(Math.floor(rest / 6000), 2)} ${fixed((rest % 6000) / 100, 5, 2)}`;
};

const csv = (s: string) => `"${s.replaceAll('"', '""')}"`;

const secs = (t: string) => {
  const [h, m, s] = t.split(':').map(Number);
  return h * 3600 + m * 60 + s;
};

const hms = (n: number) => `${pad(Math.floor(n / 3600), 2)}:${pad(Math.floor((n % 3600) / 60), 2)}:${pad(n % 60, 2)}`;

/**
 * SeeYou CUP file with the points as waypoints and the route as a task. The task lists takeoff, the points and landing.
 * Without a `takeoff` point the first point also serves as takeoff. The landing is the goal.
 * Waypoint names must be unique in a CUP file, so a repeated name gets a number, for example `Pass 2`.
 */
export function writeCup(points: TaskPoint[], task: TaskMeta, title: string): string {
  const seen = new Set<string>();
  const names = points.map((p, i) => {
    let name = nameOf(p, i);
    for (let k = 2; seen.has(name); k++) name = `${nameOf(p, i)} ${k}`;
    seen.add(name);
    return name;
  });
  const rows = points.map(
    (p, i) => `${csv(names[i])},,,${cupCoord(p.lat, true)},${cupCoord(p.lon, false)},0m,1,,,,,,,`
  );
  const hasTakeoff = points[0]?.type === 'takeoff';
  const tps = hasTakeoff ? points.slice(1) : points;
  const tpNames = hasTakeoff ? names.slice(1) : names;
  const list = [names[0], ...tpNames, names[names.length - 1]];

  const last = tps.length - 1;
  const zones = tps.map((p, i) => {
    const line = i === last && task.goal.type === 'line';
    // Style 3 points the line towards the previous point, 1 is symmetrical.
    return `ObsZone=${i},Style=${line ? 3 : 1},R1=${radiusOf(p)}m,A1=180${line ? ',Line=1' : ''}`;
  });

  const options: string[] = [];
  const first = task.sss?.gates[0];
  if (first) options.push(`NoStart=${first}`);

  if (first && task.goal.deadline) {
    const t = secs(task.goal.deadline) - secs(first);
    if (t > 0) options.push(`TaskTime=${hms(t)}`);
  }

  return [
    'name,code,country,lat,lon,elev,style,rwdir,rwlen,rwwidth,freq,desc,userdata,pics',
    ...rows,
    '-----Related Tasks-----',
    [title, ...list].map(csv).join(','),
    ...(options.length ? [`Options,${options.join(',')}`] : []),
    ...zones,
    ''
  ].join(CRLF);
}

/**
 * XCSoar task file (`RT`, racing task). A `takeoff` point is left out because XCSoar tasks start at the start point.
 * The first remaining point is Start, the last is Finish. Altitudes are left out so XCSoar reads them from the terrain.
 */
export function writeXcsoarTask(points: TaskPoint[], task: TaskMeta): string {
  const all = points.map((p, i) => ({ p, name: nameOf(p, i) }));
  const list = all[0]?.p.type === 'takeoff' && all.length > 2 ? all.slice(1) : all;
  const body = list.map(({ p, name }, i) => {
    const finish = i === list.length - 1;
    const kind = i === 0 ? 'Start' : finish ? 'Finish' : 'Turn';
    const r = radiusOf(p);
    const zone =
      finish && task.goal.type === 'line'
        ? `<ObservationZone type="Line" length="${2 * r}"/>`
        : `<ObservationZone type="Cylinder" radius="${r}"/>`;
    return `  <Point type="${kind}">
    <Waypoint name="${xmlEscape(name)}" id="${i + 1}" comment="">
      <Location longitude="${p.lon}" latitude="${p.lat}"/>
    </Waypoint>
    ${zone}
  </Point>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<Task type="RT">
${body.join('\n')}
</Task>
`;
}

/** KML for Google Earth: the route line, walk legs in their own color, a placemark per point and a cylinder outline per point. */
export function writeKmlTask(points: (TaskPoint & { via?: LatLon[] })[], title: string): string {
  const ll = (p: { lat: number; lon: number }) => `${p.lon},${p.lat},0`;
  const marks = points.map(
    (p, i) =>
      `<Placemark><name>${xmlEscape(nameOf(p, i))}</name><Point><coordinates>${ll(p)}</coordinates></Point></Placemark>`
  );
  const zones = points.map((p, i) => {
    const ring = Array.from({ length: CIRCLE_STEPS + 1 }, (_, k) =>
      ll(destination(p, ((k % CIRCLE_STEPS) * 360) / CIRCLE_STEPS, radiusOf(p)))
    );
    return `<Placemark><name>${xmlEscape(nameOf(p, i))} zone</name><styleUrl>#zone</styleUrl><Polygon><tessellate>1</tessellate><outerBoundaryIs><LinearRing><coordinates>${ring.join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`;
  });
  const lines = walkRuns(points).map(
    (r) =>
      `<Placemark><name>${xmlEscape(title)}</name><styleUrl>#${r.walk ? 'walk' : 'route'}</styleUrl><LineString><tessellate>1</tessellate><coordinates>${r.points
        .flatMap((p, i) => [...(i ? (p.via ?? []) : []), p])
        .map(ll)
        .join(' ')}</coordinates></LineString></Placemark>`
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
<Document>
<name>${xmlEscape(title)}</name>
<Style id="route"><LineStyle><color>ff0080ff</color><width>3</width></LineStyle></Style>
${points.some((p) => p.walk) ? '<Style id="walk"><LineStyle><color>ff50af4c</color><width>3</width></LineStyle></Style>\n' : ''}<Style id="zone"><LineStyle><color>ff0080ff</color><width>2</width></LineStyle><PolyStyle><color>400080ff</color></PolyStyle></Style>
${lines.join('\n')}
${marks.join('\n')}
${zones.join('\n')}
</Document>
</kml>
`;
}

/** Short name of FormatGEO, six upper case letters and digits. */
const geoName = (p: TaskPoint, i: number) => {
  const s = nameOf(p, i)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
  return (s || `TP${pad(i + 1, 2)}`).padEnd(6);
};

/** FormatGEO waypoint list (GpsDump) for older Flytec and Brauniger instruments. Altitudes are 0. */
export function writeFormatGeo(points: TaskPoint[]): string {
  const rows = points.map(
    (p, i) =>
      `${geoName(p, i)}  ${geoCoord(p.lat, true)}    ${geoCoord(p.lon, false)}  ${String(0).padStart(5)}  ${nameOf(p, i)}`
  );
  return ['$FormatGEO', ...rows, ''].join(CRLF);
}
