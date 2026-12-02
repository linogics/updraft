import type { Crossing } from './crossings';
import { classOf, limitHeight, limitsOf } from './model';
import type { AirspaceFeature } from './tiles';

export interface Violation {
  feature: AirspaceFeature;
  /** Inclusive fix index span where the track is inside the airspace volume. */
  start: number;
  end: number;
}

/**
 * Spans where the track is inside the airspace volume: horizontally in a crossing range and between floor and ceiling.
 * Class G is no restriction, own OpenAir features (with a `color`) always count. Without ground heights a GND floor of 0
 * is below the track and every other ground-relative limit is skipped.
 */
export function findViolations(
  fixes: ArrayLike<{ alt: number }>,
  ground: ArrayLike<number> | undefined,
  crossings: Crossing[],
  qnh: number
): Violation[] {
  const out: Violation[] = [];
  for (const { feature, ranges } of crossings) {
    const p = feature.properties;
    if (typeof p.color !== 'string' && classOf(p.icao_class) === 'G') continue;
    const { lower, upper } = limitsOf(p);
    const height = (limit: typeof lower, i: number) =>
      ground
        ? limitHeight(limit, { qnh, ground: ground[i] })
        : limit.ref !== 'GND'
          ? limitHeight(limit, { qnh, ground: 0 })
          : limit === lower && limit.value === 0
            ? -Infinity
            : NaN;

    for (const [a, b] of ranges) {
      let start = -1;
      for (let i = a; i <= b + 1; i++) {
        // NaN fails both comparisons, so a skipped limit is never a violation.
        const inside = i <= b && fixes[i].alt >= height(lower, i) && fixes[i].alt <= height(upper, i);
        if (inside && start < 0) start = i;
        else if (!inside && start >= 0) {
          out.push({ feature, start, end: i - 1 });
          start = -1;
        }
      }
    }
  }

  return out.sort((x, y) => x.start - y.start);
}
