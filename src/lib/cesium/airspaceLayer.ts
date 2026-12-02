import * as Cesium from 'cesium';

import {
  CLASS_COLORS,
  classOf,
  isVisible,
  type Limit,
  limitHeight,
  limitsOf,
  SKIPPED_TYPES
} from '#lib/airspace/model';
import type { AirspacePrefsValue } from '#lib/airspace/prefs';
import type { AirspaceFeature } from '#lib/airspace/tiles';
import { groundSeries } from '#lib/map/groundHeights';

/** Boundary spacing and ground tile zoom for terrain-following limits. */
const MAX_SEGMENT = 500;
const GROUND_ZOOM = 10;
const M_PER_DEG = 111_320;

type Ring = number[][];
const isAgl = (l: Limit) => l.ref === 'GND' && l.value > 0;

/** Inserts points so that no edge is longer than MAX_SEGMENT metres. */
function densify(r: Ring): Ring {
  const out: Ring = [];
  for (let i = 0; i < r.length - 1; i++) {
    const [x0, y0] = r[i];
    const [x1, y1] = r[i + 1];
    const d = Math.hypot((x1 - x0) * Math.cos((y0 * Math.PI) / 180), y1 - y0) * M_PER_DEG;
    const n = Math.max(1, Math.ceil(d / MAX_SEGMENT));
    for (let k = 0; k < n; k++) out.push([x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n]);
  }

  out.push(r[r.length - 1]);
  return out;
}

/** Airspaces as translucent extruded volumes in one primitive. Not pickable, so the pilot and camera are unaffected. */
export class AirspaceLayer {
  private primitive?: Cesium.Primitive;
  private generation = 0;

  constructor(private viewer: Cesium.Viewer) {}

  /** Rebuilds the volumes. AGL limits wait for ground tiles, a newer call cancels an older one. */
  async set(features: AirspaceFeature[], prefs: AirspacePrefsValue, exaggeration: number, qnh: number) {
    const gen = ++this.generation;
    this.clear();
    const items = features
      // Own OpenAir features carry their file colour and skip the openAIP class and floor filters.
      .filter(
        (f) =>
          !SKIPPED_TYPES.includes(String(f.properties.type).toLowerCase()) &&
          (typeof f.properties.color === 'string' || isVisible(f.properties, prefs))
      )
      .map((f) => {
        const { lower, upper } = limitsOf(f.properties);
        const agl = isAgl(lower) || isAgl(upper);
        const polys = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).map(
          (rings) => (agl ? rings.map(densify) : rings)
        );
        return { p: f.properties, lower, upper, agl, polys };
      });

    // One ground lookup for every boundary point of the AGL airspaces, in ring order.
    const points = items.filter((i) => i.agl).flatMap((i) => i.polys.flat(2));
    let ground: Float32Array | undefined;
    if (points.length) {
      try {
        ground = await groundSeries(
          points.map(([lon, lat]) => ({ lat, lon })),
          GROUND_ZOOM
        );
      } catch (err) {
        console.error(err);
      }

      if (gen !== this.generation || this.viewer.isDestroyed()) return;
    }

    let at = 0;
    const instances: Cesium.GeometryInstance[] = [];
    for (const { p, lower, upper, agl, polys } of items) {
      // Per-point ground for AGL airspaces, 0 when sampling failed (the old flat behaviour).
      const grounds = polys.map((rings) => rings.map((r) => r.map(() => (agl && ground ? ground[at++] : 0))));
      const minGround = agl && ground ? grounds.flat(2).reduce((a, b) => Math.min(a, b), Infinity) : 0;
      const height = (l: Limit) => limitHeight(l, { qnh, ground: minGround }) * exaggeration;
      const floor = height(lower);
      const ceiling = height(upper);
      if (ceiling <= floor) continue;
      const color = Cesium.Color.fromCssColorString(
        typeof p.color === 'string' ? p.color : CLASS_COLORS[classOf(p.icao_class)]
      ).withAlpha(prefs.opacity * 0.6);
      // The AGL side follows the ground, the other side stays flat. An AGL ceiling carries the per-point heights.
      const follows = ground && agl ? (isAgl(upper) ? upper : lower) : undefined;
      const flat = follows === upper ? floor : ceiling;
      polys.forEach((rings, pi) => {
        const hier = (r: Ring, gi: number) =>
          follows
            ? Cesium.Cartesian3.fromDegreesArrayHeights(
                r.flatMap((c, k) => [c[0], c[1], (grounds[pi][gi][k] + follows.value) * exaggeration])
              )
            : Cesium.Cartesian3.fromDegreesArray(r.flatMap((c) => [c[0], c[1]]));
        const [outer, ...holes] = rings;
        instances.push(
          new Cesium.GeometryInstance({
            geometry: new Cesium.PolygonGeometry({
              polygonHierarchy: new Cesium.PolygonHierarchy(
                hier(outer, 0),
                holes.map((h, i) => new Cesium.PolygonHierarchy(hier(h, i + 1)))
              ),
              ...(follows
                ? { perPositionHeight: true, extrudedHeight: flat }
                : { height: floor, extrudedHeight: ceiling }),
              vertexFormat: Cesium.PerInstanceColorAppearance.VERTEX_FORMAT
            }),
            attributes: { color: Cesium.ColorGeometryInstanceAttribute.fromColor(color) }
          })
        );
      });
    }

    if (instances.length) {
      this.primitive = this.viewer.scene.primitives.add(
        new Cesium.Primitive({
          geometryInstances: instances,
          appearance: new Cesium.PerInstanceColorAppearance({ translucent: true, closed: true }),
          allowPicking: false
        })
      );
    }

    this.viewer.scene.requestRender();
  }

  private clear() {
    if (this.primitive && !this.viewer.isDestroyed()) this.viewer.scene.primitives.remove(this.primitive);
    this.primitive = undefined;
  }

  destroy() {
    this.generation++;
    this.clear();
  }
}
