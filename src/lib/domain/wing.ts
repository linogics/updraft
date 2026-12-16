import { bearing, distance, headingDelta } from '@linogics/updraft-analysis/domain/geo';
import type { Fix } from '@linogics/updraft-analysis/domain/model';

import { indexAt, positionAt } from './timeline';

const G = 9.81;
const MAX_BANK = 60;
const MAX_PITCH = 30;
/** Half span of the window that turn rate and speed are measured over, ms. */
const HALF_MS = 2_000;
/** Raw banks are averaged over this many samples, one per second, centred on the time. */
const SMOOTH_STEPS = [-2, -1, 0, 1, 2];
const SMOOTH_MS = 1_000;
/** Below this ground speed (m/s) the track gives no heading or turn. */
const MIN_SPEED = 0.5;

export interface WingPose {
  /** Compass degrees, 0 = north, clockwise. */
  heading: number;
  /** Degrees, positive when banked right. */
  bank: number;
  /** Degrees of the flight path, positive nose up. */
  pitch: number;
}

/** Lowest airspeed (m/s) a wing flies at, for the pitch. */
const MIN_AIRSPEED = 8;

/** Bank of a coordinated turn, degrees. Positive omega (rad/s) is a right turn. */
export const turnBank = (speed: number, omega: number): number =>
  Math.max(-MAX_BANK, Math.min(MAX_BANK, (Math.atan((speed * omega) / G) * 180) / Math.PI));

/** Unsmoothed bank at t from the heading change and ground speed over a short window. */
function rawBank(fixes: Fix[], t: number): number {
  const a = positionAt(fixes, t - HALF_MS);
  const b = positionAt(fixes, t);
  const c = positionAt(fixes, t + HALF_MS);
  const speed = distance(a, c) / ((2 * HALF_MS) / 1000);
  if (speed < MIN_SPEED) return 0;
  const omega = (headingDelta(bearing(a, b), bearing(b, c)) * Math.PI) / 180 / (HALF_MS / 1000);
  return turnBank(speed, omega);
}

/** Ground speed (m/s) and end points of the window around t. */
function track(fixes: Fix[], t: number) {
  const a = positionAt(fixes, t - HALF_MS);
  const c = positionAt(fixes, t + HALF_MS);
  return { a, c, ground: distance(a, c), moving: distance(a, c) / ((2 * HALF_MS) / 1000) >= MIN_SPEED };
}

/**
 * The last heading before t at which the pilot moved, else the first one after it, else north.
 * shortcut: linear over the fixes of a rest, cache per track when long ground waits make frames slow.
 */
function restHeading(fixes: Fix[], t: number): number {
  const at = indexAt(fixes, t);
  for (let i = at; i >= 0; i--) {
    const w = track(fixes, fixes[i].t);
    if (w.moving) return bearing(w.a, w.c);
  }

  for (let i = at + 1; i < fixes.length; i++) {
    const w = track(fixes, fixes[i].t);
    if (w.moving) return bearing(w.a, w.c);
  }

  return 0;
}

/**
 * Heading, bank and pitch of the wing at time t, from the track alone.
 * Heading and pitch follow the track over +-2 s. The bank is a 5 s moving average of the turn bank,
 * so it does not jump with GPS noise. Stateless, so scrubbing and video export give the same pose.
 */
export function wingPose(fixes: Fix[], t: number): WingPose {
  const { a, c, ground, moving } = track(fixes, t);
  const heading = moving ? bearing(a, c) : restHeading(fixes, t);
  // Into wind the ground speed is far below the airspeed, and GPS noise over a short distance would tip the wing.
  const run = Math.max(ground, (MIN_AIRSPEED * 2 * HALF_MS) / 1000);
  const climb = moving ? (Math.atan2(c.alt - a.alt, run) * 180) / Math.PI : 0;
  const pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, climb));
  const bank = SMOOTH_STEPS.reduce((s, k) => s + rawBank(fixes, t + k * SMOOTH_MS), 0) / SMOOTH_STEPS.length;
  return { heading, bank, pitch };
}
