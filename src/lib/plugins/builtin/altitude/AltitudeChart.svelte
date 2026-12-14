<script lang="ts">
  import 'uplot/dist/uPlot.min.css';

  import { onMount, untrack } from 'svelte';
  import uPlot from 'uplot';

  import { airspaceChecks } from '#lib/airspace/airspaceChecks.svelte';
  import { airspaceLabel, featureColor, type Limit, limitHeight, limitsOf } from '#lib/airspace/model';
  import { qnhState } from '#lib/airspace/qnh.svelte';
  import { useAirspaces } from '#lib/airspace/studioAirspaces.svelte';
  import { chartData, indexAt, resampleSeries } from '#lib/domain/timeline';
  import { pngFilename, slugify } from '#lib/export/filename';
  import { m } from '#lib/paraglide/messages';
  import { altRefPrefs } from '#lib/state/altRefPrefs.svelte';
  import { CHART_MODES, type ChartMode } from '#lib/state/chartModePrefs';
  import { chartModePrefs } from '#lib/state/chartModePrefs.svelte';
  import type { StudioState } from '#lib/state/studio.svelte';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { useNeed } from '#lib/state/useNeed.svelte';
  import {
    axisLabel,
    chartModeLabel,
    chartUnit,
    fixIndexAt,
    fixSeries,
    flightCsv,
    formatChartValue,
    valuesAt,
    windAt,
    windOnGrid,
    type WindPoint,
    windPoints,
    windRows
  } from '#lib/ui/chartValues';
  import { phaseColor } from '#lib/ui/colors';
  import { downloadBlob } from '#lib/ui/download';
  import { formatClock } from '#lib/ui/format';
  import { scaleUnit } from '#lib/ui/legend';
  import { formatAlt } from '#lib/ui/units';

  let { studio }: { studio: StudioState } = $props();

  // The AGL values and the MSL ground fill need ground heights.
  useNeed(
    () => studio,
    'ground',
    () =>
      altRefPrefs.ref === 'agl' ||
      chartModePrefs.mode === 'alt' ||
      chartModePrefs.mode === 'agl' ||
      chartModePrefs.second === 'agl'
  );

  useAirspaces(
    () => studio,
    () => chartModePrefs.mode === 'alt'
  );

  // Shared with the airspace panel, computed once per flight, feature set and prefs.
  const crossings = $derived(airspaceChecks.crossings);

  const MIN_WINDOW = 60;

  let container: HTMLDivElement;
  let plot: uPlot | undefined = $state.raw();
  /** Bumped when the x scale changes, so the playhead marker follows zoom and pan. */
  let scaleVersion = $state(0);
  let zoomed = $state(false);
  // Full data range in seconds, set by build().
  let full: [number, number] = [0, 0];
  let cursorX = $state<number | null>(null);
  /** AGL was chosen but a visible flight has no ground heights yet, so there is no AGL line (or the chart stays MSL). */
  let needsGround = $state(false);
  // Set by build(), read by the draw hooks.
  let agl = false;
  let mode: ChartMode = 'alt';
  let second: ChartMode | null = null;
  /** The value on each axis as drawn, for the axis range menu. Altitude on the AGL reference is AGL. */
  let axes = $state<{ scale: 'y' | 'y2'; mode: ChartMode }[]>([]);
  // Wind samples of each visible flight and the scale they are drawn on, for the arrows.
  let winds: { points: WindPoint[]; scale: 'y' | 'y2'; color: string; selected: boolean }[] = [];
  let tooltip = $state<{
    left: number;
    time: string;
    rows: { name: string; color: string; alt: string }[];
    values: { label: string; text: string }[];
    winds: { name: string; color: string; text: string }[];
    airspaces: { label: string; color: string }[];
  } | null>(null);

  const INK = '#8b8599';
  const VIOLATION = '#e53935';
  const GRID = 'rgba(255,255,255,0.06)';

  /** Phase bands of the selected flight, drawn behind the series. */
  function drawPhases(u: uPlot) {
    const sel = studio.selected;
    if (!sel) return;
    const { ctx, bbox } = u;
    const { fixes } = sel.flight;
    ctx.save();
    for (const p of sel.analysis.phases) {
      if (p.kind === 'searching') continue;
      const x0 = u.valToPos(fixes[p.start].t / 1000, 'x', true);
      const x1 = u.valToPos(fixes[p.end].t / 1000, 'x', true);
      ctx.fillStyle = phaseColor(p.kind) + '22';
      ctx.fillRect(x0, bbox.top, Math.max(1, x1 - x0), bbox.height);
    }

    ctx.restore();
  }

  /** Plot value of a limit at fix i, or null when it needs ground heights that are not loaded yet. */
  function limitValue(limit: Limit, ground: Float32Array | undefined, i: number): number | null {
    if (!ground) {
      return limit.ref !== 'GND'
        ? limitHeight(limit, { qnh: qnhState.hpa, ground: 0 })
        : limit.value === 0
          ? -Infinity
          : null;
    }

    const g = ground[i];
    return limitHeight(limit, { qnh: qnhState.hpa, ground: g }) - (agl ? g : 0);
  }

  /** Airspaces the selected track is inside, as class coloured boxes from floor to ceiling, behind the series. */
  function drawAirspaces(u: uPlot) {
    const sel = studio.selected;
    if (mode !== 'alt' || !sel?.visible || !crossings.length) return;
    const { ctx, bbox } = u;
    const { fixes } = sel.flight;
    const lo = u.scales.x.min!;
    const hi = u.scales.x.max!;
    const yMin = bbox.top - 10;
    const yMax = bbox.top + bbox.height + 10;
    // -Infinity is a GND floor without ground heights, it starts at the plot bottom.
    const px = (v: number) => (v === -Infinity ? yMax : Math.min(yMax, Math.max(yMin, u.valToPos(v, 'y', true))));
    ctx.save();
    ctx.beginPath();
    ctx.rect(bbox.left, bbox.top, bbox.width, bbox.height);
    ctx.clip();
    ctx.lineWidth = uPlot.pxRatio;
    for (const { feature, ranges } of crossings) {
      const { lower, upper } = limitsOf(feature.properties);
      const color = featureColor(feature.properties);
      for (const [a, b] of ranges) {
        if (fixes[b].t / 1000 < lo || fixes[a].t / 1000 > hi) continue;
        const width = u.valToPos(fixes[b].t / 1000, 'x', true) - u.valToPos(fixes[a].t / 1000, 'x', true);
        const step = Math.max(1, Math.floor((b - a + 1) / Math.max(1, width)));
        const idx: number[] = [];
        for (let i = a; i < b; i += step) idx.push(i);
        idx.push(b);
        const top: [number, number][] = [];
        const bottom: [number, number][] = [];
        for (const i of idx) {
          const f = limitValue(lower, sel.ground, i);
          const c = limitValue(upper, sel.ground, i);
          if (f === null || c === null) break;
          const x = u.valToPos(fixes[i].t / 1000, 'x', true);
          bottom.push([x, px(f)]);
          top.push([x, px(c)]);
        }

        if (top.length !== idx.length) continue;
        ctx.beginPath();
        [...top, ...bottom.reverse()].forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        ctx.fillStyle = color + '2e';
        ctx.strokeStyle = color + '99';
        ctx.fill();
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  /** Airspaces the selected track is inside at t seconds. */
  function airspacesAt(t: number): { label: string; color: string }[] {
    const sel = studio.selected;
    if (mode !== 'alt' || !sel?.visible) return [];
    const { fixes } = sel.flight;
    if (t < fixes[0].t / 1000 || t > fixes[fixes.length - 1].t / 1000) return [];
    const i = indexAt(fixes, t * 1000);
    return crossings
      .filter((c) => c.ranges.some(([a, b]) => i >= a && i <= b))
      .map((c) => ({
        label: airspaceLabel(c.feature.properties, unitPrefs.units),
        color: featureColor(c.feature.properties)
      }));
  }

  /** A red band along the bottom of the plot for each span where the selected track is inside an airspace. */
  function drawViolations(u: uPlot) {
    const sel = studio.selected;
    if (mode !== 'alt' || !sel?.visible || !airspaceChecks.violations.length) return;
    const { ctx, bbox } = u;
    const { fixes } = sel.flight;
    const h = 5 * uPlot.pxRatio;
    ctx.save();
    ctx.fillStyle = VIOLATION;
    for (const { start, end } of airspaceChecks.violations) {
      const x0 = u.valToPos(fixes[start].t / 1000, 'x', true);
      const x1 = u.valToPos(fixes[end].t / 1000, 'x', true);
      ctx.fillRect(x0, bbox.top + bbox.height - h, Math.max(2 * uPlot.pxRatio, x1 - x0), h);
    }

    ctx.restore();
  }

  /**
   * Transition altitudes of the selected flight: the band between the average arrival
   * and departure height of glides, with direct labels in text ink.
   */
  function drawWorkingBand(u: uPlot) {
    if (mode !== 'alt') return;
    const sel = studio.selected;
    const s = sel && studio.transitionSummary(sel, agl);
    if (!s || s.avgStartAlt == null || s.avgEndAlt == null) return;
    const { ctx, bbox } = u;
    const px = uPlot.pxRatio;
    const top = u.valToPos(s.avgStartAlt, 'y', true);
    const bottom = u.valToPos(s.avgEndAlt, 'y', true);
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fillRect(bbox.left, top, bbox.width, bottom - top);
    ctx.strokeStyle = 'rgba(154,160,166,0.6)';
    ctx.lineWidth = px;
    ctx.setLineDash([4 * px, 4 * px]);
    for (const y of [top, bottom]) {
      ctx.beginPath();
      ctx.moveTo(bbox.left, y);
      ctx.lineTo(bbox.left + bbox.width, y);
      ctx.stroke();
    }

    ctx.fillStyle = INK;
    ctx.font = `${11 * px}px sans-serif`;
    ctx.textAlign = 'right';
    const x = bbox.left + bbox.width - 4 * px;
    ctx.textBaseline = 'bottom';
    ctx.fillText(m.chart_leave({ alt: formatAlt(s.avgStartAlt, unitPrefs.units) }), x, top - 2 * px);
    ctx.textBaseline = 'top';
    ctx.fillText(m.chart_arrive({ alt: formatAlt(s.avgEndAlt, unitPrefs.units) }), x, bottom + 2 * px);
    ctx.restore();
  }

  /** Where each glide left a climb and reached the next one, on top of the series. */
  function drawTransitionMarks(u: uPlot) {
    const sel = studio.selected;
    if (mode !== 'alt' || !sel?.visible) return;
    const { ctx } = u;
    const { fixes } = sel.flight;
    const px = uPlot.pxRatio;
    ctx.save();
    ctx.fillStyle = sel.color;
    ctx.strokeStyle = '#14161b';
    ctx.lineWidth = 2 * px;
    for (const t of sel.climbs.transitions) {
      if (t.kind !== 'glide') continue;

      for (const i of [t.start, t.end]) {
        ctx.beginPath();
        ctx.arc(
          u.valToPos(fixes[i].t / 1000, 'x', true),
          u.valToPos(agl ? studio.aglAt(sel, i)! : fixes[i].alt, 'y', true),
          4 * px,
          0,
          2 * Math.PI
        );
        ctx.stroke();
        ctx.fill();
      }
    }

    ctx.restore();
  }

  function drawZeroLine(u: uPlot) {
    if (mode !== 'vario') return;
    const { ctx, bbox } = u;
    const y = u.valToPos(0, 'y', true);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = uPlot.pxRatio;
    ctx.beginPath();
    ctx.moveTo(bbox.left, y);
    ctx.lineTo(bbox.left + bbox.width, y);
    ctx.stroke();
    ctx.restore();
  }

  /** Small arrows at the wind samples of each pilot, pointing where the wind blows to. The selected pilot is bolder. */
  function drawWindArrows(u: uPlot) {
    for (const wind of winds) drawArrows(u, wind);
  }

  function drawArrows(u: uPlot, wind: (typeof winds)[number]) {
    const { ctx } = u;
    const px = uPlot.pxRatio;
    const len = 14 * px;
    ctx.save();
    ctx.strokeStyle = wind.color;
    ctx.lineWidth = (wind.selected ? 1.5 : 1) * px;
    ctx.globalAlpha = wind.selected ? 1 : 0.6;
    for (const p of wind.points) {
      if (p.t < u.scales.x.min! || p.t > u.scales.x.max!) continue;
      const x = u.valToPos(p.t, 'x', true);
      const y = u.valToPos(p.speed, wind.scale, true);
      const to = ((p.direction + 180) * Math.PI) / 180;
      const dx = Math.sin(to);
      const dy = -Math.cos(to);
      const tipX = x + dx * len;
      const tipY = y + dy * len;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(tipX, tipY);
      for (const side of [-1, 1]) {
        ctx.moveTo(tipX, tipY);
        ctx.lineTo(
          tipX - (dx * Math.cos(0.5) - side * dy * Math.sin(0.5)) * 5 * px,
          tipY - (dy * Math.cos(0.5) + side * dx * Math.sin(0.5)) * 5 * px
        );
      }

      ctx.stroke();
    }

    ctx.restore();
  }

  /** Sets the visible time window in seconds, clamped to the data. */
  function setWindow(lo: number, width: number) {
    const w = Math.min(full[1] - full[0], width);
    const min = Math.min(Math.max(lo, full[0]), full[1] - w);
    plot?.setScale('x', { min, max: min + w });
  }

  function build() {
    plot?.destroy();
    const flights = studio.flights.filter((f) => f.visible);
    if (!flights.length || !container) return;
    mode = chartModePrefs.mode;
    second = chartModePrefs.second;
    const alt = mode === 'alt';
    const hasGround = flights.every((f) => f.ground);
    agl = alt && altRefPrefs.ref === 'agl' && hasGround;
    needsGround = ((alt && altRefPrefs.ref === 'agl') || mode === 'agl' || second === 'agl') && !hasGround;
    const sel = studio.selected?.visible ? studio.selected : undefined;
    // Ground heights of the selected flight, drawn as a fill under the curves (MSL only).
    const groundFlight = alt && !agl && sel?.ground ? sel : undefined;
    const tracks = flights.map((f) => f.flight.fixes);
    // Wind has no value per fix, its series are filled after resampling.
    const perFix = (f: (typeof flights)[number], v: ChartMode) =>
      fixSeries(f, v === 'alt' && agl ? 'agl' : v) ?? f.flight.fixes.map(() => NaN);
    const values: ArrayLike<number>[] = flights.map((f) => perFix(f, mode));

    if (groundFlight) {
      tracks.push(groundFlight.flight.fixes);
      values.push(groundFlight.ground!);
    }

    // Thin second line of the selected flight, resampled with the rest.
    if (second && sel) {
      tracks.push(sel.flight.fixes);
      values.push(perFix(sel, second));
    }

    const { x, series: all } = resampleSeries(tracks, values, 2);
    // uPlot draws gaps for null, NaN (no ground yet, no glide) must become null.
    const clean = (a: (number | null)[]) => a.map((v) => (v == null || Number.isNaN(v) ? null : v));
    const selectedId = sel?.flight.id;
    const windLists = flights.map((f) => windPoints(f));
    const series = all.slice(0, flights.length).map((a, i) => clean(mode === 'wind' ? windOnGrid(x, windLists[i]) : a));
    // Wind has a second line per pilot, any other second value only the selected pilot.
    const secondFlights = !second ? [] : second === 'wind' ? flights : sel ? [sel] : [];
    const secondaries = secondFlights.map((f) =>
      clean(second === 'wind' ? windOnGrid(x, windLists[flights.indexOf(f)]) : all[all.length - 1])
    );
    winds =
      mode === 'wind' || second === 'wind'
        ? flights.map((f, i) => ({
            points: windLists[i],
            scale: mode === 'wind' ? 'y' : 'y2',
            color: f.color,
            selected: f.flight.id === selectedId
          }))
        : [];
    // All values of the selected flight for the tooltip.
    const selSeries = sel
      ? Object.fromEntries(CHART_MODES.map((v) => [v, fixSeries(sel, v)]).filter(([, s]) => s))
      : {};
    full = [x[0], x[x.length - 1]];
    zoomed = false;
    axes = [
      { scale: 'y', mode: agl ? 'agl' : mode },
      ...(secondaries.length ? [{ scale: 'y2' as const, mode: second! }] : [])
    ];

    // A typed range is fixed, auto (or a range that is not min < max) follows the data.
    const range = (v: ChartMode): uPlot.Range.MinMax | undefined => {
      const c = chartModePrefs.scales[v];
      return !c.auto && c.min < c.max ? [c.min, c.max] : undefined;
    };

    plot = new uPlot(
      {
        width: container.clientWidth,
        height: container.clientHeight,
        legend: { show: false },
        scales: {
          x: { time: false },
          y: { range: range(axes[0].mode) },
          y2: { range: second ? range(second) : undefined }
        },
        cursor: { drag: { x: false, y: false }, points: { size: 8 } },
        series: [
          {},
          ...(groundFlight
            ? [{ label: 'ground', stroke: 'rgba(160,130,90,0.5)', width: 1, fill: 'rgba(160,130,90,0.18)' }]
            : []),
          ...flights.map((f) => ({
            label: f.flight.pilot,
            stroke: f.color,
            width: f.flight.id === selectedId ? 2 : 1.25,
            // Wind is sparse, its points are joined by a line.
            spanGaps: mode === 'wind',
            points: { show: mode === 'wind', size: 6 }
          })),
          ...secondFlights.map((f) => ({
            label: second!,
            scale: 'y2',
            stroke: f.color,
            width: f.flight.id === selectedId ? 1.5 : 1,
            dash: [4, 3],
            spanGaps: second === 'wind',
            points: { show: second === 'wind', size: 5 }
          }))
        ],
        axes: [
          {
            stroke: INK,
            grid: { stroke: GRID },
            ticks: { stroke: GRID },
            values: (_u, vals) => vals.map((v) => formatClock(v * 1000).slice(0, 5))
          },
          {
            stroke: INK,
            grid: { stroke: GRID },
            ticks: { stroke: GRID },
            size: 64,
            // Data stays in SI units, only the labels follow the unit preferences.
            values: (_u, vals) => vals.map((v) => axisLabel(mode, v, unitPrefs.units))
          },
          ...(secondaries.length
            ? [
                {
                  scale: 'y2',
                  side: 1,
                  stroke: INK,
                  grid: { show: false },
                  ticks: { stroke: GRID },
                  size: 64,
                  values: (_u: uPlot, vals: number[]) => vals.map((v) => axisLabel(second!, v, unitPrefs.units))
                }
              ]
            : [])
        ],
        hooks: {
          drawClear: [drawPhases, drawAirspaces, drawWorkingBand],
          draw: [drawZeroLine, drawTransitionMarks, drawViolations, drawWindArrows],
          setScale: [
            (u, key) => {
              if (key !== 'x') return;
              zoomed = u.scales.x.min! > full[0] + 0.5 || u.scales.x.max! < full[1] - 0.5;
              scaleVersion++;
            }
          ],
          setCursor: [
            (u) => {
              const idx = u.cursor.idx;
              if (idx == null || u.cursor.left == null || u.cursor.left < 0) return void (tooltip = null);
              const t = x[idx];
              const inRange = sel && t >= sel.flight.fixes[0].t / 1000 && t <= sel.flight.fixes.at(-1)!.t / 1000;
              // Wind on the chart lists each pilot's wind, otherwise only the selected pilot's, with its other values.
              const pilotWinds = winds.length
                ? windRows(
                    flights.map((f, i) => ({ name: f.flight.pilot, color: f.color, points: windLists[i] })),
                    t,
                    unitPrefs.units
                  )
                : [];
              tooltip = {
                left: u.cursor.left,
                time: formatClock(t * 1000),
                rows:
                  mode === 'wind'
                    ? pilotWinds.map((w) => ({ name: w.name, color: w.color, alt: w.text }))
                    : flights
                        .map((f, i) => ({ name: f.flight.pilot, color: f.color, v: series[i][idx] }))
                        .filter((r) => r.v != null)
                        .map((r) => ({
                          name: r.name,
                          color: r.color,
                          alt: formatChartValue(mode, r.v!, unitPrefs.units)
                        })),
                values: inRange
                  ? valuesAt(
                      selSeries,
                      winds.length ? null : windAt(windPoints(sel), t),
                      fixIndexAt(sel, t),
                      unitPrefs.units
                    )
                  : [],
                winds: mode === 'wind' ? [] : pilotWinds,
                airspaces: airspacesAt(t)
              };
            }
          ]
        }
      },
      [
        ...chartData(x, [...series, ...all.slice(flights.length)], flights.length, !!groundFlight),
        ...secondaries
      ] as uPlot.AlignedData,
      container
    );

    // Click or drag on the plot to scrub.
    const over = plot.over;
    let dragging = false;
    const seekTo = (e: MouseEvent) => plot && studio.seek(plot.posToVal(e.offsetX, 'x') * 1000);
    over.addEventListener('mousedown', (e) => {
      dragging = true;
      seekTo(e);
    });
    over.addEventListener('mousemove', (e) => dragging && seekTo(e));
    over.addEventListener('mouseup', () => (dragging = false));
    over.addEventListener('mouseleave', () => (dragging = false));
    over.addEventListener('dblclick', resetZoom);
    // Non-passive so the page does not scroll while zooming. Zooming out at full range lets the wheel through.
    over.addEventListener(
      'wheel',
      (e) => {
        if (!plot) return;
        const { min, max } = plot.scales.x;
        const width = max! - min!;
        const zoomOut = e.deltaY > 0;
        if (zoomOut && !zoomed) return;
        e.preventDefault();
        const next = Math.max(Math.min(MIN_WINDOW, full[1] - full[0]), width * Math.exp(e.deltaY * 0.002));
        const at = plot.posToVal(e.offsetX, 'x');
        setWindow(at - ((at - min!) / width) * next, next);
      },
      { passive: false }
    );
  }

  let menu: HTMLDetailsElement;

  /** The visible window as drawn on the canvas (axes and pilot colours included), on the theme surface colour. */
  function savePng() {
    menu.open = false;
    const src = plot?.ctx.canvas;
    const sel = studio.selected;
    if (!src || !sel) return;
    const out = document.createElement('canvas');
    out.width = src.width;
    out.height = src.height;
    const ctx = out.getContext('2d')!;
    ctx.fillStyle = getComputedStyle(container).getPropertyValue('--surface').trim() || '#161617';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(src, 0, 0);
    out.toBlob(
      (blob) => blob && downloadBlob(blob, pngFilename(sel.source.pilot, sel.source.date, out.width, out.height))
    );
  }

  /** Time and all values of the selected pilot, in the unit preferences. */
  function saveCsv() {
    menu.open = false;
    const sel = studio.selected;
    if (!sel) return;
    downloadBlob(
      new Blob([flightCsv(sel, unitPrefs.units)], { type: 'text/csv' }),
      `updraft-${slugify(sel.source.pilot)}-${sel.source.date}.csv`
    );
  }

  // Switching to a typed range starts from the range on screen.
  function setAuto(axis: (typeof axes)[number], auto: boolean) {
    const { min, max } = plot?.scales[axis.scale] ?? {};
    chartModePrefs.setScale(axis.mode, auto || min == null || max == null ? { auto } : { auto, min, max });
  }

  function typed(axis: (typeof axes)[number], key: 'min' | 'max', value: string) {
    const v = Number(value);
    if (value.trim() !== '' && Number.isFinite(v)) {
      chartModePrefs.setScale(axis.mode, { [key]: scaleUnit(chartUnit(axis.mode), unitPrefs.units).from(v) });
    }
  }

  function resetZoom() {
    plot?.setScale('x', { min: full[0], max: full[1] });
  }

  onMount(() => {
    const resize = new ResizeObserver(() =>
      plot?.setSize({ width: container.clientWidth, height: container.clientHeight })
    );
    resize.observe(container);
    return () => {
      resize.disconnect();
      plot?.destroy();
    };
  });

  // Rebuild on flight set, visibility or selection change.
  $effect(() => {
    void studio.flights;
    void studio.selected;
    void altRefPrefs.ref;
    void chartModePrefs.mode;
    void chartModePrefs.second;
    // build() reads and replaces `plot`; untrack it so the effect does not re-trigger itself.
    untrack(build);
  });

  // An axis range change rebuilds the plot but keeps the time zoom.
  let builtScales = chartModePrefs.scales;
  $effect(() => {
    const scales = chartModePrefs.scales;
    untrack(() => {
      if (scales === builtScales) return;
      builtScales = scales;
      if (!plot) return;
      const { min, max } = plot.scales.x;
      const was = zoomed;
      build();
      if (was) setWindow(min!, max! - min!);
    });
  });

  // Redraw the boxes when features, prefs, QNH or ground heights change.
  $effect(() => {
    void crossings;
    void airspaceChecks.violations;
    void qnhState.hpa;
    void studio.selected?.ground;
    untrack(() => plot?.redraw(false));
  });

  // Relabel the axis when a unit changes.
  $effect(() => {
    void unitPrefs.units;
    untrack(() => plot?.redraw(false, true));
  });

  // Current-time marker, positioned in plot (CSS px) coordinates.
  $effect(() => {
    const t = studio.time;
    void scaleVersion;
    cursorX = plot ? plot.valToPos(t / 1000, 'x') : null;
  });

  // While zoomed, keep the playhead in view by panning the window.
  $effect(() => {
    const t = studio.time / 1000;
    untrack(() => {
      if (!plot || !zoomed) return;
      const { min, max } = plot.scales.x;
      if (t < min! || t > max!) setWindow(t - (max! - min!) / 2, max! - min!);
    });
  });
</script>

<div class="chart">
  <div class="head">
    <span class="group" role="group" aria-label={m.chart_mode_label()}>
      {#each CHART_MODES as c (c)}
        <button aria-pressed={chartModePrefs.mode === c} onclick={() => chartModePrefs.set(c)}>
          {chartModeLabel(c)}
        </button>
      {/each}
    </span>
    <select
      aria-label={m.chart_second_label()}
      value={chartModePrefs.second ?? ''}
      onchange={(e) => chartModePrefs.setSecond(CHART_MODES.find((c) => c === e.currentTarget.value) ?? null)}
    >
      <option value="">{m.chart_second_none()}</option>
      {#each CHART_MODES.filter((c) => c !== chartModePrefs.mode) as c (c)}
        <option value={c}>{chartModeLabel(c)}</option>
      {/each}
    </select>
    {#if zoomed}<button class="reset" onclick={resetZoom}>{m.chart_zoom_reset()}</button>{/if}
    <details class="menu axes">
      <summary>{m.chart_axes()}</summary>
      <div class="items">
        {#each axes as axis (axis.scale)}
          {@const c = chartModePrefs.scales[axis.mode]}
          {@const unit = scaleUnit(chartUnit(axis.mode), unitPrefs.units)}
          <fieldset>
            <legend>{chartModeLabel(axis.mode)}</legend>
            <label>
              <input type="checkbox" checked={c.auto} onchange={(e) => setAuto(axis, e.currentTarget.checked)} />
              {m.track_scale_auto()}
            </label>
            {#if !c.auto}
              {#each ['min', 'max'] as const as key (key)}
                <label>
                  {key === 'min' ? m.track_scale_min() : m.track_scale_max()}
                  <input
                    type="number"
                    step="any"
                    value={Math.round(unit.to(c[key]) * 100) / 100}
                    onchange={(e) => typed(axis, key, e.currentTarget.value)}
                  />
                  {unit.label}
                </label>
              {/each}
            {/if}
          </fieldset>
        {/each}
      </div>
    </details>
    <details class="menu" bind:this={menu}>
      <summary>{m.chart_export()}</summary>
      <div class="items">
        <button onclick={savePng}>{m.chart_export_png()}</button>
        <button onclick={saveCsv} disabled={!studio.selected}>{m.chart_export_csv()}</button>
      </div>
    </details>
  </div>
  <div class="plot" bind:this={container}>
    {#if needsGround}<div class="note">{m.chart_agl_needs_ground()}</div>{/if}
    {#if plot && cursorX !== null}
      <div
        class="now"
        style:left="{plot.over.offsetLeft + cursorX}px"
        style:top="{plot.over.offsetTop}px"
        style:height="{plot.over.clientHeight}px"
      ></div>
    {/if}
    {#if plot && tooltip}
      <div class="tip" style:left="{plot.over.offsetLeft + tooltip.left + 12}px">
        <div class="tip-time">{tooltip.time}</div>
        {#each tooltip.rows as r, i (i)}
          <div class="tip-row"><span class="dot" style:background={r.color}></span>{r.name}<b>{r.alt}</b></div>
        {/each}
        {#each tooltip.values as v, i (i)}
          <div class="tip-row sub">{v.label}<b>{v.text}</b></div>
        {/each}
        {#each tooltip.winds as w, i (i)}
          <div class="tip-row sub">
            <span class="dot" style:background={w.color}></span>{m.chart_mode_wind()} · {w.name}<b>{w.text}</b>
          </div>
        {/each}
        {#each tooltip.airspaces as a, i (i)}
          <div class="tip-row"><span class="dot" style:background={a.color}></span>{a.label}</div>
        {/each}
      </div>
    {/if}
  </div>
</div>

<style>
  .chart {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    overflow: hidden;
  }
  .plot {
    position: relative;
    flex: 1;
    min-height: 0;
  }
  .head {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-half) var(--space-2);
  }
  /* Named group, not switch: app.css gives .switch a flex gap and margin. */
  .group {
    display: flex;
  }
  .group button {
    border-radius: 0;
    padding: 0 var(--space-2);
    font-size: var(--text-xs);
  }
  .group button:first-child {
    border-radius: var(--radius) 0 0 var(--radius);
  }
  .group button:last-child {
    border-radius: 0 var(--radius) var(--radius) 0;
  }
  .menu {
    position: relative;
    margin-left: auto;
    font-size: var(--text-xs);
  }
  .menu summary {
    cursor: pointer;
  }
  .items {
    position: absolute;
    right: 0;
    top: 100%;
    z-index: 4;
    display: flex;
    flex-direction: column;
    padding: var(--space-half);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    white-space: nowrap;
  }
  .axes {
    margin-left: auto;
  }
  .axes + .menu {
    margin-left: 0;
  }
  .axes fieldset {
    display: flex;
    flex-direction: column;
    gap: var(--space-half);
    margin: 0;
    padding: var(--space-half) var(--space-2);
    border: none;
  }
  .axes legend {
    color: var(--muted);
  }
  .axes input[type='number'] {
    width: 6em;
  }
  .sub {
    color: var(--muted);
  }
  .reset {
    padding: 0 var(--space-2);
    font-size: var(--text-xs);
  }
  .note {
    position: absolute;
    top: 4px;
    right: 8px;
    z-index: 1;
    font-size: var(--text-xs);
    color: var(--muted);
    pointer-events: none;
  }
  .now {
    position: absolute;
    width: 2px;
    margin-left: -1px;
    background: #fff;
    opacity: 0.8;
    pointer-events: none;
    z-index: 2;
  }
  .tip {
    position: absolute;
    top: 6px;
    z-index: 3;
    padding: var(--space-2) var(--space-2);
    border-radius: var(--radius);
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text);
    font-size: var(--text-sm);
    pointer-events: none;
    white-space: nowrap;
  }
  .tip-time {
    color: var(--muted);
    margin-bottom: var(--space-half);
  }
  .tip-row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .tip-row b {
    margin-left: auto;
    padding-left: var(--space-3);
    font-weight: 600;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
  }
</style>
