import * as Cesium from 'cesium';
import { flushSync } from 'svelte';
import { describe, expect, it, vi } from 'vitest';

import { MeasureState } from '#lib/state/measure.svelte';

import { attachMeasure3d } from './measureLayer.svelte';

const actions = new Map<number, (e: unknown) => void>();
vi.mock('cesium', async (original) => ({
  ...(await original<typeof Cesium>()),
  ScreenSpaceEventHandler: class {
    setInputAction(fn: (e: unknown) => void, type: number) {
      actions.set(type, fn);
    }
    destroy() {}
  }
}));
vi.mock('#lib/map/groundHeights', () => ({
  groundSeries: async (pts: unknown[]) => Float32Array.from(pts, () => 1000)
}));
vi.mock('#lib/map/terrainService', () => ({ groundProfile: async () => [] }));

const tick = () => new Promise((r) => setTimeout(r, 0));

function setup() {
  const entities: Cesium.Entity[] = [];
  const screen = { enableInputs: true };
  let under: Cesium.Entity | undefined;
  let ground = Cesium.Cartesian3.fromDegrees(8, 46);
  const viewer = {
    camera: { getPickRay: () => ({}) },
    scene: {
      canvas: {},
      globe: { pick: () => ground },
      pick: () => under && { id: under },
      screenSpaceCameraController: screen,
      requestRender() {}
    },
    entities: {
      add(o: Cesium.Entity.ConstructorOptions) {
        const e = new Cesium.Entity(o);
        entities.push(e);
        return e;
      },
      remove: (e: Cesium.Entity) => void entities.splice(entities.indexOf(e), 1)
    }
  };
  const state = new MeasureState();
  state.toggle(true);
  const detach = attachMeasure3d(viewer as unknown as Cesium.Viewer, state, () => 1);
  return {
    state,
    entities,
    screen,
    detach,
    over: (e: Cesium.Entity | undefined) => (under = e),
    aim: (lon: number, lat: number) => (ground = Cesium.Cartesian3.fromDegrees(lon, lat)),
    fire: (type: Cesium.ScreenSpaceEventType, x = 0) =>
      actions.get(type)!({ position: { x: 0, y: 0 }, endPosition: { x, y: 0 } })
  };
}

const { LEFT_CLICK, LEFT_DOWN, LEFT_UP, MOUSE_MOVE } = Cesium.ScreenSpaceEventType;

describe('attachMeasure3d', () => {
  it('drags a point while the camera holds still and labels the legs', async () => {
    const t = setup();
    t.state.add({ lat: 46, lon: 8 });
    t.state.add({ lat: 46, lon: 8.1 });
    await tick();
    flushSync();
    const texts = t.entities.map((e) => e.label?.text?.getValue(Cesium.JulianDate.now()) as string | undefined);
    expect(texts.some((x) => x?.endsWith('km'))).toBe(true);

    t.over(t.entities[0]);
    t.fire(LEFT_DOWN);
    expect(t.screen.enableInputs).toBe(false);
    t.aim(8.05, 46.2);
    t.fire(MOUSE_MOVE, 20);
    flushSync();
    t.fire(LEFT_UP);
    expect(t.screen.enableInputs).toBe(true);
    expect(t.state.points[0].lat).toBeCloseTo(46.2);
    expect(t.state.points[0].lon).toBeCloseTo(8.05);
    expect(t.state.points).toHaveLength(2);
    t.detach();
  });

  it('keeps a point in place on a wobbly click', async () => {
    const t = setup();
    t.state.add({ lat: 46, lon: 8 }, 2500);
    await tick();
    flushSync();
    t.over(t.entities[0]);
    t.fire(LEFT_DOWN);
    t.aim(8.05, 46.2);
    t.fire(MOUSE_MOVE, 2);
    t.fire(LEFT_UP);
    expect(t.state.points[0]).toMatchObject({ lat: 46, lon: 8, alt: 2500 });
    t.detach();
  });

  it('selects a point on click instead of adding one on top of it', async () => {
    const t = setup();
    t.state.add({ lat: 46, lon: 8 });
    t.state.add({ lat: 46, lon: 8.1 });
    await tick();
    flushSync();
    t.over(t.entities[0]);
    t.fire(LEFT_DOWN);
    t.fire(LEFT_UP);
    t.fire(LEFT_CLICK);
    expect(t.state.points).toHaveLength(2);
    expect(t.state.selected).toBe(0);
    expect(t.state.points[0].ground).toBe(1000);
    t.detach();
  });
});
