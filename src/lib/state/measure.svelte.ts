import type { LatLon } from '@linogics/updraft-analysis/domain/geo';
import { clearance, type MeasureSegment, measureSegment } from '@linogics/updraft-analysis/domain/measure';

import { groundSeries } from '#lib/map/groundHeights';
import { groundProfile } from '#lib/map/terrainService';
import type { TerrainSample } from '#lib/plugins/api';

export interface MeasurePoint extends LatLon {
  /** Ground height in m MSL, null until it loads or when it cannot load. */
  ground: number | null;
  /** Height the user typed, or the flight altitude of a point taken from a pilot. Wins over the ground. */
  alt: number | null;
}

export interface MeasureRow extends MeasureSegment {
  /** Lowest height of the straight line above the ground. Null until the ground loads. */
  clearance: { min: number; at: LatLon & { distance: number } } | null;
  profile: readonly TerrainSample[] | null;
}

const MAX_POINTS = 50;
const key = (a: LatLon, b: LatLon) => `${a.lat},${a.lon}>${b.lat},${b.lon}`;

/** The measure tool of the studio and the planner. Nothing is saved and nothing is part of undo. */
export class MeasureState {
  active = $state(false);
  points = $state<MeasurePoint[]>([]);
  selected = $state<number | null>(null);
  /** Ground profile per segment, keyed by its ends. */
  private profiles = $state<Record<string, readonly TerrainSample[] | null>>({});

  /** Height of a point for the numbers: the typed or flight height, else the ground. */
  height = (p: MeasurePoint) => p.alt ?? p.ground;

  rows = $derived<MeasureRow[]>(
    this.points.slice(1).map((b, i) => {
      const a = this.points[i];
      const profile = this.profiles[key(a, b)] ?? null;
      const ha = this.height(a);
      const hb = this.height(b);
      return {
        ...measureSegment({ ...a, height: ha }, { ...b, height: hb }),
        clearance: profile && ha != null && hb != null ? clearance(profile, ha, hb) : null,
        profile
      };
    })
  );

  total = $derived({
    distance: this.rows.reduce((s, r) => s + r.distance, 0),
    heightDiff: this.points.length > 1 ? this.diff(this.points[0], this.points[this.points.length - 1]) : null,
    clearance: this.rows.reduce<number | null>(
      (min, r) => (r.clearance ? Math.min(min ?? Infinity, r.clearance.min) : min),
      null
    )
  });

  private diff(a: MeasurePoint, b: MeasurePoint) {
    const ha = this.height(a);
    const hb = this.height(b);
    return ha != null && hb != null ? hb - ha : null;
  }

  toggle(on = !this.active) {
    this.active = on;
    if (!on) this.selected = null;
  }

  add(p: LatLon, alt: number | null = null) {
    if (this.points.length >= MAX_POINTS) return;
    this.points.push({ lat: p.lat, lon: p.lon, ground: null, alt });
    this.selected = this.points.length - 1;
    this.load();
  }

  move(i: number, p: LatLon) {
    if (!this.points[i]) return;
    // A moved pilot point is no longer at the pilot, so it uses the ground again.
    this.points[i] = { lat: p.lat, lon: p.lon, ground: null, alt: null };
    this.load();
  }

  remove(i = this.selected) {
    if (i === null || !this.points[i]) return;
    this.points.splice(i, 1);
    this.selected = this.points.length ? Math.min(i, this.points.length - 1) : null;
  }

  setAlt(i: number, alt: number | null) {
    if (this.points[i]) this.points[i].alt = alt != null && Number.isFinite(alt) ? alt : null;
  }

  clear() {
    this.points = [];
    this.selected = null;
  }

  /** The keys of the tool: M turns it on and off, Escape leaves, Enter adds the map centre, Delete removes. */
  key(e: KeyboardEvent, center: () => LatLon | null): boolean {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const target = e.target as HTMLElement | null;
    if (target?.closest?.('input, select, textarea, [contenteditable]')) return false;
    // Focused controls and open popovers keep Enter, Delete and Escape for themselves.
    const busy =
      !!target?.closest?.('button, a, [role=menuitem]') ||
      !!globalThis.document?.querySelector('[popover]:popover-open');

    if (e.key === 'm' || e.key === 'M') {
      if (!e.repeat) this.toggle();
      return true;
    }

    if (!this.active || busy) return false;
    if (e.key === 'Escape') this.toggle(false);
    else if (e.key === 'Enter') {
      const c = center();
      if (c) this.add(c);
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && this.selected !== null) this.remove();
    else return false;
    return true;
  }

  /** Loads the missing ground heights and segment profiles. Failures leave them null. */
  private load() {
    const pts = this.points;
    const missing = pts.filter((p) => p.ground === null);
    if (missing.length) {
      groundSeries(missing)
        .then((h) => missing.forEach((p, i) => (p.ground = h[i])))
        .catch(() => {});
    }

    for (let i = 1; i < pts.length; i++) {
      const k = key(pts[i - 1], pts[i]);
      if (k in this.profiles) continue;
      this.profiles[k] = null;
      groundProfile(pts[i - 1], pts[i])
        .then((p) => (this.profiles[k] = p))
        // Forget the failure so the next change loads it again.
        .catch(() => delete this.profiles[k]);
    }
  }
}

export const measure = new MeasureState();
