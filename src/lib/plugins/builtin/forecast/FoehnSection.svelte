<script lang="ts">
  import type { LatLon } from '@linogics/updraft-analysis/domain/geo';

  import { m } from '#lib/paraglide/messages';
  import type { MapService, TerrainService } from '#lib/plugins/api';
  import { formatSpeed, type Units } from '#lib/ui/units';

  import { foehnDay, type FoehnHour, leeCells, loadFoehn, pairFor, warnRegime } from './foehn';
  import { gridAround } from './forecast';

  let {
    place,
    route,
    day,
    units,
    map,
    terrain,
    overlay
  }: {
    place: LatLon;
    route: readonly LatLon[];
    day: string;
    units: Units;
    map: MapService;
    terrain: TerrainService;
    overlay: HTMLElement;
  } = $props();

  const pair = $derived(pairFor(place));
  let all = $state.raw<FoehnHour[] | null>(null);
  let error = $state('');
  let showLee = $state(false);

  $effect(() => {
    const p = pair;
    all = null;
    error = '';
    if (!p) return;
    let alive = true;
    loadFoehn(p)
      .then((h) => alive && (all = h))
      .catch((err: unknown) => {
        if (alive) error = err instanceof Error ? err.message : String(err);
      });
    return () => (alive = false);
  });

  const hours = $derived(day ? (all?.filter((h) => h.time.startsWith(day)) ?? []) : []);
  const summary = $derived(foehnDay(hours));
  /** The route, or the place without a route, on the lee side of a foehn of this day. */
  const warn = $derived(!!pair && warnRegime(hours, pair, route.length ? route : [place]) !== 'none');
  /** The lee hour with the strongest ridge wind sets the direction of the lee slopes. */
  const leeHour = $derived(
    hours.filter((h) => h.lee).reduce<FoehnHour | undefined>((a, h) => (a && a.speed >= h.speed ? a : h), undefined)
  );
  const regime = $derived(summary.regime);

  $effect(() => {
    if (!leeHour) showLee = false;
  });

  const REGIME = {
    south: () => m.foehn_south(),
    north: () => m.foehn_north(),
    none: () => m.foehn_none()
  };

  // The warning also shows over the map while the panel is open.
  $effect(() => {
    if (!warn) return;
    const banner = document.createElement('p');
    banner.className = 'foehn-banner';
    banner.setAttribute('role', 'status');
    banner.textContent = m.foehn_warning({ regime: REGIME[regime]() });
    overlay.append(banner);
    return () => banner.remove();
  });

  // Lee slopes around the place, from the ground and the ridge wind of the first lee hour.
  const SIZE = 21;
  const STEP = 0.01;
  $effect(() => {
    const from = leeHour?.dir;
    if (!showLee || from === undefined) {
      map.removeLayer('lee');
      return;
    }

    const cells = gridAround(place.lat, place.lon, SIZE, STEP);
    let alive = true;
    terrain
      .heights(cells)
      .then((heights) => {
        if (!alive) return;
        const half = STEP / 2;
        const features = leeCells(heights, SIZE, STEP, place.lat, from).map((i) => {
          const { lat, lon } = cells[i];
          const ring = [
            [lon - half, lat - half],
            [lon + half, lat - half],
            [lon + half, lat + half],
            [lon - half, lat + half],
            [lon - half, lat - half]
          ];
          return { type: 'Feature' as const, geometry: { type: 'Polygon' as const, coordinates: [ring] } };
        });
        map.setLayer(
          'lee',
          { type: 'FeatureCollection', features },
          { color: '#e5484d', width: 0, fill: '#e5484d', fillOpacity: 0.3 }
        );
      })
      .catch(() => alive && map.removeLayer('lee'));

    return () => {
      alive = false;
    };
  });

  $effect(() => () => map.removeLayer('lee'));

  const PAIR = {
    aosta: () => m.foehn_pair_aosta(),
    gotthard: () => m.foehn_pair_gotthard(),
    brenner: () => m.foehn_pair_brenner(),
    tauern: () => m.foehn_pair_tauern(),
    carinthia: () => m.foehn_pair_carinthia()
  };

  const speed = (v: number) => (Number.isFinite(v) ? formatSpeed(v, units) : '-');
  const hpa = (v: number) => (Number.isFinite(v) ? `${v > 0 ? '+' : ''}${v.toFixed(1)} hPa` : '-');
</script>

{#if pair}
  <section class="foehn" aria-label={m.foehn_title()}>
    <strong>{m.foehn_title()}</strong>
    {#if error}
      <p class="muted" role="alert">{m.forecast_failed({ message: error })}</p>
    {:else if !all}
      <p class="muted" aria-live="polite">{m.forecast_loading()}</p>
    {:else}
      <p class="regime {summary.regime}">
        {REGIME[summary.regime]()}{#if summary.lee}. {m.foehn_lee()}{/if}
      </p>
      {#if warn}<p class="warn">{m.foehn_warning({ regime: REGIME[summary.regime]() })}</p>{/if}
      <div class="table" role="region" aria-label={m.foehn_hourly({ pair: PAIR[pair.id]() })}>
        <table>
          <caption class="muted">{PAIR[pair.id]()}</caption>
          <thead>
            <tr>
              <th scope="col">{m.forecast_hour()}</th>
              <th scope="col">{m.foehn_difference()}</th>
              <th scope="col">{m.foehn_ridge_wind()}</th>
            </tr>
          </thead>
          <tbody>
            {#each hours.filter((_, i) => i % 3 === 0) as h (h.time)}
              <tr class:on={h.regime !== 'none'}>
                <th scope="row">{h.time.slice(11, 16)}</th>
                <td>{hpa(h.dp)}</td>
                <td>{speed(h.speed)} {Number.isFinite(h.dir) ? `${Math.round(h.dir)}°` : ''}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <label class="switch">
        <input type="checkbox" bind:checked={showLee} disabled={!leeHour} />
        {m.foehn_show_lee()}
      </label>
    {/if}
    <p class="muted">{m.foehn_no_warning()}</p>
  </section>
{/if}

<style>
  .foehn {
    display: grid;
    gap: var(--space-1);
  }
  p {
    margin: 0;
  }
  .regime {
    padding-left: var(--space-2);
    border-left: 3px solid var(--ok, #30a46c);
  }
  .regime.south,
  .regime.north,
  .warn {
    border-left: 3px solid var(--danger, #e5484d);
    padding-left: var(--space-2);
  }
  .warn {
    font-weight: 600;
  }
  table {
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
    font-size: var(--text-sm, 12px);
  }
  caption {
    text-align: left;
  }
  th,
  td {
    padding: 2px var(--space-1);
    text-align: right;
    white-space: nowrap;
  }
  tr.on {
    color: var(--danger, #e5484d);
  }
  .switch {
    display: flex;
    gap: var(--space-1);
    align-items: center;
  }
  .muted {
    color: var(--muted);
  }
  :global(.foehn-banner) {
    position: absolute;
    top: var(--space-2, 8px);
    left: 50%;
    max-width: 80%;
    margin: 0;
    padding: var(--space-1, 4px) var(--space-2, 8px);
    transform: translateX(-50%);
    color: #fff;
    background: var(--danger, #e5484d);
    border-radius: 4px;
  }
</style>
