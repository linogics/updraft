<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';

  import CesiumView from '#lib/components/CesiumView.svelte';
  import { loadRuntimeConfig } from '#lib/config';
  import { clampTracks } from '#lib/domain/cameraPath';
  import { resolveTerrain } from '#lib/domain/scene';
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

  function fail(cause: unknown) {
    broken ??= new Error(`The 3D view failed: ${cause instanceof Error ? cause.message : String(cause)}`);
    controller.abort();
  }

  async function viewReady() {
    const deadline = Date.now() + VIEW_TIMEOUT_MS;
    while (!studio.beginCapture) {
      if (broken) throw broken;
      if (Date.now() > deadline) throw new Error('The 3D view did not get ready in time.');
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    const viewer = studio.viewer!;
    viewer.scene.renderError.addEventListener((_scene: unknown, err: unknown) => fail(err));
    viewer.scene.canvas.addEventListener('webglcontextlost', () => fail('the WebGL context was lost'));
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

    try {
      await load(job);
      const { blob, name } = await render(job, (done, total) => window.updraftRenderProgress?.(done, total));
      // A view that broke on the way leaves old frames on the canvas.
      if (broken) throw broken;
      download(blob, name);
      return { name, type: blob.type, size: blob.size };
    } catch (err) {
      throw broken ?? err;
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
