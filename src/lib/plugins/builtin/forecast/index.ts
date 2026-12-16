import { mount, unmount } from 'svelte';

import { m } from '#lib/paraglide/messages';
import type { MapService, PlanService, TerrainService } from '#lib/plugins/api';
import type { StudioPlugin } from '#lib/studio/plugins';

import { foehnToday } from './foehn';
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
  watch(ctx, status) {
    const plan = ctx.use<PlanService>(PLAN);
    let run = 0;
    // The forecast days are Zurich days, so is today.
    const zurichDay = () => new Date().toLocaleDateString('sv', { timeZone: 'Europe/Zurich' });
    let day = '';
    const check = async () => {
      const id = ++run;
      day = zurichDay();
      let warn = false;
      try {
        warn = await foehnToday(plan.points()[0], day);
      } catch {
        // No data, no badge.
      }

      if (id === run) status(warn ? { text: m.foehn_status(), level: 'warn' } : null);
    };

    const checkNewDay = () => {
      if (zurichDay() !== day) void check();
    };

    void check();
    const off = plan.on('route', () => void check());
    // A planner left open passes midnight. Timers are slowed down in hidden tabs, so becoming visible checks too.
    const timer = setInterval(checkNewDay, 60_000);
    document.addEventListener('visibilitychange', checkNewDay);
    return () => {
      off();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', checkNewDay);
    };
  },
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
