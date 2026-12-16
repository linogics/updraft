import { measureSegment } from '@linogics/updraft-analysis/domain/measure';
import * as Cesium from 'cesium';

import type { MeasurePoint, MeasureState } from '#lib/state/measure.svelte';
import { unitPrefs } from '#lib/state/units.svelte';
import { formatDistance } from '#lib/ui/units';

const WHITE = Cesium.Color.WHITE;
/** Cesium's own tolerance between a click and a drag. */
const CLICK_PX = 5;

const LABEL = {
  font: '600 12px sans-serif',
  fillColor: WHITE,
  outlineColor: Cesium.Color.BLACK,
  outlineWidth: 3,
  style: Cesium.LabelStyle.FILL_AND_OUTLINE,
  disableDepthTestDistance: Number.POSITIVE_INFINITY
};

/**
 * The measure tool in the 3D view: a click on the terrain adds a point, a drag moves one, points and the straight lines between
 * them are drawn at their heights. A point shows once its height is known. Returns the function that removes it.
 */
export function attachMeasure3d(viewer: Cesium.Viewer, state: MeasureState, exaggeration: () => number): () => void {
  const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
  const controls = viewer.scene.screenSpaceCameraController;
  // Index of the point of each marker, to tell which one is under the pointer.
  // Plain bookkeeping for picking, nothing renders from it.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const markers = new Map<Cesium.Entity, number>();
  const pointAt = (position: Cesium.Cartesian2) =>
    markers.get((viewer.scene.pick(position) as { id?: Cesium.Entity } | undefined)?.id as Cesium.Entity);

  const groundAt = (position: Cesium.Cartesian2) => {
    const ray = viewer.camera.getPickRay(position);
    const hit = ray && viewer.scene.globe.pick(ray, viewer.scene);
    if (!hit) return null;
    const c = Cesium.Cartographic.fromCartesian(hit);
    return { lat: Cesium.Math.toDegrees(c.latitude), lon: Cesium.Math.toDegrees(c.longitude), pos: hit };
  };

  /** The point being dragged. It moves in the state on release, so the heights load once. */
  let drag = $state.raw<{
    i: number;
    point: MeasurePoint;
    down: Cesium.Cartesian2;
    to: ReturnType<typeof groundAt>;
    cameraOn: boolean;
  } | null>(null);

  const drop = () => {
    if (!drag) return;
    const { i, point, to, cameraOn } = drag;
    drag = null;
    controls.enableInputs = cameraOn;
    // The Delete key during a drag shifts the points, then nothing moves.
    if (to && state.points[i] === point) state.move(i, to);
  };

  handler.setInputAction((e: Cesium.ScreenSpaceEventHandler.PositionedEvent) => {
    const i = state.active ? pointAt(e.position) : undefined;
    if (i === undefined) return;
    state.selected = i;
    drag = { i, point: state.points[i], down: e.position, to: null, cameraOn: controls.enableInputs };
    controls.enableInputs = false;
  }, Cesium.ScreenSpaceEventType.LEFT_DOWN);

  const move = (e: Cesium.ScreenSpaceEventHandler.MotionEvent) => {
    if (!drag) return;
    // A click may wobble a few pixels, that is not a drag.
    if (!drag.to && Cesium.Cartesian2.distance(drag.down, e.endPosition) <= CLICK_PX) return;
    const to = groundAt(e.endPosition);
    if (to) drag = { ...drag, to };
  };

  // Cesium reports a held Shift, Ctrl or Alt as another event, a release must not get lost.
  const { SHIFT, CTRL, ALT } = Cesium.KeyboardEventModifier;
  for (const key of [undefined, SHIFT, CTRL, ALT]) {
    handler.setInputAction(move, Cesium.ScreenSpaceEventType.MOUSE_MOVE, key);
    handler.setInputAction(drop, Cesium.ScreenSpaceEventType.LEFT_UP, key);
  }

  handler.setInputAction((e: Cesium.ScreenSpaceEventHandler.PositionedEvent) => {
    // A click on a point selects it, which LEFT_DOWN did already.
    if (!state.active || pointAt(e.position) !== undefined) return;
    const at = groundAt(e.position);
    if (at) state.add(at);
  }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

  let entities: Cesium.Entity[] = [];
  const clear = () => {
    for (const e of entities) viewer.entities.remove(e);
    entities = [];
    markers.clear();
  };

  const stop = $effect.root(() => {
    $effect(() => {
      clear();
      const scale = exaggeration();
      const at = (state.active ? state.points : []).map((p, i) => {
        // The dragged point follows the pointer on the ground.
        if (drag?.i === i && drag.to) return { i, p: drag.to, pos: drag.to.pos };
        const h = state.height(p);
        return h === null ? null : { i, p, pos: Cesium.Cartesian3.fromDegrees(p.lon, p.lat, h * scale) };
      });

      for (const p of at) {
        if (!p) continue;
        const marker = viewer.entities.add({
          position: p.pos,
          point: {
            pixelSize: 10,
            color: p.i === state.selected ? Cesium.Color.fromCssColorString('#ffd400') : WHITE,
            outlineColor: Cesium.Color.BLACK,
            outlineWidth: 2,
            disableDepthTestDistance: Number.POSITIVE_INFINITY
          },
          label: {
            ...LABEL,
            text: String(p.i + 1),
            verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
            pixelOffset: new Cesium.Cartesian2(0, -10)
          }
        });
        entities.push(marker);
        markers.set(marker, p.i);
      }

      for (let i = 1; i < at.length; i++) {
        const a = at[i - 1];
        const b = at[i];
        if (!a || !b) continue;
        const { distance } = measureSegment({ ...a.p, height: null }, { ...b.p, height: null });
        entities.push(
          viewer.entities.add({
            position: Cesium.Cartesian3.midpoint(a.pos, b.pos, new Cesium.Cartesian3()),
            label: { ...LABEL, text: formatDistance(distance, unitPrefs.units) }
          })
        );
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
    if (drag) controls.enableInputs = drag.cameraOn;
    handler.destroy();
    clear();
  };
}
