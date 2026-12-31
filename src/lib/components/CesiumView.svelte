<script lang="ts">
  import { fallbackColors } from '@linogics/updraft-glider/wingModel';
  import * as Cesium from 'cesium';
  import { onMount, untrack } from 'svelte';

  import { openAirFiles } from '#lib/airspace/openairFiles.svelte';
  import { airspacePrefs } from '#lib/airspace/prefs.svelte';
  import { qnhState } from '#lib/airspace/qnh.svelte';
  import { studioAirspaces, useAirspaces } from '#lib/airspace/studioAirspaces.svelte';
  import { AirspaceLayer } from '#lib/cesium/airspaceLayer';
  import { CameraController, viewFromCamera } from '#lib/cesium/cameraModes';
  import { beginCapture, captureFrame } from '#lib/cesium/capture';
  import { FlightLayer } from '#lib/cesium/flightLayer';
  import { LiveLayer } from '#lib/cesium/liveLayer';
  import { attachMeasure3d } from '#lib/cesium/measureLayer.svelte';
  import { TagLayer } from '#lib/cesium/tagLayer';
  import { TaskLayer } from '#lib/cesium/taskLayer';
  import { ThermalLayer } from '#lib/cesium/thermalLayer';
  import { createViewer, sampleGroundHeight, setBasemap, setTerrain } from '#lib/cesium/viewer';
  import { XcRoute } from '#lib/cesium/xcRoute';
  import { loadRuntimeConfig } from '#lib/config';
  import { altitudeOffset } from '#lib/domain/align';
  import { viewAt } from '#lib/domain/cameraPath';
  import type { BasemapId, TerrainSource } from '#lib/domain/scene';
  import { designs } from '#lib/gliders/designs.svelte';
  import { gliders } from '#lib/gliders/gliders.svelte';
  import { pollWhileVisible, REFRESH_MS } from '#lib/live/live';
  import { liveLayerPrefs } from '#lib/live/prefs.svelte';
  import { m } from '#lib/paraglide/messages';
  import { colorPrefs } from '#lib/state/colorPrefs.svelte';
  import { measure } from '#lib/state/measure.svelte';
  import type { StudioState } from '#lib/state/studio.svelte';
  import { thermalPrefs } from '#lib/state/thermalPrefs.svelte';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { xcPrefs } from '#lib/state/xcPrefs.svelte';
  import type { LivePilot } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';
  import { studioTask } from '#lib/task/studioTask.svelte';
  import { thermalOverlayPrefs } from '#lib/thermals/prefs.svelte';

  let { studio, onerror }: { studio: StudioState; onerror?: (err: unknown) => void } = $props();

  let container: HTMLDivElement;
  let viewer: Cesium.Viewer | undefined = $state.raw();
  let ready = $state(false);
  let notice = $state<string>(m.cesium_loading_view());
  // Plain registry read by imperative code, never by templates.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const layers = new Map<string, FlightLayer>();
  let xcRoute: XcRoute | undefined = $state.raw();
  let taskLayer: TaskLayer | undefined = $state.raw();
  let tagLayer: TagLayer | undefined = $state.raw();
  let airspaceLayer: AirspaceLayer | undefined = $state.raw();
  let thermalLayer: ThermalLayer | undefined = $state.raw();
  let liveLayer: LiveLayer | undefined = $state.raw();
  let livePilots = $state.raw<LivePilot[]>([]);
  let detachMeasure: (() => void) | undefined;

  /** Loads a terrain source and re-aligns every track so takeoff sits on the ground. */
  let terrainRequest = 0;
  let appliedTerrain: TerrainSource | undefined;
  let appliedBasemap: BasemapId | undefined;
  async function applyTerrain(v: Cesium.Viewer, source: TerrainSource) {
    const request = ++terrainRequest;
    appliedTerrain = source;
    notice = m.cesium_loading_terrain();
    const used = await setTerrain(v, source);
    appliedTerrain = used;
    // Local lookup handed to studio state once, not reactive itself.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const offsets = new Map<string, number>();
    await Promise.all(
      studio.flights.map(async ({ flight }) => {
        const f0 = flight.fixes[0];
        offsets.set(flight.id, altitudeOffset(f0.alt, await sampleGroundHeight(v, used, f0.lat, f0.lon)));
      })
    );
    if (request !== terrainRequest || v.isDestroyed()) return;
    studio.setAltOffsets(offsets);
    if (used !== source) studio.terrain = used;
    notice = used !== source ? m.cesium_ion_fallback() : '';
  }

  onMount(() => {
    let alive = true;
    let camera: CameraController | undefined;
    // Set while a capture renders extra frames for tiles, so the camera does not move again.
    let cameraHold = false;
    const setHold = (hold: boolean) => (cameraHold = hold);

    (async () => {
      const { cesiumIonToken } = await loadRuntimeConfig();
      if (!alive) return;
      appliedBasemap = studio.basemap;
      const v = createViewer(container, appliedBasemap, cesiumIonToken);
      viewer = v;
      studio.viewer = v;
      await applyTerrain(v, studio.terrain);
      if (!alive) return;

      for (const lf of studio.flights) {
        layers.set(
          lf.flight.id,
          new FlightLayer(
            v,
            lf,
            () => studio.time,
            () => studio.exaggeration
          )
        );
      }

      camera = new CameraController(v);
      xcRoute = new XcRoute(v);
      taskLayer = new TaskLayer(v);
      tagLayer = new TagLayer(v);
      airspaceLayer = new AirspaceLayer(v);
      thermalLayer = new ThermalLayer(v);
      liveLayer = new LiveLayer(v);
      detachMeasure = attachMeasure3d(v, measure, () => studio.exaggeration);

      v.scene.preRender.addEventListener(() => {
        const sel = studio.selected;
        // Sun position follows the recorded clock of the selected flight.
        if (studio.lighting && sel) Cesium.JulianDate.fromDate(new Date(studio.localTime(sel)), v.clock.currentTime);
        const layer = sel && layers.get(sel.flight.id);
        if (cameraHold) return;
        const view = studio.camera === 'keys' ? viewAt(studio.cameraTracks, studio.time) : undefined;
        camera!.update(
          studio.camera,
          layer ? { position: layer.cartesianAt(studio.time), heading: layer.headingAt(studio.time) } : undefined,
          view
        );
      });

      const spheres = [...layers.values()].map((l) => l.boundingSphere());
      if (spheres.length) {
        v.camera.flyToBoundingSphere(Cesium.BoundingSphere.fromBoundingSpheres(spheres), { duration: 0 });
      }

      studio.capture = (w, h) => captureFrame(v, w, h, setHold);
      studio.beginCapture = (w, h) => beginCapture(v, w, h, setHold);
      studio.captureCameraView = () => {
        const sel = studio.selected;
        const layer = sel && layers.get(sel.flight.id);
        if (!layer) return null;
        return viewFromCamera(v.camera.position, layer.cartesianAt(studio.time, new Cesium.Cartesian3()));
      };

      ready = true;
    })().catch((err) => {
      console.error(err);
      notice = m.cesium_view_failed({ message: String(err instanceof Error ? err.message : err) });
      onerror?.(err);
    });

    return () => {
      alive = false;
      studio.viewer = null;
      studio.capture = null;
      studio.beginCapture = null;
      studio.captureCameraView = null;
      for (const l of layers.values()) l.destroy();
      layers.clear();
      camera?.destroy();
      xcRoute?.destroy();
      taskLayer?.destroy();
      tagLayer?.destroy();
      airspaceLayer?.destroy();
      thermalLayer?.destroy();
      liveLayer?.destroy();
      detachMeasure?.();
      if (viewer && !viewer.isDestroyed()) viewer.destroy();
    };
  });

  useAirspaces(
    () => studio,
    () => ready
  );

  $effect(() => {
    if (!ready || !airspaceLayer) return;
    const { show, classes, maxFloor, opacity, key } = airspacePrefs;
    airspaceLayer
      .set(
        [...(show && key ? studioAirspaces.features : []), ...openAirFiles.visibleFeatures],
        { show, classes, maxFloor, opacity },
        studio.exaggeration,
        qnhState.hpa
      )
      .catch((err) => console.error(err));
  });

  $effect(() => {
    if (!ready || !thermalLayer) return;
    thermalLayer.set(thermalOverlayPrefs.draw);
  });

  // Live pilots: asks the server every 30 s while the tab is visible, only when it announces the feature.
  $effect(() => {
    if (!ready || !liveLayerPrefs.enabled || !syncClient.hasLive) {
      livePilots = [];
      return;
    }

    let run = 0;
    let closed = false;
    const stop = pollWhileVisible(() => {
      const mine = ++run;
      syncClient
        .liveApi()
        .listLive('')
        .then((list) => {
          if (!closed && mine === run) livePilots = list;
        })
        .catch((err) => console.error(err));
    }, REFRESH_MS);

    return () => {
      closed = true;
      stop();
    };
  });

  $effect(() => {
    liveLayer?.set(livePilots, Date.now(), studio.exaggeration);
  });

  // Terrain dropdown: switch source after the initial load.
  $effect(() => {
    const source = studio.terrain;
    if (!ready || !viewer || source === appliedTerrain) return;
    const v = viewer;
    untrack(() => applyTerrain(v, source)).catch((err) => {
      console.error(err);
      notice = m.cesium_terrain_failed({ message: String(err instanceof Error ? err.message : err) });
    });
  });

  $effect(() => {
    const id = studio.basemap;
    if (!ready || !viewer || id === appliedBasemap) return;
    appliedBasemap = id;
    setBasemap(viewer, id);
  });

  $effect(() => {
    if (!ready || !viewer) return;
    viewer.scene.verticalExaggeration = studio.exaggeration;
    viewer.scene.globe.enableLighting = studio.lighting;
    viewer.scene.requestRender();
  });

  $effect(() => {
    if (!ready) return;
    const show = studio.labels;
    for (const layer of layers.values()) layer.setLabelVisible(show);
  });

  // Keep layers in sync with state snapshots (visibility, altitude and time offsets).
  $effect(() => {
    if (!ready) return;
    for (const lf of studio.flights) layers.get(lf.flight.id)?.update(lf);
  });

  // Rebuild tracks when colour mode, style, width, colours or altitude offsets change (layers skip unchanged input).
  $effect(() => {
    if (!ready) return;
    const { colorBy, trackStyle, trackWidth, smoothTrack } = studio;
    void studio.exaggeration;
    const range = studio.colorRange;
    for (const lf of studio.flights) {
      layers.get(lf.flight.id)?.renderTrack(colorBy, trackStyle, trackWidth, smoothTrack, range);
    }
  });

  $effect(() => {
    if (!ready) return;
    const id = studio.selected?.flight.id;
    const units = unitPrefs.units;
    const parts = { columns: thermalPrefs.columns, labels: thermalPrefs.labels, wind: colorPrefs.value.windArrows };
    void studio.flights;
    void studio.exaggeration;
    for (const [key, layer] of layers) layer.renderThermals(key === id, units, parts);
  });

  $effect(() => {
    if (colorPrefs.value.showWing) void untrack(() => gliders.load());
  });

  // The designs are read for the pilot, and again when the server sends a notice.
  $effect(() => {
    void syncClient.designsRev;
    void syncClient.hasGliderDesign;
    // Offline only the session shows that there may be cached designs.
    void syncClient.userId;
    void syncClient.capabilities;
    void untrack(() => designs.refresh());
  });

  // The wing takes the colours of the glider profile that the flight's glider name matches.
  $effect(() => {
    if (!ready) return;
    const { showWing, wingScale } = colorPrefs.value;
    void gliders.list;
    void designs.byOwner;
    for (const lf of studio.flights) {
      const g = lf.flight.glider ? gliders.byName(lf.flight.glider) : undefined;
      const design = designs.of(lf.flight.id);
      layers.get(lf.flight.id)?.setWing(
        showWing
          ? {
              kind: design?.kind ?? (g?.class === 'hang' ? 'hang' : 'paraglider'),
              colors: design?.colors ?? g?.colors ?? fallbackColors(lf.color),
              pattern: design?.pattern ?? g?.pattern ?? 'plain',
              design,
              scale: wingScale
            }
          : null
      );
    }
  });

  $effect(() => {
    xcRoute?.set(xcPrefs.enabled ? studio.selected?.xc : undefined);
  });

  $effect(() => {
    taskLayer?.set(studioTask.value, studioTask.route?.path);
  });

  $effect(() => {
    const offsets = new Map(studio.flights.map((f) => [f.flight.id, f.altOffset]));
    tagLayer?.set(studio.taskResults.flags, offsets, studio.exaggeration);
  });
</script>

<div class="cesium" bind:this={container}>
  <!-- Loading notices end in an ellipsis, errors do not. -->
  {#if notice}<div class="notice" class:loading={notice.endsWith('…')} role="status">{notice}</div>{/if}
</div>

<style>
  .cesium {
    position: relative;
    width: 100%;
    height: 100%;
  }
  .notice {
    position: absolute;
    z-index: 2;
    top: 8px;
    left: 50%;
    transform: translateX(-50%);
    padding: var(--space-1) var(--space-3);
    border-radius: var(--radius-sm);
    background: rgba(0, 0, 0, 0.7);
    color: var(--text);
    font-size: var(--text-sm);
    pointer-events: none;
    overflow: hidden;
  }
  .notice.loading::after {
    content: '';
    position: absolute;
    left: 0;
    bottom: 0;
    width: 40%;
    height: 2px;
    background: var(--primary);
    animation: sweep 1s linear infinite;
  }
  @keyframes sweep {
    from {
      transform: translateX(-100%);
    }
    to {
      transform: translateX(250%);
    }
  }
  .cesium :global(.cesium-viewer-bottom) {
    opacity: 0.6;
  }
</style>
