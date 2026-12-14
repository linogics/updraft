import { mount, unmount } from 'svelte';

import { m } from '#lib/paraglide/messages';
import type { MapService, PlanService } from '#lib/plugins/api';
import type { StudioPlugin } from '#lib/studio/plugins';

import FaiTrianglePanel from './FaiTrianglePanel.svelte';

const PLAN = 'updraft/plan@1';
const MAP = 'updraft/map@1';

/** Builds an FAI triangle in the planner. It uses only the public services, like an added plugin would. */
const plugin: StudioPlugin = {
  id: 'updraft/fai-triangle',
  name: m.fai_title(),
  kind: 'studio',
  apiVersion: 2,
  dock: 'right',
  hosts: ['plan'],
  requires: [PLAN, MAP],
  mount(el, ctx) {
    const map = ctx.use<MapService>(MAP);
    const center = () => map.unproject({ x: ctx.overlay.clientWidth / 2, y: ctx.overlay.clientHeight / 2 });
    const app = mount(FaiTrianglePanel, { target: el, props: { plan: ctx.use<PlanService>(PLAN), map, center } });
    return () => void unmount(app);
  }
};

export default plugin;
