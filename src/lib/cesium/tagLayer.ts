import * as Cesium from 'cesium';

import type { TagFlag } from '#lib/task/results.svelte';

/** Flags of the task points a pilot reached: a dot in the pilot colour on the track and the point name. */
export class TagLayer {
  private entities: Cesium.Entity[] = [];

  constructor(private viewer: Cesium.Viewer) {}

  /** `altOffsets` is the 3D correction per flight id, `exaggeration` the terrain scale, as for the tracks. */
  set(flags: TagFlag[], altOffsets: Map<string, number>, exaggeration: number) {
    this.clear();
    for (const f of flags) {
      const color = Cesium.Color.fromCssColorString(f.color);
      this.entities.push(
        this.viewer.entities.add({
          position: Cesium.Cartesian3.fromDegrees(f.lon, f.lat, (f.alt + (altOffsets.get(f.id) ?? 0)) * exaggeration),
          point: {
            pixelSize: 9,
            color,
            outlineColor: Cesium.Color.WHITE,
            outlineWidth: 2,
            disableDepthTestDistance: Number.POSITIVE_INFINITY
          },
          label: {
            text: f.name,
            font: '12px sans-serif',
            fillColor: color,
            outlineColor: Cesium.Color.BLACK,
            outlineWidth: 3,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
            pixelOffset: new Cesium.Cartesian2(0, -10),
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
