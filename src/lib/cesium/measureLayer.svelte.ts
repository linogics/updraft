import * as Cesium from 'cesium';

import type { MeasureState } from '#lib/state/measure.svelte';

const WHITE = Cesium.Color.WHITE;

/**
 * The measure tool in the 3D view: a click on the terrain adds a point, points and the straight lines between
 * them are drawn at their heights. A point shows once its height is known. Returns the function that removes it.
 */
export function attachMeasure3d(viewer: Cesium.Viewer, state: MeasureState, exaggeration: () => number): () => void {
  const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
  handler.setInputAction((e: Cesium.ScreenSpaceEventHandler.PositionedEvent) => {
    if (!state.active) return;
    const ray = viewer.camera.getPickRay(e.position);
    const hit = ray && viewer.scene.globe.pick(ray, viewer.scene);
    if (!hit) return;
    const c = Cesium.Cartographic.fromCartesian(hit);
    state.add({ lat: Cesium.Math.toDegrees(c.latitude), lon: Cesium.Math.toDegrees(c.longitude) });
  }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

  let entities: Cesium.Entity[] = [];
  const clear = () => {
    for (const e of entities) viewer.entities.remove(e);
    entities = [];
  };

  const stop = $effect.root(() => {
    $effect(() => {
      clear();
      const scale = exaggeration();
      const at = (state.active ? state.points : []).map((p, i) => {
        const h = state.height(p);
        return h === null ? null : { i, pos: Cesium.Cartesian3.fromDegrees(p.lon, p.lat, h * scale) };
      });

      for (const p of at) {
        if (!p) continue;
        entities.push(
          viewer.entities.add({
            position: p.pos,
            point: {
              pixelSize: 10,
              color: p.i === state.selected ? Cesium.Color.fromCssColorString('#ffd400') : WHITE,
              outlineColor: Cesium.Color.BLACK,
              outlineWidth: 2,
              disableDepthTestDistance: Number.POSITIVE_INFINITY
            },
            label: {
              text: String(p.i + 1),
              font: '600 12px sans-serif',
              fillColor: WHITE,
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

      for (let i = 1; i < at.length; i++) {
        const a = at[i - 1];
        const b = at[i];
        if (!a || !b) continue;
        entities.push(
          viewer.entities.add({
            polyline: {
              positions: [a.pos, b.pos],
              width: 2,
              material: new Cesium.PolylineDashMaterialProperty({ color: WHITE, gapColor: Cesium.Color.BLACK }),
              depthFailMaterial: new Cesium.PolylineDashMaterialProperty({ color: WHITE.withAlpha(0.4) })
            }
          })
        );
      }

      viewer.scene.requestRender();
    });
  });

  return () => {
    stop();
    handler.destroy();
    clear();
  };
}
