import { mount, unmount } from 'svelte';

import { m } from '#lib/paraglide/messages';
import type { MapService, PlanService, TerrainService } from '#lib/plugins/api';
import type { StudioPlugin } from '#lib/studio/plugins';

import ForecastPanel from './ForecastPanel.svelte';

const PLAN = 'updraft/plan@1';
const MAP = 'updraft/map@1';
const TERRAIN = 'updraft/terrain@1';

/** Forecast for the coming days at the route start, with wind aloft and foehn on the map. Public services only. */
const plugin: StudioPlugin = {
  id: 'updraft/forecast',
  name: m.forecast_title(),
  kind: 'studio',
  apiVersion: 2,
  dock: 'right',
  hosts: ['plan'],
  requires: [PLAN, MAP, TERRAIN],
  mount(el, ctx) {
    const map = ctx.use<MapService>(MAP);
    const center = () => map.unproject({ x: ctx.overlay.clientWidth / 2, y: ctx.overlay.clientHeight / 2 });
    const app = mount(ForecastPanel, {
      target: el,
      props: {
        plan: ctx.use<PlanService>(PLAN),
        map,
        terrain: ctx.use<TerrainService>(TERRAIN),
        overlay: ctx.overlay,
        center
      }
    });
    return () => void unmount(app);
  }
};

export default plugin;
