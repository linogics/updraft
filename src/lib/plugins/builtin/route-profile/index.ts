import { mount, unmount } from 'svelte';

import { m } from '#lib/paraglide/messages';
import type { AirspaceService, GlideService, MapService, PlanService, TerrainService } from '#lib/plugins/api';
import type { StudioPlugin } from '#lib/studio/plugins';

import RouteProfilePanel from './RouteProfilePanel.svelte';

const PLAN = 'updraft/plan@1';
const MAP = 'updraft/map@1';
const TERRAIN = 'updraft/terrain@1';
const AIRSPACE = 'updraft/airspace@1';
const GLIDE = 'updraft/glide@1';

/** Side view of the planned route with terrain, airspace, the glide line and a check of each leg. Public services only. */
const plugin: StudioPlugin = {
  id: 'updraft/route-profile',
  name: m.profile_title(),
  kind: 'studio',
  apiVersion: 2,
  dock: 'right',
  hosts: ['plan'],
  requires: [PLAN, MAP, TERRAIN, AIRSPACE, GLIDE],
  mount(el, ctx) {
    const app = mount(RouteProfilePanel, {
      target: el,
      props: {
        plan: ctx.use<PlanService>(PLAN),
        map: ctx.use<MapService>(MAP),
        terrain: ctx.use<TerrainService>(TERRAIN),
        airspace: ctx.use<AirspaceService>(AIRSPACE),
        glide: ctx.use<GlideService>(GLIDE)
      }
    });
    return () => void unmount(app);
  }
};

export default plugin;
