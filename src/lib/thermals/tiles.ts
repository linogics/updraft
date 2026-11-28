import type { ThermalMonth, ThermalTime } from './prefs';

// kk7 raster tiles in TMS order (y flipped). MapLibre uses scheme 'tms', Cesium uses {reverseY} for y.
// kk7 answers 403 unless the src query param matches the Referer host (and 127.0.0.1 is always rejected).
export const THERMAL_ATTRIBUTION = 'Thermals: thermal.kk7.ch';

const src = encodeURIComponent(typeof location === 'undefined' ? '' : location.hostname);

/** Tile URL template of one kk7 layer for a season and a time of day. */
export function thermalTileUrl(kind: 'thermals' | 'skyways', month: ThermalMonth, time: ThermalTime) {
  return `https://thermal.kk7.ch/tiles/${kind}_${month}_${time}/{z}/{x}/{y}.png?src=${src}`;
}

export const THERMAL_MAX_ZOOM = 12;
