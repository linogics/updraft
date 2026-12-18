import * as Cesium from 'cesium';

import { markerStyle } from '#lib/live/live';
import type { LivePilot } from '#lib/sync/api/http';

/** Live pilots as a dot with the label. Stale ones fade, an SOS is red. */
export class LiveLayer {
  private entities: Cesium.Entity[] = [];

  constructor(private viewer: Cesium.Viewer) {}

  /** `exaggeration` is the terrain scale, as for the tracks. A pilot without a known altitude sticks to the ground. */
  set(pilots: LivePilot[], now: number, exaggeration: number) {
    this.clear();
    for (const p of pilots) {
      if (!p.last) continue;

      const { text, alpha, sos } = markerStyle(p, now);
      const color = (sos ? Cesium.Color.RED : p.mine ? Cesium.Color.LIME : Cesium.Color.DODGERBLUE).withAlpha(alpha);
      const known = p.last.alt > 0;
      this.entities.push(
        this.viewer.entities.add({
          position: Cesium.Cartesian3.fromDegrees(p.last.lon, p.last.lat, known ? p.last.alt * exaggeration : 0),
          point: {
            pixelSize: sos ? 14 : 10,
            color,
            outlineColor: Cesium.Color.WHITE.withAlpha(alpha),
            outlineWidth: 2,
            heightReference: known ? Cesium.HeightReference.NONE : Cesium.HeightReference.CLAMP_TO_GROUND,
            disableDepthTestDistance: Number.POSITIVE_INFINITY
          },
          label: {
            text,
            font: '12px sans-serif',
            fillColor: color,
            outlineColor: Cesium.Color.BLACK.withAlpha(alpha),
            outlineWidth: 3,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
            pixelOffset: new Cesium.Cartesian2(0, -12),
            heightReference: known ? Cesium.HeightReference.NONE : Cesium.HeightReference.CLAMP_TO_GROUND,
            disableDepthTestDistance: Number.POSITIVE_INFINITY
          }
        })
      );
    }

    this.viewer.scene.requestRender();
  }

  private clear() {
    for (const e of this.entities) this.viewer.entities.remove(e);
    this.entities = [];
  }

  destroy() {
    this.clear();
  }
}
