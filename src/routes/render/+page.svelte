<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';

  import CesiumView from '#lib/components/CesiumView.svelte';
  import { loadRuntimeConfig } from '#lib/config';
  import { clampTracks } from '#lib/domain/cameraPath';
  import { resolveTerrain } from '#lib/domain/scene';
  import { untilAborted } from '#lib/export/abort';
  import { mapCredits } from '#lib/export/credits';
  import { mp4Filename, pngFilename } from '#lib/export/filename';
  import { ALL_PARTS } from '#lib/export/overlay';
  import { parseRenderJob, playbackRange, type RenderJob } from '#lib/export/renderJob';
  import { download, overlayPainter, renderStudioVideo } from '#lib/export/renderStudio';
  import * as encoder from '#lib/export/renderVideo';
  import { bitrateFor } from '#lib/export/videoFormat';
  import { planTiming } from '#lib/export/videoTiming';
  import { StudioState } from '#lib/state/studio.svelte';
  import { thermalOverlayPrefs } from '#lib/thermals/prefs.svelte';

  // Terrain and imagery requests time out on their own, this only ends a view that never gets ready.
  const VIEW_TIMEOUT_MS = 120_000;

  const studio = new StudioState();
  // Nothing of this page is saved.
  studio.readOnly = true;
  let view = $state(false);
  let used = false;
  // The first thing that broke the 3D view, the render then rejects with it.
  let broken: Error | undefined;
  const controller = new AbortController();

  function stop(error: Error) {
    broken ??= error;
    controller.abort();
  }

  function fail(cause: unknown) {
    stop(new Error(`The 3D view failed: ${cause instanceof Error ? cause.message : String(cause)}`));
  }

  // From the moment the viewer exists, it can break while the terrain still loads.
  $effect(() => {
    const viewer = studio.viewer;
    if (!viewer) return;
    const lost = () => fail('the WebGL context was lost');
    const { canvas } = viewer.scene;
    canvas.addEventListener('webglcontextlost', lost);
    const off = viewer.scene.renderError.addEventListener((_scene: unknown, err: unknown) => fail(err));
    return () => {
      canvas.removeEventListener('webglcontextlost', lost);
      off();
    };
  });

  /** A lost context whose event has not arrived yet would still have left old frames. */
  function contextLost() {
    const canvas = studio.viewer?.scene.canvas;
    return (canvas?.getContext('webgl2') ?? canvas?.getContext('webgl'))?.isContextLost() === true;
  }

  async function viewReady() {
    while (!studio.beginCapture) {
      if (broken) throw broken;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  async function load(job: RenderJob) {
    const { scene } = job;
    const { cesiumIonToken } = await loadRuntimeConfig();
    studio.ionAvailable = !!cesiumIonToken;
    studio.applyView(scene);
    studio.layout = '3d';
    studio.terrain = resolveTerrain(scene.terrain, studio.ionAvailable);
    studio.setFlights(job.flights, {
      syncMode: scene.sync,
      nudges: scene.nudges,
      thermalFilter: scene.thermalFilter,
      colors: scene.colors
    });
    studio.restoreCameraTracks(clampTracks(job.camera, studio.start, studio.end));
    studio.need('ground');
    view = true;
    await viewReady();
    await studio.whenReady('ground');
    // The layers follow the studio in effects.
    await tick();
  }

  async function render(job: RenderJob, progress: (done: number, total: number) => void) {
    const { width, height, fps, format } = job;
    const sel = studio.selected;
    const range = playbackRange(job, studio.start, studio.end);
    const overlay = {
      width,
      height,
      parts: { ...ALL_PARTS },
      units: job.units,
      credits: mapCredits(
        studio.basemap,
        studio.terrain,
        thermalOverlayPrefs.showThermals || thermalOverlayPrefs.showSkyways
      )
    };

    if (format === 'png') {
      studio.seek(range.inMs);
      await tick();
      const frame = await studio.capture!(width, height);
      overlayPainter(studio, sel, overlay)(frame.getContext('2d')!, range.inMs);
      const blob = await new Promise<Blob | null>((resolve) => frame.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('The browser could not write the PNG.');
      progress(1, 1);
      return { blob, name: pngFilename(sel.source.pilot, sel.source.date, width, height) };
    }

    const timing = planTiming(range, { kind: 'length', seconds: job.seconds }, fps);
    const blob = await renderStudioVideo(studio, encoder, {
      ...overlay,
      fps,
      bitrate: bitrateFor(width, height, fps, 'standard'),
      range,
      timing,
      plugins: [],
      onPluginError: () => {},
      onProgress: (done) => progress(done, timing.frames),
      signal: controller.signal
    });
    return { blob, name: mp4Filename(sel.source.pilot, sel.source.date, width, height) };
  }

  async function updraftRender(raw: unknown) {
    if (used) throw new Error('This page renders one job, reload it for the next one.');
    const job = parseRenderJob(raw);
    used = true;
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') ?? probe.getContext('webgl');
    if (!gl) throw new Error('This browser has no WebGL.');
    gl.getExtension('WEBGL_lose_context')?.loseContext();

    const timeout = setTimeout(() => stop(new Error('The 3D view did not get ready in time.')), VIEW_TIMEOUT_MS);
    try {
      await untilAborted(load(job), controller.signal);
      clearTimeout(timeout);
      const progress = (done: number, total: number) => window.updraftRenderProgress?.(done, total);
      const { blob, name } = await untilAborted(render(job, progress), controller.signal);
      // A view that broke on the way leaves old frames on the canvas.
      if (contextLost()) fail('the WebGL context was lost');
      if (broken) throw broken;
      download(blob, name);
      return { name, type: blob.type, size: blob.size };
    } catch (err) {
      throw broken ?? err;
    } finally {
      clearTimeout(timeout);
    }
  }

  onMount(() => {
    window.updraftRender = updraftRender;
    document.documentElement.dataset.render = 'ready';
  });

  onDestroy(() => {
    delete window.updraftRender;
    delete document.documentElement.dataset.render;
    studio.destroy();
  });
</script>

<svelte:head>
  <title>updraft render</title>
</svelte:head>

<main>
  {#if view}<CesiumView {studio} onerror={fail} />{/if}
</main>

<style>
  main {
    position: relative;
    width: 100vw;
    height: 100vh;
  }
</style>
