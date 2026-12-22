import type { LatLon } from '@linogics/updraft-analysis/domain/geo';
import { radiusOf } from '@linogics/updraft-analysis/task/model';
import { goalLine } from '@linogics/updraft-analysis/task/route';
import * as Cesium from 'cesium';

import { nameOf } from '#lib/domain/task';
import type { StudioTaskValue } from '#lib/task/studioTask.svelte';
import { pointColor } from '#lib/task/style';

/**
 * Top of the cylinders, metres above the WGS84 ellipsoid. An extruded ellipse needs a fixed base and top,
 * so the cylinders stand from sea level up to here and clear every alpine summit.
 */
const TOP = 4000;

/** The task in 3D: translucent cylinders with names, the goal line and the optimised route as a dashed line on the ground. */
export class TaskLayer {
  private entities: Cesium.Entity[] = [];

  constructor(private viewer: Cesium.Viewer) {}

  /** `path` is the optimised route of the task. */
  set(value: StudioTaskValue | null, path: LatLon[] = []) {
    this.clear();
    if (!value) {
      this.viewer.scene.requestRender();
      return;
    }

    const { points, task } = value;
    points.forEach((p, i) => {
      const color = Cesium.Color.fromCssColorString(pointColor(p, i, points.length));
      const r = radiusOf(p);
      this.add({
        position: Cesium.Cartesian3.fromDegrees(p.lon, p.lat),
        ellipse: {
          semiMajorAxis: r,
          semiMinorAxis: r,
          height: 0,
          extrudedHeight: TOP,
          material: color.withAlpha(0.12),
          outline: true,
          outlineColor: color.withAlpha(0.8)
        }
      });
      this.add({
        position: Cesium.Cartesian3.fromDegrees(p.lon, p.lat, TOP),
        label: {
          text: nameOf(p, i),
          font: '14px sans-serif',
          fillColor: color,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 3,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
          disableDepthTestDistance: Number.POSITIVE_INFINITY
        }
      });
    });

    const line = goalLine(points, task);
    if (line) {
      this.add({
        wall: {
          positions: Cesium.Cartesian3.fromDegreesArray(line.flatMap((p) => [p.lon, p.lat])),
          minimumHeights: [0, 0],
          maximumHeights: [TOP, TOP],
          material: Cesium.Color.fromCssColorString(
            pointColor(points[points.length - 1], points.length - 1, points.length)
          ).withAlpha(0.25),
          outline: true
        }
      });
    }

    this.add({
      polyline: {
        positions: Cesium.Cartesian3.fromDegreesArray(path.flatMap((p) => [p.lon, p.lat])),
        width: 3,
        material: new Cesium.PolylineDashMaterialProperty({ color: Cesium.Color.WHITE, dashLength: 16 }),
        clampToGround: true
      }
    });

    this.viewer.scene.requestRender();
  }

  private add(o: Cesium.Entity.ConstructorOptions) {
    this.entities.push(this.viewer.entities.add(o));
  }

  private clear() {
    for (const e of this.entities) this.viewer.entities.remove(e);
    this.entities = [];
  }

  destroy() {
    this.clear();
  }
}
