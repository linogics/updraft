<script lang="ts">
  import Pencil from '@lucide/svelte/icons/pencil';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import { onMount } from 'svelte';

  import { glideFromFlights } from '#lib/gliders/fromFlights';
  import { DEFAULT_COLORS, type Glider, GLIDER_CLASSES, GLIDER_PATTERNS, sameGlider } from '#lib/gliders/glider';
  import { gliders } from '#lib/gliders/gliders.svelte';
  import { type Polar, polarCurve, validPolar } from '#lib/gliders/polar';
  import { flightsOf, gliderStats } from '#lib/gliders/stats';
  import { m } from '#lib/paraglide/messages';
  import type { FlightSummary } from '#lib/plugins/api';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { flightRepository } from '#lib/storage';
  import { syncClient } from '#lib/sync/client.svelte';
  import { formatAirtime, formatDate } from '#lib/ui/format';
  import { formatVario, fromSpeed, fromVario, toSpeed, toVario, UNIT_LABELS } from '#lib/ui/units';

  import WingPreview from './WingPreview.svelte';

  let { flights, points, ondone }: { flights: FlightSummary[]; points: Record<string, number>; ondone: () => void } =
    $props();

  const PATTERN_LABELS = {
    plain: m.gliders_pattern_plain,
    chevron: m.gliders_pattern_chevron,
    stripes: m.gliders_pattern_stripes
  };
  const u = $derived(unitPrefs.units);
  const names = $derived([...new Set(flights.flatMap((f) => (f.glider ? [f.glider] : [])))].sort());

  interface Draft {
    id: string;
    name: string;
    brand: string;
    model: string;
    size: string;
    class: Glider['class'];
    colors: Glider['colors'];
    pattern: NonNullable<Glider['pattern']>;
    // Display units, empty when not set.
    vMinSink: string | number | null;
    minSink: string | number | null;
    vBestGlide: string | number | null;
    bestGlide: string | number | null;
    vTop: string | number | null;
    vStall: string | number | null;
    /** Empty when not set. */
    checkDue: string;
    createdAt: number;
  }

  let draft = $state<Draft | null>(null);
  let original = $state<Glider | null>(null);
  let error = $state('');
  let note = $state('');

  const show = (v: number, to: (v: number) => number) => String(Math.round(to(v) * 100) / 100);

  function open(g: Glider | null) {
    original = g;
    error = '';
    note = '';
    const p = g?.polar;
    draft = {
      id: g?.id ?? crypto.randomUUID(),
      name: g?.name ?? '',
      brand: g?.brand ?? '',
      model: g?.model ?? '',
      size: g?.size ?? '',
      class: g?.class ?? '',
      colors: { ...(g?.colors ?? DEFAULT_COLORS) },
      pattern: g?.pattern ?? 'plain',
      vMinSink: p ? show(p.vMinSink, (v) => toSpeed(v, u.speed)) : '',
      minSink: p ? show(p.minSink, (v) => toVario(v, u.vario)) : '',
      vBestGlide: p ? show(p.vBestGlide, (v) => toSpeed(v, u.speed)) : '',
      bestGlide: p ? String(Math.round(p.bestGlide * 10) / 10) : '',
      vTop: p ? show(p.vTop, (v) => toSpeed(v, u.speed)) : '',
      vStall: p?.vStall ? show(p.vStall, (v) => toSpeed(v, u.speed)) : '',
      checkDue: g?.checkDue ?? '',
      createdAt: g?.createdAt ?? Date.now()
    };
  }

  /** The polar of the form in m/s. Null when no field is set, NaN fields make it invalid. */
  function polarOf(d: Draft): Polar | null | undefined {
    // bind:value on a number input stores a number, or null when empty.
    const fields = [d.vMinSink, d.minSink, d.vBestGlide, d.bestGlide, d.vTop].map((f) => (f == null ? '' : String(f)));
    const stall = d.vStall == null ? '' : String(d.vStall).trim();
    if (!stall && fields.every((f) => f.trim() === '')) return null;
    const polar = {
      vMinSink: fromSpeed(Number(d.vMinSink), u.speed),
      minSink: fromVario(Number(d.minSink), u.vario),
      vBestGlide: fromSpeed(Number(d.vBestGlide), u.speed),
      bestGlide: Number(d.bestGlide),
      vTop: fromSpeed(Number(d.vTop), u.speed),
      ...(stall && { vStall: fromSpeed(Number(stall), u.speed) })
    };
    return fields.some((f) => f.trim() === '') || !validPolar(polar) ? undefined : polar;
  }

  const preview = $derived(draft ? polarOf(draft) : null);

  async function fill() {
    if (!draft) return;
    const found = await glideFromFlights(flights, draft.name);
    note = found ? m.gliders_fill_done({ count: found.count }) : m.gliders_fill_none();
    if (!found) return;
    draft.bestGlide = String(Math.round(found.ld * 10) / 10);
    draft.vBestGlide = show(found.speed, (v) => toSpeed(v, u.speed));
  }

  async function save() {
    if (!draft) return;
    const d = draft;
    const name = d.name.trim();
    const polar = polarOf(d);
    if (!name) {
      error = m.gliders_name_required();
      return;
    }

    if (gliders.list.some((g) => g.id !== d.id && sameGlider(g.name, name))) {
      error = m.gliders_name_taken();
      return;
    }

    if (polar === undefined) {
      error = m.gliders_polar_invalid();
      return;
    }

    try {
      // A rename moves the flights along, so the pilot confirms it. No answer keeps the old name.
      const linked = original && !sameGlider(original.name, name) ? flightsOf(flights, original) : [];
      if (
        linked.length &&
        !confirm(m.gliders_confirm_rename({ count: linked.length, from: original!.name, to: name }))
      ) {
        return;
      }

      for (const f of linked) await flightRepository.updateMeta(f.id, { glider: name });
      await gliders.save({
        id: d.id,
        name,
        brand: d.brand.trim(),
        model: d.model.trim(),
        size: d.size.trim(),
        class: d.class,
        colors: $state.snapshot(d.colors),
        pattern: d.pattern,
        polar,
        ...(d.checkDue && { checkDue: d.checkDue }),
        createdAt: d.createdAt,
        updatedAt: Date.now()
      });
      draft = null;
      if (linked.length) ondone();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }

  async function remove(g: Glider) {
    if (!confirm(m.gliders_confirm_delete({ name: g.name }))) return;

    try {
      await gliders.remove(g.id);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }

  const W = 240;
  const H = 120;
  /** Polar curve as an SVG path, sink growing downwards, scaled to the box. */
  function path(p: Polar): string {
    const pts = polarCurve(p);
    const maxSink = Math.max(...pts.map((q) => q.sink)) * 1.1;
    const left = pts[0].v * 0.9;
    const x = (v: number) => ((v - left) / (p.vTop - left)) * W;
    const y = (s: number) => (s / maxSink) * H;
    return pts.map((q, i) => `${i ? 'L' : 'M'}${x(q.v).toFixed(1)} ${y(q.sink).toFixed(1)}`).join('');
  }

  onMount(() => {
    void gliders.load();
    return syncClient.onApplied(() => void gliders.load());
  });
</script>

<div class="gliders">
  {#if syncClient.hasGliderDesign && syncClient.config}
    <!-- The editor is part of the web app of the club server. -->
    <p>
      <a href="{syncClient.config.url.replace(/\/$/, '')}/admin/hangar" target="_blank" rel="noopener">
        {m.gliders_design()}
      </a>
    </p>
  {/if}

  {#if error && !draft}<p class="error" role="alert">{error}</p>{/if}

  {#if draft}
    <form
      onsubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label>
        {m.gliders_name()}
        <input type="text" list="glider-names" bind:value={draft.name} required />
        <datalist id="glider-names">
          {#each names as n (n)}<option value={n}></option>{/each}
        </datalist>
      </label>
      <div class="two">
        <label>{m.gliders_brand()}<input type="text" bind:value={draft.brand} /></label>
        <label>{m.gliders_model()}<input type="text" bind:value={draft.model} /></label>
        <label>{m.gliders_size()}<input type="text" bind:value={draft.size} /></label>
        <label>
          {m.gliders_class()}
          <select bind:value={draft.class}>
            <option value="">{m.gliders_class_none()}</option>
            {#each GLIDER_CLASSES as c (c)}
              <option value={c}>{c === 'hang' ? m.gliders_class_hang() : c === 'CCC' ? 'CCC' : `EN ${c}`}</option>
            {/each}
          </select>
        </label>
        <label>{m.gliders_check_due()}<input type="date" bind:value={draft.checkDue} /></label>
      </div>
      <div class="two">
        <label>{m.gliders_color_main()}<input type="color" bind:value={draft.colors.main} /></label>
        <label>{m.gliders_color_accent()}<input type="color" bind:value={draft.colors.accent} /></label>
        <label>{m.gliders_color_detail()}<input type="color" bind:value={draft.colors.detail} /></label>
        <label>
          {m.gliders_pattern()}
          <select bind:value={draft.pattern}>
            {#each GLIDER_PATTERNS as p (p)}
              <option value={p}>{PATTERN_LABELS[p]()}</option>
            {/each}
          </select>
        </label>
      </div>
      <WingPreview
        kind={draft.class === 'hang' ? 'hang' : 'paraglider'}
        colors={draft.colors}
        pattern={draft.pattern}
      />

      <fieldset>
        <legend>{m.gliders_polar()}</legend>
        <div class="two">
          <label>
            {m.gliders_v_min_sink({ unit: UNIT_LABELS.speed[u.speed] })}
            <input type="number" min="0" step="any" bind:value={draft.vMinSink} />
          </label>
          <label>
            {m.gliders_min_sink({ unit: UNIT_LABELS.vario[u.vario] })}
            <input type="number" min="0" step="any" bind:value={draft.minSink} />
          </label>
          <label>
            {m.gliders_v_best_glide({ unit: UNIT_LABELS.speed[u.speed] })}
            <input type="number" min="0" step="any" bind:value={draft.vBestGlide} />
          </label>
          <label>
            {m.gliders_best_glide()}
            <input type="number" min="0" step="any" bind:value={draft.bestGlide} />
          </label>
          <label>
            {m.gliders_v_top({ unit: UNIT_LABELS.speed[u.speed] })}
            <input type="number" min="0" step="any" bind:value={draft.vTop} />
          </label>
          <label>
            {m.gliders_v_stall({ unit: UNIT_LABELS.speed[u.speed] })}
            <input type="number" min="0" step="any" bind:value={draft.vStall} />
          </label>
        </div>
        <button type="button" onclick={fill} disabled={!draft.name.trim()}>{m.gliders_fill()}</button>
        {#if note}<span class="muted" role="status">{note}</span>{/if}
        {#if preview}
          <svg viewBox="0 0 {W} {H}" role="img" aria-label={m.gliders_polar_chart()} class="curve">
            <path d={path(preview)} fill="none" stroke="currentColor" stroke-width="2" />
          </svg>
        {/if}
      </fieldset>

      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <div class="row">
        <button type="submit" disabled={syncClient.readOnly}>{m.common_save()}</button>
        <button type="button" onclick={() => (draft = null)}>{m.common_cancel()}</button>
      </div>
    </form>
  {:else}
    <div class="row">
      <button type="button" onclick={() => open(null)} disabled={syncClient.readOnly}>{m.gliders_add()}</button>
    </div>
  {/if}

  {#if gliders.list.length}
    <ul aria-label={m.gliders_title()}>
      {#each gliders.list as g (g.id)}
        {@const s = gliderStats(flights, g, points)}
        <li>
          <div class="info">
            <span class="name">
              <span class="swatch" style:background={g.colors.main} aria-hidden="true"></span>
              {g.name}
            </span>
            <span class="meta">
              {[g.brand, g.model, g.size, g.class && (g.class === 'hang' ? m.gliders_class_hang() : g.class)]
                .filter(Boolean)
                .join(' ')}
            </span>
            <span class="meta">
              {m.gliders_stat_flights({ count: s.flights })} · {formatAirtime(s.airtime * 1000)}
              {#if s.flights}
                · {m.gliders_stat_longest()}
                {formatAirtime(s.longest * 1000)}
                {#if s.bestXc !== null}· {m.gliders_stat_best_xc()} {Math.round(s.bestXc)}{/if}
                · {formatDate(s.first!)} – {formatDate(s.last!)}
              {/if}
            </span>
            <span class="meta">
              {g.polar ? `${g.polar.bestGlide} · ${formatVario(g.polar.minSink, u)}` : m.gliders_no_polar()}
            </span>
            {#if g.checkDue}<span class="meta">{m.gliders_check_due()}: {formatDate(g.checkDue)}</span>{/if}
          </div>
          <button
            class="icon"
            aria-label={m.gliders_edit_aria({ name: g.name })}
            disabled={syncClient.readOnly}
            onclick={() => open(g)}
          >
            <Pencil size={16} aria-hidden="true" />
          </button>
          <button
            class="icon"
            aria-label={m.gliders_delete_aria({ name: g.name })}
            disabled={syncClient.readOnly}
            onclick={() => remove(g)}
          >
            <Trash2 size={16} aria-hidden="true" />
          </button>
        </li>
      {/each}
    </ul>
  {:else if !draft}
    <p class="muted">{m.gliders_empty()}</p>
  {/if}
</div>

<style>
  .gliders,
  form {
    display: grid;
    gap: var(--space-3);
  }
  .two {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
    gap: var(--space-2);
  }
  label {
    display: grid;
    gap: var(--space-1);
    font-size: var(--text-md);
    color: var(--muted);
  }
  input,
  select {
    width: 100%;
    box-sizing: border-box;
  }
  fieldset {
    display: grid;
    gap: var(--space-2);
    border: 1px solid var(--border);
    margin: 0;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .curve {
    width: 100%;
    max-width: 320px;
    color: var(--accent, currentColor);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
  }
  li {
    display: flex;
    gap: var(--space-1);
    align-items: flex-start;
    border-bottom: 1px solid var(--border);
    padding-block: var(--space-2);
  }
  .info {
    flex: 1;
    min-width: 0;
    display: grid;
  }
  .swatch {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 50%;
  }
  .error {
    color: var(--danger);
    margin: 0;
    font-size: 0.85rem;
  }
  .meta,
  .muted {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-sm);
  }
</style>
